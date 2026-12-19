/**
 * The two-factor rule applied to a real session (spec 069): reads the session, the person and the tenants the
 * request is for, and answers with their standing. Used by the middleware for every request, and by the places
 * where a tenant is entered without its id in the address.
 */
import { NextResponse } from 'next/server';
import { prisma } from '@/lib/db';
import { auth } from '@/lib/auth';
import { ensureActiveSelection } from '@/lib/active-selection';
import { carriedTenant, enrolEscape, standingExempt, twoFactorStanding, type CarriedTenant, type Standing, type TwoFactorAction } from './standing';

export const TWO_FACTOR_REQUIRED = 'TWO_FACTOR_REQUIRED';

/**
 * The tenants a request names (by id, slug or environment) that require two-factor sign-in. A name that is no
 * tenant or environment names nothing: it must not be a way to talk the rule out of looking at the session's own
 * tenant, which always counts as well (sessionStanding).
 */
async function requiring(carried: CarriedTenant): Promise<string[]> {
  const found: string[] = [];
  if (carried.tenantId || carried.tenantSlug) {
    const tenant = await prisma.tenant.findFirst({
      where: carried.tenantId ? { id: carried.tenantId } : { slug: carried.tenantSlug! },
      select: { id: true, requireTwoFactor: true },
    });
    if (tenant?.requireTwoFactor) found.push(tenant.id);
  }
  if (carried.environmentId) {
    const environment = await prisma.environment.findUnique({ where: { id: carried.environmentId }, select: { tenant: { select: { id: true, requireTwoFactor: true } } } });
    if (environment?.tenant.requireTwoFactor && !found.includes(environment.tenant.id)) found.push(environment.tenant.id);
  }
  return found;
}

export interface SessionStanding {
  /**
   * False when the token is no session, or one that has run out. The auth library keeps a signed copy of a
   * session in a cookie for a few minutes and would go on accepting it; the database is what counts here, so
   * that ending a session (a reset, turning two-factor off, signing out elsewhere) takes effect at once.
   */
  live: boolean;
  standing: Standing;
  /** Whether the person is a super admin (they get no way round enrolment) */
  superAdmin: boolean;
}

/**
 * The standing of the session with this token for a request that carries these tenants. A token that is no
 * session (or one that has run out) is fine here: signing in is somebody else's check.
 */
export async function sessionStanding(token: string, carried: CarriedTenant = {}, env: Record<string, string | undefined> = process.env): Promise<SessionStanding> {
  const session = await prisma.session.findUnique({
    where: { token },
    select: {
      id: true,
      userId: true,
      expiresAt: true,
      twoFactorVerifiedAt: true,
      activeTenantId: true,
      user: { select: { twoFactorEnabled: true, isSuperAdmin: true, isDemoVisitor: true } },
      tenant: { select: { id: true, requireTwoFactor: true } },
    },
  });
  if (!session || session.expiresAt < new Date()) return { live: false, standing: { ok: true }, superAdmin: false };
  const person = { twoFactorEnabled: session.user.twoFactorEnabled === true, isSuperAdmin: session.user.isSuperAdmin, isDemoVisitor: session.user.isDemoVisitor };
  const answer = (requiringTenants: string[]): SessionStanding => ({
    live: true,
    standing: twoFactorStanding({ person, sessionVerified: session.twoFactorVerifiedAt !== null, requiringTenants, env }),
    superAdmin: person.isSuperAdmin,
  });
  // The tenant does not matter for these: no need to look it up
  if (person.isDemoVisitor || person.twoFactorEnabled || person.isSuperAdmin) return answer([]);

  // Both count: the tenants the request names, and the tenant the session is in (pages and routes that name none
  // show that one, and a request cannot be trusted to name the tenant it will really be served from). A session
  // that is in no tenant yet is put in one first (as its first page would), so that the rule is asked about the
  // tenant it is about to show. Someone asked to enrol because of the tenant they are in switches to another one.
  const named = await requiring(carried);
  let active = session.tenant;
  if (!session.activeTenantId) {
    const selection = await ensureActiveSelection(session.id, session.userId);
    active = selection ? await prisma.tenant.findUnique({ where: { id: selection.tenantId }, select: { id: true, requireTwoFactor: true } }) : null;
  }
  return answer([...named, ...(active?.requireTwoFactor && !named.includes(active.id) ? [active.id] : [])]);
}

export interface GateRefusal {
  /** `sign-in`: the cookie is not a session any more */
  action: TwoFactorAction | 'sign-in';
  reason: string;
  /** The page that settles it */
  url: string;
}

export const twoFactorPage = (action: TwoFactorAction | 'sign-in') => (action === 'sign-in' ? '/login' : twoFactorPageOf(action));
const twoFactorPageOf = (action: TwoFactorAction) => (action === 'verify' ? '/two-factor' : '/two-factor/setup');

const ENDED: GateRefusal = { action: 'sign-in', reason: 'Your session has ended. Sign in again.', url: '/login' };

/**
 * What the middleware asks: may this request go on? Null when it may.
 *
 * The session is the one the auth library itself accepts for these headers (its cookie name, its choice among
 * duplicate cookies, its signature check), read from the database and not from the library's cookie cache. Reading
 * the cookie here in any other way would let a request show one session to this check and another to the page.
 */
export async function gateRequest(input: { pathname: string; headers: Headers; environmentHeader: string | null }): Promise<GateRefusal | null> {
  const session = await auth.api.getSession({ headers: input.headers, query: { disableCookieCache: true } }).catch(() => null);
  const token = sessionToken(session);
  // A session cookie that is no live session: signed out, whatever a cached copy says
  if (!token) return ENDED;
  const exempt = standingExempt(input.pathname);
  const { live, standing, superAdmin } = await sessionStanding(token, exempt ? {} : carriedTenant(input.pathname, input.environmentHeader));
  if (!live) return ENDED;
  if (exempt || standing.ok) return null;
  if (standing.action === 'enrol' && !superAdmin && enrolEscape(input.pathname)) return null;
  return { action: standing.action, reason: standing.reason, url: twoFactorPage(standing.action) };
}

/**
 * Entering a tenant by choosing it (the tenant switch): may this session go in? Null when it may.
 * The middleware cannot know the target, which is in the request's body.
 */
export async function tenantEntryRefusal(token: string | null, tenantId: string): Promise<GateRefusal | null> {
  if (!token) return null;
  const { live, standing } = await sessionStanding(token, { tenantId });
  if (!live) return ENDED;
  return standing.ok ? null : { action: standing.action, reason: standing.reason, url: twoFactorPage(standing.action) };
}

/** The body of a refusal, the same from the middleware and from routes */
export function refusalBody(refusal: GateRefusal) {
  if (refusal.action === 'sign-in') return { error: 'Unauthorized', code: 'SESSION_ENDED' };
  return { error: refusal.reason, code: TWO_FACTOR_REQUIRED, action: refusal.action, url: refusal.url };
}

/** The status that goes with a refusal */
export const refusalStatus = (refusal: GateRefusal) => (refusal.action === 'sign-in' ? 401 : 403);

/**
 * For a route that enters a tenant without the tenant in its address (the tenant switch, the API proxies): the
 * 403 to answer with, or null when the session may go in. The middleware asks the same rule first; this is the
 * second check, at the place where the tenant is known for certain.
 */
export async function tenantEntryResponse(token: string | null | undefined, tenantId: string): Promise<NextResponse | null> {
  const refusal = await tenantEntryRefusal(token ?? null, tenantId);
  return refusal ? NextResponse.json(refusalBody(refusal), { status: refusalStatus(refusal), headers: { 'Cache-Control': 'no-store' } }) : null;
}

/** The token of a session as the auth library returns it (null when there is none) */
export function sessionToken(session: unknown): string | null {
  const token = (session as { session?: { token?: unknown } } | null | undefined)?.session?.token;
  return typeof token === 'string' && token ? token : null;
}
