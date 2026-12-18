import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { headers } from 'next/headers';
import { getActiveEnvironmentApiKey } from '@/lib/active-environment';
import { checkProxyEnvironment } from '@/lib/proxy-environment';
import { checkPermission } from '@/lib/permissions';
import { cmsRequiredRole, editorMaySaveSite, isSiteSettingsWrite } from '@/lib/cms-proxy-rules';
import { isDemoVisitor, maskHeaders, visitorBlockReason } from '@/lib/demo-visitor';

const CMS_API_URL = process.env.CMS_API_URL || 'http://localhost:3800';

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ path: string[] }> }
) {
  return handleProxy(request, params, 'GET');
}

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ path: string[] }> }
) {
  return handleProxy(request, params, 'POST');
}

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ path: string[] }> }
) {
  return handleProxy(request, params, 'PATCH');
}

export async function PUT(
  request: NextRequest,
  { params }: { params: Promise<{ path: string[] }> }
) {
  return handleProxy(request, params, 'PUT');
}

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ path: string[] }> }
) {
  return handleProxy(request, params, 'DELETE');
}

async function handleProxy(
  request: NextRequest,
  paramsPromise: Promise<{ path: string[] }>,
  method: string
) {
  try {
    // Authenticate user
    const session = await auth.api.getSession({
      headers: await headers(),
    });

    if (!session) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { path } = await paramsPromise;

    // Get API key for active environment. The CMS API's admin routes (schemas,
    // webhooks) need the write key even to read, since they hold settings
    // such as webhook secrets.
    const isAdminRoute = path[0] === 'admin';
    // Draft previews also need the write key: the API refuses preview with read keys
    const isPreview = request.nextUrl.searchParams.get('preview') === '1';
    const needsWriteKey = method !== 'GET' || isAdminRoute || isPreview;
    const envContext = await getActiveEnvironmentApiKey(
      (session as { session?: { id?: string } }).session?.id,
      session.user.id,
      needsWriteKey
    );

    if ('error' in envContext) {
      return NextResponse.json({ error: envContext.error }, { status: 400 });
    }

    // Spec 058: the read-only demo visitor gets masked data and no changes, exports or keys
    const visitor = await isDemoVisitor(session.user.id);
    const blocked = visitor ? visitorBlockReason('cms', method, path) : null;
    if (blocked) return NextResponse.json({ error: blocked }, { status: 403 });

    // The page names the environment it shows; another tab may have switched the session since (409, recorded)
    const refused = await checkProxyEnvironment(request, method, 'cms', path, envContext);
    if (refused) return refused;

    // Get body for non-GET requests
    // Forward raw bytes so multipart uploads (binary files) survive intact
    let body: ArrayBuffer | undefined;
    if (method !== 'GET' && method !== 'DELETE') {
      try {
        body = await request.arrayBuffer();
      } catch {
        // No body
      }
    }

    // The write key is Admin to the API, so the role table is enforced here (team-roles docs)
    const role = cmsRequiredRole(method, path);
    const permission = await checkPermission(session.user.id, envContext.tenantId, envContext.environmentId, role);
    if (!permission.allowed) {
      // Site settings are Admin-only, except that Editors may save banners and social links (specs 061, 062)
      const editorSave =
        isSiteSettingsWrite(method, path) &&
        (await checkPermission(session.user.id, envContext.tenantId, envContext.environmentId, 'EDITOR')).allowed;
      if (!editorSave) {
        return NextResponse.json({ error: permission.reason ?? `Requires ${role} role or higher` }, { status: 403 });
      }
      if (!(await editorChangesOnlyEditorSiteKeys(envContext.apiKey, envContext.tenantId, envContext.environmentId, body))) {
        return NextResponse.json(
          { error: 'Only admins and owners can change the theme and SEO settings; editors can change banners and social links.' },
          { status: 403 }
        );
      }
    }

    // Build the CMS API URL
    // Next.js strips the trailing slash from route params; the CMS API
    // expects it, so carry it over from the request.
    const trailingSlash = request.nextUrl.pathname.endsWith('/') ? '/' : '';
    const cmsPath = `/v2/${path.join('/')}${trailingSlash}`;
    const url = new URL(cmsPath, CMS_API_URL);

    // Copy query parameters
    request.nextUrl.searchParams.forEach((value, key) => {
      url.searchParams.set(key, value);
    });

    // Prepare headers for CMS API
    const cmsHeaders: Record<string, string> = {
      'Content-Type': request.headers.get('content-type') || 'application/json',
      'X-Tenant-Id': envContext.tenantId,
      'X-Environment-Id': envContext.environmentId,
      // Spec 056: the API records who made the change (trusted only with the write key)
      ...(session.user.email && { 'X-Loomwork-Actor': session.user.email }),
      ...maskHeaders(visitor),
    };
    const requestId = request.headers.get('x-request-id');
    if (requestId && /^[\w.:-]{1,100}$/.test(requestId)) cmsHeaders['X-Request-Id'] = requestId;

    // Use Bearer token for write operations
    if (method !== 'GET') {
      cmsHeaders['Authorization'] = `Bearer ${envContext.apiKey}`;
    } else {
      // Use query param for read operations
      url.searchParams.set('auth_token', envContext.apiKey);
    }

    // Forward request to CMS API
    const cmsResponse = await fetch(url.toString(), {
      method,
      headers: cmsHeaders,
      body,
    });

    // Responses with null-body statuses must not be given a body
    if ([204, 205, 304].includes(cmsResponse.status)) {
      return new NextResponse(null, { status: cmsResponse.status });
    }

    // Handle response
    const responseData = await cmsResponse.text();

    return new NextResponse(responseData, {
      status: cmsResponse.status,
      headers: {
        'Content-Type': cmsResponse.headers.get('Content-Type') || 'application/json',
      },
    });
  } catch (error) {
    console.error('CMS Proxy error:', error);
    return NextResponse.json(
      { error: 'Failed to proxy request to CMS API' },
      { status: 500 }
    );
  }
}

/** Whether a site settings body changes nothing but banners, social links and sharing, compared with what is stored. */
async function editorChangesOnlyEditorSiteKeys(
  apiKey: string,
  tenantId: string,
  environmentId: string,
  body: ArrayBuffer | undefined
): Promise<boolean> {
  let next: unknown;
  try {
    next = JSON.parse(new TextDecoder().decode(body ?? new ArrayBuffer(0)));
  } catch {
    return false;
  }
  const res = await fetch(new URL('/v2/admin/seo/site/', CMS_API_URL).toString(), {
    method: 'GET',
    headers: { Authorization: `Bearer ${apiKey}`, 'X-Tenant-Id': tenantId, 'X-Environment-Id': environmentId },
  });
  if (!res.ok) return false;
  const stored = (await res.json().catch(() => null)) as { data?: unknown } | null;
  return editorMaySaveSite(stored?.data ?? {}, next);
}
