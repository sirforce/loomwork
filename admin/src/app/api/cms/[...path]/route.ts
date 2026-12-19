import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { headers } from 'next/headers';
import { getActiveEnvironmentApiKey } from '@/lib/active-environment';
import { checkProxyEnvironment } from '@/lib/proxy-environment';
import { checkPermission } from '@/lib/permissions';
import { cmsRequiredRole, editorMaySaveSite, isSiteSettingsWrite } from '@/lib/cms-proxy-rules';
import { isDemoVisitor, maskHeaders, visitorBlockReason } from '@/lib/demo-visitor';
import { cmsNeedsWriteKey, isSafeProxyPath, proxyResponseHeaders, upstreamUrl } from '@/lib/proxy-path';
import { actorHeaders, tenantHeaders } from '@/lib/actor-headers';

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

    // Next decodes each segment, so an encoded slash or ".." would otherwise reach routes the checks below never
    // saw. From here on the role, the visitor rules, the key and the upstream URL all use these same segments.
    if (!isSafeProxyPath(path, { wildcard: true })) {
      return NextResponse.json({ error: 'Invalid path' }, { status: 400 });
    }
    // Provisioning routes take the provisioning secret, not an environment key: never through this proxy
    if (path[0] === 'internal') {
      return NextResponse.json({ error: 'Not found' }, { status: 404 });
    }
    // Forms have their own proxy (/api/forms), which hides step credentials from people below Admin. This one
    // passes responses through untouched, so it must not be a second way to a form's settings.
    if (path[0] === 'admin' && path[1] === 'forms') {
      return NextResponse.json({ error: 'Not found' }, { status: 404 });
    }

    // Next.js strips the trailing slash from route params; the CMS API expects it, so carry it over
    const url = upstreamUrl(CMS_API_URL, '/v2', path, request.nextUrl.pathname.endsWith('/'));
    if (!url) {
      return NextResponse.json({ error: 'Invalid path' }, { status: 400 });
    }

    // Get API key for active environment. The CMS API's admin routes (schemas, webhooks) need the write key even
    // to read, since they hold settings such as webhook secrets; the role table below decides who may call them.
    // Draft previews of content also need it: the API refuses preview with read keys.
    const needsWriteKey = cmsNeedsWriteKey(method, path, request.nextUrl.searchParams);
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

    // Copy query parameters; the key is never taken from, or sent in, the URL
    request.nextUrl.searchParams.forEach((value, key) => {
      if (key !== 'auth_token') url.searchParams.set(key, value);
    });

    // Prepare headers for CMS API
    const cmsHeaders: Record<string, string> = {
      'Content-Type': request.headers.get('content-type') || 'application/json',
      'X-Tenant-Id': envContext.tenantId,
      'X-Environment-Id': envContext.environmentId,
      // Spec 056: the API records who made the change (trusted only with the write key)
      ...actorHeaders(session.user.email),
      // Spec 064 §7.3: which tenant this environment belongs to, so restores can recognise sibling environments
      ...tenantHeaders(envContext.tenantId, envContext.environmentId),
      ...maskHeaders(visitor),
    };
    const requestId = request.headers.get('x-request-id');
    if (requestId && /^[\w.:-]{1,100}$/.test(requestId)) cmsHeaders['X-Request-Id'] = requestId;

    // The key goes in the Authorization header for reads too, so it never appears in a URL or an access log
    cmsHeaders['Authorization'] = `Bearer ${envContext.apiKey}`;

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
      headers: proxyResponseHeaders(cmsResponse.headers),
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
