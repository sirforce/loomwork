/**
 * Where a session stands with two-factor sign-in (spec 069). One rule, asked by the middleware for every request
 * and again where a tenant is entered without its id in the address (the tenant switch, the CMS and forms proxies).
 *
 *  - A person with two-factor: every session must have passed the second factor (`verify` until it has).
 *  - A person without it: `enrol` when they are a super admin, or when the request carries a tenant that
 *    requires it. Other tenants stay open to them.
 *  - The demo visitor is exempt: a shared, read-only account cannot have a second factor.
 */
export type TwoFactorAction = 'verify' | 'enrol';
export type Standing = { ok: true } | { ok: false; action: TwoFactorAction; reason: string };

export interface StandingPerson {
  twoFactorEnabled: boolean;
  isSuperAdmin: boolean;
  isDemoVisitor: boolean;
}

export interface StandingInput {
  person: StandingPerson;
  /** Whether this session has passed the second factor */
  sessionVerified: boolean;
  /** Tenants the request carries that require two-factor (already filtered: only requiring ones) */
  requiringTenants: string[];
  env?: Record<string, string | undefined>;
}

/**
 * The rule for super admins can be lifted on a local install only: `REQUIRE_SUPER_ADMIN_TWO_FACTOR=false` counts
 * together with `ALLOW_INSECURE_DEFAULT_SECRETS=true` (how the root compose file marks itself), never by itself.
 */
export function superAdminsMustEnrol(env: Record<string, string | undefined> = process.env): boolean {
  const lifted = (env.REQUIRE_SUPER_ADMIN_TWO_FACTOR ?? '').trim().toLowerCase() === 'false';
  const local = (env.ALLOW_INSECURE_DEFAULT_SECRETS ?? '').trim().toLowerCase() === 'true';
  return !(lifted && local);
}

export function twoFactorStanding(input: StandingInput): Standing {
  const { person } = input;
  if (person.isDemoVisitor) return { ok: true };
  if (person.twoFactorEnabled) {
    return input.sessionVerified ? { ok: true } : { ok: false, action: 'verify', reason: 'This session has not given its second factor yet' };
  }
  if (person.isSuperAdmin && superAdminsMustEnrol(input.env)) {
    return { ok: false, action: 'enrol', reason: 'Super admins must use two-factor sign-in' };
  }
  if (input.requiringTenants.length > 0) return { ok: false, action: 'enrol', reason: 'This tenant requires two-factor sign-in' };
  return { ok: true };
}

/**
 * Paths that stay reachable whatever the standing: the second-factor pages and their endpoints, the auth
 * endpoints (sign in, sign out, read the session), and the public pages. None of them shows anything of a tenant.
 */
const OPEN_PREFIXES = ['/two-factor', '/api/auth', '/api/two-factor', '/api/auth-config', '/login', '/register', '/forgot-password', '/reset-password', '/invite', '/api/internal'];

export function standingExempt(pathname: string): boolean {
  return OPEN_PREFIXES.some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`));
}

/**
 * The way out for someone who is asked to enrol because of one tenant: listing their tenants and switching to
 * another. (The switch itself refuses a tenant that requires two-factor.) Not for super admins, who must enrol
 * wherever they are, and not for a session that owes its second factor.
 */
const ENROL_ESCAPES = new Set(['/api/session/tenants', '/api/session/switch', '/api/session/tenant']);

export function enrolEscape(pathname: string): boolean {
  return ENROL_ESCAPES.has(pathname);
}

/** What a request says about the tenant it is for, from its address and headers alone */
export interface CarriedTenant {
  tenantId?: string;
  tenantSlug?: string;
  environmentId?: string;
}

const ID = /^[A-Za-z0-9_-]{1,100}$/;

export function carriedTenant(pathname: string, environmentHeader: string | null): CarriedTenant {
  const carried: CarriedTenant = {};
  // As the router will see them: an id written with percent-escapes is still that id
  const parts = pathname.split('/').filter(Boolean).map((part) => {
    try {
      return decodeURIComponent(part);
    } catch {
      return part;
    }
  });
  // /api/tenants/<id>/…
  if (parts[0] === 'api' && parts[1] === 'tenants' && parts[2] && ID.test(parts[2])) carried.tenantId = parts[2];
  // /t/<slug>/…
  if (parts[0] === 't' && parts[1] && ID.test(parts[1])) carried.tenantSlug = parts[1];
  // /open/<environment id>/…
  if (parts[0] === 'open' && parts[1] && ID.test(parts[1])) carried.environmentId = parts[1];
  // …/environments/<id>/… under a tenant is covered by the tenant id; the header names the environment of a proxy call
  if (environmentHeader && ID.test(environmentHeader)) carried.environmentId = carried.environmentId ?? environmentHeader;
  return carried;
}
