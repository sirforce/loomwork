/**
 * GET /open/<environment id>/<page>: opens an Admin page in a given environment. The CMS API builds these links for
 * emails (form review requests, note mentions; see api/src/modules/forms/admin-links.ts), where it knows the
 * environment (its organization's externalId) but not the tenant or the signed-in user's active selection.
 *
 * Signed-in members with any role in the environment (super admins pass) get the environment selected for this
 * session, then a redirect to the page. Only Admin pages under /content, /commerce and /settings are opened.
 */
import { NextRequest, NextResponse } from 'next/server';
import { headers } from 'next/headers';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/db';
import { checkPermission } from '@/lib/permissions';

const SEGMENT = /^[A-Za-z0-9_-]{1,100}$/;
const AREAS = new Set(['content', 'commerce', 'settings']);

type Params = { params: Promise<{ environmentId: string; path?: string[] }> };

const redirect = (location: string) => new NextResponse(null, { status: 303, headers: { Location: location } });
const text = (status: number, body: string) => new NextResponse(body, { status, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });

export async function GET(_request: NextRequest, { params }: Params) {
  const { environmentId, path = [] } = await params;
  if (!SEGMENT.test(environmentId) || !path.length || !AREAS.has(path[0]) || !path.every((s) => SEGMENT.test(s))) {
    return text(404, 'Not found');
  }
  const page = `/${path.join('/')}`;

  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) return redirect(`/login?callbackUrl=${encodeURIComponent(`/open/${environmentId}${page}`)}`);

  const environment = await prisma.environment.findUnique({ where: { id: environmentId }, select: { id: true, tenantId: true } });
  if (!environment) return text(404, 'Not found');

  const permission = await checkPermission(session.user.id, environment.tenantId, environment.id, 'VIEWER');
  if (!permission.allowed) return text(403, "You don't have access to this environment. Ask an owner or admin of the tenant to invite you.");

  await prisma.session.update({
    where: { id: session.session.id },
    data: { activeTenantId: environment.tenantId, activeEnvironmentId: environment.id },
  });
  return redirect(page);
}
