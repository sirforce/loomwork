/**
 * Commerce admin proxy (spec 057): /api/commerce/<path> → CMS API /v2/admin/commerce/<path>.
 *
 * - Requires a signed-in user with a role in the active environment: Viewer to
 *   read orders, Editor to update fulfilment and notes, Admin for settings and
 *   provider credentials (see lib/commerce/proxy-rules). Super admins pass.
 * - Uses the environment's write key and sends the user's email as
 *   X-Loomwork-Actor for the order timeline and audit log.
 * - Request bodies (which may carry provider credentials) are forwarded as-is and
 *   never logged.
 * - Passes the CSV export through with its content type and filename.
 */
import { NextRequest, NextResponse } from 'next/server';
import { headers } from 'next/headers';
import { auth } from '@/lib/auth';
import { getActiveEnvironmentApiKey } from '@/lib/active-environment';
import { checkProxyEnvironment } from '@/lib/proxy-environment';
import { checkPermission } from '@/lib/permissions';
import { isDemoVisitor, maskHeaders, visitorBlockReason } from '@/lib/demo-visitor';
import { isSafeProxyPath, proxyResponseHeaders, upstreamUrl } from '@/lib/proxy-path';
import { requiredCommerceRole } from '@/lib/commerce/proxy-rules';
import { actorHeaders } from '@/lib/actor-headers';
import { sessionToken, tenantEntryResponse } from '@/lib/two-factor/gate';

const CMS_API_URL = process.env.CMS_API_URL || 'http://localhost:3800';

type Params = { params: Promise<{ path?: string[] }> };

export const GET = (req: NextRequest, ctx: Params) => proxy(req, ctx, 'GET');
export const POST = (req: NextRequest, ctx: Params) => proxy(req, ctx, 'POST');
export const PATCH = (req: NextRequest, ctx: Params) => proxy(req, ctx, 'PATCH');
export const PUT = (req: NextRequest, ctx: Params) => proxy(req, ctx, 'PUT');
export const DELETE = (req: NextRequest, ctx: Params) => proxy(req, ctx, 'DELETE');

async function proxy(request: NextRequest, ctx: Params, method: string) {
  try {
    const session = await auth.api.getSession({ headers: await headers() });
    if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    const path = (await ctx.params).path ?? [];
    if (!isSafeProxyPath(path)) return NextResponse.json({ error: 'Invalid path' }, { status: 400 });
    if (path.length === 0) return NextResponse.json({ error: 'Not found' }, { status: 404 });

    const env = await getActiveEnvironmentApiKey((session as { session?: { id?: string } }).session?.id, session.user.id, true);
    if ('error' in env) return NextResponse.json({ error: env.error }, { status: 400 });

    // Spec 058: the read-only demo visitor gets masked data and no changes or exports
    const visitor = await isDemoVisitor(session.user.id);
    const blocked = visitor ? visitorBlockReason('commerce', method, path) : null;
    if (blocked) return NextResponse.json({ error: blocked }, { status: 403 });

    // The page names the environment it shows; another tab may have switched the session since (409, recorded)
    const refused = await checkProxyEnvironment(request, method, 'commerce', path, env);
    if (refused) return refused;
    // Spec 069: a tenant that requires two-factor sign-in is not entered without it, through a proxy either
    const twoFactor = await tenantEntryResponse(sessionToken(session), env.tenantId);
    if (twoFactor) return twoFactor;

    const role = requiredCommerceRole(method, path);
    const permission = await checkPermission(session.user.id, env.tenantId, env.environmentId, role);
    if (!permission.allowed) {
      return NextResponse.json({ error: permission.reason ?? `Requires ${role} role or higher` }, { status: 403 });
    }

    // The export is a file (orders/export.csv) and takes no trailing slash
    const isFile = /\.(csv|json)$/.test(path[path.length - 1] ?? '');
    const url = upstreamUrl(CMS_API_URL, '/v2/admin/commerce', path, !isFile);
    if (!url) return NextResponse.json({ error: 'Invalid path' }, { status: 400 });
    request.nextUrl.searchParams.forEach((value, key) => {
      if (key !== 'auth_token') url.searchParams.set(key, value);
    });

    const forward: Record<string, string> = {
      Authorization: `Bearer ${env.apiKey}`,
      'Content-Type': request.headers.get('content-type') || 'application/json',
      'X-Tenant-Id': env.tenantId,
      'X-Environment-Id': env.environmentId,
      ...actorHeaders(session.user.email),
      ...maskHeaders(visitor),
    };

    let body: ArrayBuffer | undefined;
    if (method !== 'GET' && method !== 'DELETE') {
      body = await request.arrayBuffer().catch(() => undefined);
      if (body && body.byteLength === 0) body = undefined;
    }

    const res = await fetch(url.toString(), { method, headers: forward, body, cache: 'no-store' });
    if ([204, 205, 304].includes(res.status)) return new NextResponse(null, { status: res.status });

    const out = proxyResponseHeaders(res.headers, { 'Cache-Control': 'no-store' });
    return new NextResponse(await res.arrayBuffer(), { status: res.status, headers: out });
  } catch (error) {
    // Only the error's message: never the request, which may carry credentials
    console.error('Commerce proxy error:', error instanceof Error ? error.message : 'unknown error');
    return NextResponse.json({ error: 'Failed to reach the CMS API' }, { status: 502 });
  }
}
