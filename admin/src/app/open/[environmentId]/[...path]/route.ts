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
import { sessionToken, tenantEntryRefusal } from '@/lib/two-factor/gate';

const ID = /^[A-Za-z0-9_-]{1,100}$/;
// One path segment of an Admin page: a slug may be 255 characters and hold dots, spaces or accents; `*` is the
// editor's own address for a page without a type (/content/pages/*/<slug>). Never a slash, a backslash, a control
// character, or a segment that walks the path. Segments are encoded again when the address is built.
const SEGMENT = /^[^/\\\u0000-\u001f\u007f]{1,255}$/;
const walks = (segment: string) => segment === '.' || segment === '..';
const AREAS = new Set(['content', 'commerce', 'settings']);

type Params = { params: Promise<{ environmentId: string; path?: string[] }> };

const redirect = (location: string) => new NextResponse(null, { status: 303, headers: { Location: location } });
const text = (status: number, body: string) => new NextResponse(body, { status, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });

/** Spec 068: an email action link's two parameters. Nothing else of a query string is carried along. */
const DECIDE = /^[A-Za-z][A-Za-z0-9_]{0,39}$/;
const TOKEN = /^v1\.\d{1,12}\.[A-Za-z0-9_-]{43}$/;
/** Spec 071: the review note a mention mail points at. */
const NOTE = /^[A-Za-z0-9]{1,40}$/;

export async function GET(request: NextRequest, { params }: Params) {
  const { environmentId, path = [] } = await params;
  if (!ID.test(environmentId) || !path.length || !AREAS.has(path[0]) || !path.every((s) => SEGMENT.test(s) && !walks(s))) {
    return text(404, 'Not found');
  }
  const decide = request.nextUrl.searchParams.get('decide');
  const token = request.nextUrl.searchParams.get('t');
  // Opening the link decides nothing: the page it leads to asks for a confirmation (and only a POST decides)
  const note = request.nextUrl.searchParams.get('note');
  const action =
    decide && token && DECIDE.test(decide) && TOKEN.test(token)
      ? `?decide=${encodeURIComponent(decide)}&t=${encodeURIComponent(token)}`
      : note && NOTE.test(note)
        ? `?note=${note}`
        : '';
  const page = `/${path.map((s) => (s === '*' ? s : encodeURIComponent(s))).join('/')}${action}`;

  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) return redirect(`/login?callbackUrl=${encodeURIComponent(`/open/${environmentId}${page}`)}`);

  const environment = await prisma.environment.findUnique({ where: { id: environmentId }, select: { id: true, tenantId: true } });
  if (!environment) return text(404, 'Not found');

  const permission = await checkPermission(session.user.id, environment.tenantId, environment.id, 'VIEWER');
  if (!permission.allowed) return text(403, "You don't have access to this environment. Ask an owner or admin of the tenant to invite you.");

  // Spec 069: a tenant that requires two-factor sign-in is not entered without it (the middleware asks first;
  // this is the place where the tenant is known for certain)
  const refusal = await tenantEntryRefusal(sessionToken(session), environment.tenantId);
  if (refusal) return redirect(`${refusal.url}?callbackUrl=${encodeURIComponent(`/open/${environmentId}${page}`)}`);

  await prisma.session.update({
    where: { id: session.session.id },
    data: { activeTenantId: environment.tenantId, activeEnvironmentId: environment.id },
  });
  return redirect(page);
}
