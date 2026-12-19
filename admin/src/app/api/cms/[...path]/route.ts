import { relayEventStream } from '@/lib/event-stream-relay';
import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { headers } from 'next/headers';
import { getActiveEnvironmentApiKey } from '@/lib/active-environment';
import { checkProxyEnvironment } from '@/lib/proxy-environment';
import { checkPermission } from '@/lib/permissions';
import { cmsRequiredRole, editorMaySaveSite, isImportUpload, isSiteSettingsWrite, isWorkflowNotify, isWorkflowReassign } from '@/lib/cms-proxy-rules';
import { allowMutatingApiRequest } from '@/lib/origin-check';
import { prepareNotify, prepareReassign } from '@/lib/workflow-proxy';
import { isDemoVisitor, maskHeaders, visitorBlockReason } from '@/lib/demo-visitor';
import { cmsNeedsWriteKey, isSafeProxyPath, proxyResponseHeaders, upstreamUrl } from '@/lib/proxy-path';
import { identityHeaders, tenantHeaders } from '@/lib/actor-headers';
import { gateRequest, refusalBody, refusalStatus, sessionToken, tenantEntryResponse } from '@/lib/two-factor/gate';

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

    // The upload of a blog export file does not pass the middleware (it would hold the whole body and cut it at
    // 10 MB). What the middleware checks for every other request is checked for it here: same-origin only, and
    // the two-factor rule. The session was checked above.
    const upload = isImportUpload(method, path);
    // (Whatever the method: the path is what the middleware leaves out)
    if (isImportUpload('POST', path)) {
      // (Its body is the XML file itself: a type no page of another site can send without asking first)
      const origin = allowMutatingApiRequest(request, undefined, /^(application|text)\/xml\b/i);
      if (!origin.ok) return NextResponse.json({ error: origin.error }, { status: origin.status });
      const refusal = await gateRequest({ pathname: request.nextUrl.pathname, headers: request.headers, environmentHeader: request.headers.get('x-loomwork-environment') });
      if (refusal) return NextResponse.json(refusalBody(refusal), { status: refusalStatus(refusal) });
    }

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
    // Spec 069: a tenant that requires two-factor sign-in is not entered without it, through a proxy either
    const twoFactor = await tenantEntryResponse(sessionToken(session), envContext.tenantId);
    if (twoFactor) return twoFactor;

    // Get body for non-GET requests
    // Forward raw bytes so multipart uploads (binary files) survive intact
    let body: ArrayBuffer | undefined;
    // (The export file is not read here at all: it goes on as a stream, below)
    if (method !== 'GET' && method !== 'DELETE' && !upload) {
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

    // Spec 051: a reassignment names a person; only someone who can act in this environment, checked here
    let upstreamBody: BodyInit | undefined = body;
    if (isWorkflowReassign(method, path)) {
      const reassign = await prepareReassign(body, envContext.tenantId, envContext.environmentId);
      if (!reassign.ok) return NextResponse.json({ error: reassign.error }, { status: reassign.status });
      upstreamBody = reassign.body;
    }
    // ...and review mail goes only to members who can act
    if (isWorkflowNotify(method, path)) {
      const notify = await prepareNotify(body, envContext.tenantId, envContext.environmentId);
      if (!notify.ok) return NextResponse.json({ error: notify.error }, { status: notify.status });
      upstreamBody = notify.body;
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
      // Spec 056: the API records who made the change (trusted only with the write key).
      // Spec 051: and who they are and what role they hold in this environment, signed for it.
      ...identityHeaders({
        email: session.user.email,
        id: session.user.id,
        role: permission.role ?? 'VIEWER',
        superAdmin: permission.superAdmin === true,
        environmentId: envContext.environmentId,
      }),
      // Spec 064 §7.3: which tenant this environment belongs to, so restores can recognise sibling environments
      ...tenantHeaders(envContext.tenantId, envContext.environmentId),
      ...maskHeaders(visitor),
    };
    const requestId = request.headers.get('x-request-id');
    if (requestId && /^[\w.:-]{1,100}$/.test(requestId)) cmsHeaders['X-Request-Id'] = requestId;

    // The key goes in the Authorization header for reads too, so it never appears in a URL or an access log
    cmsHeaders['Authorization'] = `Bearer ${envContext.apiKey}`;

    // Forward request to CMS API. (A stream that the browser leaves is ended upstream too.)
    const upstreamAbort = new AbortController();
    const cmsResponse = await fetch(url.toString(), {
      method,
      headers: cmsHeaders,
      signal: upstreamAbort.signal,
      // The export file is passed through as it arrives, never held whole
      ...(upload ? ({ body: request.body, duplex: 'half' } as RequestInit) : { body: upstreamBody }),
    });

    // Responses with null-body statuses must not be given a body
    if ([204, 205, 304].includes(cmsResponse.status)) {
      return new NextResponse(null, { status: cmsResponse.status });
    }

    // Spec 076: a server-sent event stream (who is editing an item) is passed on as it arrives, and ended when
    // the person is no longer a member with the role the route needs
    if (method === 'GET' && cmsResponse.ok && cmsResponse.body && /^text\/event-stream\b/i.test(cmsResponse.headers.get('Content-Type') ?? '')) {
      request.signal.addEventListener('abort', () => upstreamAbort.abort(), { once: true });
      const stream = relayEventStream(cmsResponse.body, {
        stillAllowed: async () => (await checkPermission(session.user.id, envContext.tenantId, envContext.environmentId, role)).allowed,
        onEnd: () => upstreamAbort.abort(),
      });
      return new NextResponse(stream, {
        status: 200,
        headers: { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-store, no-transform', 'X-Accel-Buffering': 'no', 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "sandbox; default-src 'none'" },
      });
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
