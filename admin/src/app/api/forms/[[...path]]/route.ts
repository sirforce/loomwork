/**
 * Forms admin proxy (spec 053): /api/forms/<path> → CMS API /v2/admin/forms/<path>.
 *
 * - Requires a signed-in user with a role in the active environment: Viewer to
 *   read, Editor to change, Admin to delete a form. Super admins pass.
 * - Uses the environment's write key (the admin forms routes need it even to
 *   read) and sends the user's email as X-Loomwork-Actor for the timeline.
 * - Passes exports (CSV, JSON) through with their content type and filename.
 */
import { NextRequest, NextResponse } from 'next/server';
import { headers } from 'next/headers';
import { auth } from '@/lib/auth';
import { getActiveEnvironmentApiKey } from '@/lib/active-environment';
import { checkProxyEnvironment } from '@/lib/proxy-environment';
import { checkPermission } from '@/lib/permissions';
import { isDemoVisitor, maskHeaders, visitorBlockReason } from '@/lib/demo-visitor';
import { isSafeProxyPath, proxyResponseHeaders, upstreamUrl } from '@/lib/proxy-path';
import { requiredRole } from '@/lib/forms/proxy-rules';
import { isFormsExportPath, redactSecrets } from '@/lib/forms/redact-secrets';
import { hasMinimumRole } from '@/lib/permissions';
import { identityHeaders } from '@/lib/actor-headers';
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

    const env = await getActiveEnvironmentApiKey((session as { session?: { id?: string } }).session?.id, session.user.id, true);
    if ('error' in env) return NextResponse.json({ error: env.error }, { status: 400 });

    // Spec 058: the read-only demo visitor gets masked data and no changes or exports
    const visitor = await isDemoVisitor(session.user.id);
    const blocked = visitor ? visitorBlockReason('forms', method, path) : null;
    if (blocked) return NextResponse.json({ error: blocked }, { status: 403 });

    // The page names the environment it shows; another tab may have switched the session since (409, recorded)
    const refused = await checkProxyEnvironment(request, method, 'forms', path, env);
    if (refused) return refused;
    // Spec 069: a tenant that requires two-factor sign-in is not entered without it, through a proxy either
    const twoFactor = await tenantEntryResponse(sessionToken(session), env.tenantId);
    if (twoFactor) return twoFactor;

    const role = requiredRole(method, path);
    const permission = await checkPermission(session.user.id, env.tenantId, env.environmentId, role);
    if (!permission.allowed) {
      return NextResponse.json({ error: permission.reason ?? `Requires ${role} role or higher` }, { status: 403 });
    }

    // Exports are files (export.csv, export.json) and take no trailing slash
    const isFile = /\.(csv|json)$/.test(path[path.length - 1] ?? '');
    const url = upstreamUrl(CMS_API_URL, '/v2/admin/forms', path, !isFile);
    if (!url) return NextResponse.json({ error: 'Invalid path' }, { status: 400 });
    request.nextUrl.searchParams.forEach((value, key) => {
      if (key !== 'auth_token') url.searchParams.set(key, value);
    });

    const forward: Record<string, string> = {
      Authorization: `Bearer ${env.apiKey}`,
      'Content-Type': request.headers.get('content-type') || 'application/json',
      'X-Tenant-Id': env.tenantId,
      'X-Environment-Id': env.environmentId,
      // Who is acting, and the role they hold in this environment, signed for it (spec 051). Deciding a form
      // review is allowed by that identity, not by the key (spec 068).
      ...identityHeaders({ email: session.user.email, id: session.user.id, role: permission.role ?? 'VIEWER', superAdmin: permission.superAdmin === true, environmentId: env.environmentId }),
      ...maskHeaders(visitor),
    };

    let body: ArrayBuffer | undefined;
    if (method !== 'GET' && method !== 'DELETE') {
      body = await request.arrayBuffer().catch(() => undefined);
      if (body && body.byteLength === 0) body = undefined;
    }

    const res = await fetch(url.toString(), { method, headers: forward, body });
    if ([204, 205, 304].includes(res.status)) return new NextResponse(null, { status: res.status });

    const outHeaders = proxyResponseHeaders(res.headers);
    const bytes = await res.arrayBuffer();

    // Viewers and Editors must not receive webhook secrets or tokenised URLs in JSON (settings, JSON exports,
    // and the bodies of errors, which can quote what was sent)
    const isAdmin = hasMinimumRole(permission.role ?? 'VIEWER', 'ADMIN');
    // Every method: a save, a publish or a dry run answers with the form (and its settings) too. Redacting only
    // reads let a person below Admin read a step's signing secret from the answer to their own save.
    if (!isAdmin) {
      const type = (res.headers.get('Content-Type') || '').toLowerCase();
      if (type.includes('application/json') || (isFormsExportPath(path) && type.includes('json'))) {
        try {
          const json = JSON.parse(new TextDecoder().decode(bytes));
          return new NextResponse(JSON.stringify(redactSecrets(json)), { status: res.status, headers: outHeaders });
        } catch {
          // Leave non-JSON bodies alone (e.g. CSV submission exports)
        }
      }
    }

    return new NextResponse(bytes, { status: res.status, headers: outHeaders });
  } catch (error) {
    console.error('Forms proxy error:', error);
    return NextResponse.json({ error: 'Failed to reach the CMS API' }, { status: 502 });
  }
}
