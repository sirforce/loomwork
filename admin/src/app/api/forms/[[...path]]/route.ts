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
import { requiredRole } from '@/lib/forms/proxy-rules';

const CMS_API_URL = process.env.CMS_API_URL || 'http://localhost:3800';
const SEGMENT = /^[A-Za-z0-9_-][A-Za-z0-9._-]*$/;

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
    if (path.some((s) => !SEGMENT.test(s))) return NextResponse.json({ error: 'Invalid path' }, { status: 400 });

    const env = await getActiveEnvironmentApiKey((session as { session?: { id?: string } }).session?.id, session.user.id, true);
    if ('error' in env) return NextResponse.json({ error: env.error }, { status: 400 });

    // Spec 058: the read-only demo visitor gets masked data and no changes or exports
    const visitor = await isDemoVisitor(session.user.id);
    const blocked = visitor ? visitorBlockReason('forms', method, path) : null;
    if (blocked) return NextResponse.json({ error: blocked }, { status: 403 });

    // The page names the environment it shows; another tab may have switched the session since (409, recorded)
    const refused = await checkProxyEnvironment(request, method, 'forms', path, env);
    if (refused) return refused;

    const role = requiredRole(method, path);
    const permission = await checkPermission(session.user.id, env.tenantId, env.environmentId, role);
    if (!permission.allowed) {
      return NextResponse.json({ error: permission.reason ?? `Requires ${role} role or higher` }, { status: 403 });
    }

    // Exports are files (export.csv, export.json) and take no trailing slash
    const isFile = /\.(csv|json)$/.test(path[path.length - 1] ?? '');
    const url = new URL(`/v2/admin/forms/${path.join('/')}${path.length && !isFile ? '/' : ''}`, CMS_API_URL);
    request.nextUrl.searchParams.forEach((value, key) => {
      if (key !== 'auth_token') url.searchParams.set(key, value);
    });

    const forward: Record<string, string> = {
      Authorization: `Bearer ${env.apiKey}`,
      'Content-Type': request.headers.get('content-type') || 'application/json',
      'X-Tenant-Id': env.tenantId,
      'X-Environment-Id': env.environmentId,
      'X-Loomwork-Actor': session.user.email,
      ...maskHeaders(visitor),
    };

    let body: ArrayBuffer | undefined;
    if (method !== 'GET' && method !== 'DELETE') {
      body = await request.arrayBuffer().catch(() => undefined);
      if (body && body.byteLength === 0) body = undefined;
    }

    const res = await fetch(url.toString(), { method, headers: forward, body });
    if ([204, 205, 304].includes(res.status)) return new NextResponse(null, { status: res.status });

    const out = new Headers({ 'Content-Type': res.headers.get('Content-Type') || 'application/json' });
    const disposition = res.headers.get('Content-Disposition');
    if (disposition) out.set('Content-Disposition', disposition);
    return new NextResponse(await res.arrayBuffer(), { status: res.status, headers: out });
  } catch (error) {
    console.error('Forms proxy error:', error);
    return NextResponse.json({ error: 'Failed to reach the CMS API' }, { status: 502 });
  }
}
