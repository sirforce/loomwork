/** The two-factor rule (spec 069): pure, and then applied to sessions of the shared fixture's people */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const world = vi.hoisted(() => ({ current: null as unknown }));
vi.mock('@/lib/db', async () => {
  const { twoFactorWorld } = await import('../../fixtures/two-factor');
  world.current = twoFactorWorld();
  return { prisma: (world.current as ReturnType<typeof twoFactorWorld>).prisma };
});

// The auth library decides which session a request's cookies are: the first cookie of its own name, with a valid
// signature (here: ending in ".sig"). The gate must go by that session and by nothing it reads itself.
vi.mock('@/lib/auth', () => ({
  auth: {
    api: {
      getSession: vi.fn(async ({ headers, query }: { headers: Headers; query?: { disableCookieCache?: boolean } }) => {
        asked.push({ cookie: headers.get('cookie'), disableCookieCache: query?.disableCookieCache === true });
        const first = (headers.get('cookie') ?? '').split('; ').find((c) => c.startsWith('better-auth.session_token='));
        const value = first?.slice('better-auth.session_token='.length) ?? '';
        if (!value.endsWith('.sig')) return null;
        const token = value.slice(0, -4);
        const row = (world.current as ReturnType<typeof twoFactorWorld>).sessions.find((s) => s.token === token);
        return row && row.expiresAt > new Date() ? { session: { id: row.id, token: row.token }, user: { id: row.userId } } : null;
      }),
    },
  },
}));
const asked: Array<{ cookie: string | null; disableCookieCache: boolean }> = [];

import { PERSON_NAMES, PEOPLE, type PersonName } from '../../fixtures/access';
import type { twoFactorWorld } from '../../fixtures/two-factor';
import { carriedTenant, enrolEscape, standingExempt, superAdminsMustEnrol, twoFactorStanding } from '@/lib/two-factor/standing';
import { gateRequest, sessionStanding, tenantEntryRefusal } from '@/lib/two-factor/gate';
import { backupCodeStorage, backupCodesLeft, hashCode, isHashedCode } from '@/lib/two-factor/codes';

const w = () => world.current as ReturnType<typeof twoFactorWorld>;
const cookieOf = (token: string) => new Headers({ cookie: `better-auth.session_token=${token}.sig` });
beforeEach(() => {
  w().reset();
  asked.length = 0;
  vi.unstubAllEnvs();
});

describe('the rule', () => {
  const someone = { twoFactorEnabled: false, isSuperAdmin: false, isDemoVisitor: false };

  it('a person with two-factor: every session owes its second factor, wherever it is', () => {
    const person = { ...someone, twoFactorEnabled: true };
    expect(twoFactorStanding({ person, sessionVerified: false, requiringTenants: [] })).toMatchObject({ ok: false, action: 'verify' });
    expect(twoFactorStanding({ person, sessionVerified: true, requiringTenants: ['t1'] })).toEqual({ ok: true });
  });

  it('a person without it: sent to set it up only for a tenant that requires it', () => {
    expect(twoFactorStanding({ person: someone, sessionVerified: false, requiringTenants: [] })).toEqual({ ok: true });
    expect(twoFactorStanding({ person: someone, sessionVerified: false, requiringTenants: ['t1'] })).toMatchObject({ ok: false, action: 'enrol' });
  });

  it('super admins always, unless a local install says otherwise with both of its marks', () => {
    const root = { ...someone, isSuperAdmin: true };
    expect(twoFactorStanding({ person: root, sessionVerified: false, requiringTenants: [], env: {} })).toMatchObject({ ok: false, action: 'enrol' });
    expect(superAdminsMustEnrol({})).toBe(true);
    expect(superAdminsMustEnrol({ REQUIRE_SUPER_ADMIN_TWO_FACTOR: 'false' })).toBe(true);
    expect(superAdminsMustEnrol({ ALLOW_INSECURE_DEFAULT_SECRETS: 'true' })).toBe(true);
    expect(superAdminsMustEnrol({ REQUIRE_SUPER_ADMIN_TWO_FACTOR: 'false', ALLOW_INSECURE_DEFAULT_SECRETS: 'false' })).toBe(true);
    expect(superAdminsMustEnrol({ REQUIRE_SUPER_ADMIN_TWO_FACTOR: 'False', ALLOW_INSECURE_DEFAULT_SECRETS: 'true' })).toBe(false);
    const local = { REQUIRE_SUPER_ADMIN_TWO_FACTOR: 'false', ALLOW_INSECURE_DEFAULT_SECRETS: 'true' };
    expect(twoFactorStanding({ person: root, sessionVerified: false, requiringTenants: [], env: local })).toEqual({ ok: true });
    // The switch is about enrolling. A super admin who has two-factor still gives the code.
    expect(twoFactorStanding({ person: { ...root, twoFactorEnabled: true }, sessionVerified: false, requiringTenants: [], env: local })).toMatchObject({ ok: false, action: 'verify' });
  });

  it('the demo visitor is exempt', () => {
    expect(twoFactorStanding({ person: { ...someone, isDemoVisitor: true }, sessionVerified: false, requiringTenants: ['t1'] })).toEqual({ ok: true });
  });
});

describe('what a request says about its tenant', () => {
  it('reads the tenant id, the slug and the environment from the address and the header', () => {
    expect(carriedTenant('/api/tenants/tenant_a/members', null)).toEqual({ tenantId: 'tenant_a' });
    expect(carriedTenant('/api/tenants/tenant_a/environments/env_a_dev/api-keys', 'env_b_dev')).toEqual({ tenantId: 'tenant_a', environmentId: 'env_b_dev' });
    expect(carriedTenant('/t/acme/e/dev/content/pages', null)).toEqual({ tenantSlug: 'acme' });
    expect(carriedTenant('/open/env_a_dev/content/forms/f1', null)).toEqual({ environmentId: 'env_a_dev' });
    expect(carriedTenant('/api/cms/v2/pages/', 'env_a_dev')).toEqual({ environmentId: 'env_a_dev' });
    expect(carriedTenant('/content/pages', null)).toEqual({});
    // Nothing that is not an id is passed to a query
    expect(carriedTenant('/api/tenants/a%27b/members', 'x y')).toEqual({});
    // An id written with percent-escapes is the id the router will see
    expect(carriedTenant('/api/tenants/%74enant_a/members', null)).toEqual({ tenantId: 'tenant_a' });
    expect(carriedTenant('/t/%61cme/e/dev', null)).toEqual({ tenantSlug: 'acme' });
    expect(carriedTenant('/open/env_a_%64ev/content/pages', null)).toEqual({ environmentId: 'env_a_dev' });
    expect(carriedTenant('/api/tenants/%E0%A4%A/members', null)).toEqual({});
  });

  it('leaves the second-factor pages, the auth endpoints and the public pages open, and nothing that only looks like them', () => {
    for (const open of ['/two-factor', '/two-factor/setup', '/api/auth/get-session', '/api/auth/two-factor/verify-totp', '/api/two-factor', '/api/two-factor/disable', '/login', '/api/auth-config', '/api/internal/reviewers']) {
      expect(standingExempt(open), open).toBe(true);
    }
    for (const closed of ['/', '/dashboard', '/profile', '/api/session/context', '/api/user/profile', '/api/tenants/t/two-factor', '/two-factorx', '/api/authx', '/api/two-factor-extra', '/loginx', '/api/cms/v2/pages/']) {
      expect(standingExempt(closed), closed).toBe(false);
    }
    expect(enrolEscape('/api/session/switch')).toBe(true);
    expect(enrolEscape('/api/session/context')).toBe(false);
  });
});

describe('codes at rest', () => {
  it('a hash is the same for the same code and secret, and nothing else', () => {
    expect(hashCode('abcde-12345', 's1')).toBe(hashCode(' abcde-12345 ', 's1'));
    expect(hashCode('abcde-12345', 's1')).not.toBe(hashCode('abcde-12345', 's2'));
    expect(hashCode('abcde-12345', 's1')).not.toBe(hashCode('abcde-12346', 's1'));
    expect(isHashedCode(hashCode('x', 's'))).toBe(true);
    expect(hashCode('abcde-12345', 's1')).not.toContain('abcde');
  });

  it('stores hashes of fresh codes and leaves hashes as they are', async () => {
    const storage = backupCodeStorage(() => 's1');
    const stored = await storage.encrypt(JSON.stringify(['abcde-12345', 'fghij-67890']));
    expect(JSON.parse(stored)).toEqual([hashCode('abcde-12345', 's1'), hashCode('fghij-67890', 's1')]);
    expect(await storage.encrypt(stored)).toBe(stored);
    expect(await storage.decrypt(stored)).toBe(stored);
    await expect(storage.encrypt('"not a list"')).rejects.toThrow();
    expect(backupCodesLeft(stored)).toBe(2);
    expect(backupCodesLeft('not json')).toBe(0);
    expect(backupCodesLeft(null)).toBe(0);
  });
});

describe('applied to sessions: tenant A requires two-factor, tenant B does not', () => {
  /** Every way a request carries tenant A, and the same for B */
  const forA = [
    { pathname: '/api/tenants/tenant_a/members', environmentHeader: null },
    { pathname: '/t/acme/e/dev/content/pages', environmentHeader: null },
    { pathname: '/open/env_a_dev/content/forms/f1/entries/s1', environmentHeader: null },
    { pathname: '/api/cms/v2/pages/', environmentHeader: 'env_a_prod' },
    { pathname: '/api/forms/f1', environmentHeader: 'env_a_dev' },
  ];
  const forB = [
    { pathname: '/api/tenants/tenant_b/members', environmentHeader: null },
    { pathname: '/t/bravo/e/dev/content/pages', environmentHeader: null },
    { pathname: '/api/cms/v2/pages/', environmentHeader: 'env_b_dev' },
  ];
  const ask = (token: string, request: { pathname: string; environmentHeader: string | null }) => gateRequest({ ...request, headers: cookieOf(token) });

  it.each(PERSON_NAMES)('%s without two-factor', async (name: PersonName) => {
    vi.stubEnv('REQUIRE_SUPER_ADMIN_TWO_FACTOR', '');
    w().require('tenant_a');
    const session = w().signIn(name, { activeTenant: 'tenant_b' });
    const person = PEOPLE[name];
    for (const request of forA) {
      const refusal = await ask(session.token, request);
      if (person.isDemoVisitor) expect(refusal, request.pathname).toBeNull();
      else expect(refusal, request.pathname).toMatchObject({ action: 'enrol', url: '/two-factor/setup' });
    }
    for (const request of forB) {
      const refusal = await ask(session.token, request);
      // Only a super admin must have it wherever they go
      if (person.isSuperAdmin) expect(refusal, request.pathname).toMatchObject({ action: 'enrol' });
      else expect(refusal, request.pathname).toBeNull();
    }
  });

  it.each(PERSON_NAMES.filter((n) => n !== 'demoVisitor'))('%s with two-factor: a session that has not given the code goes nowhere', async (name: PersonName) => {
    w().require('tenant_a');
    w().enrol(name);
    const fresh = w().signIn(name, { verified: false });
    const passed = w().signIn(name, { verified: true });
    for (const request of [...forA, ...forB, { pathname: '/dashboard', environmentHeader: null }, { pathname: '/api/session/switch', environmentHeader: null }]) {
      expect(await ask(fresh.token, request), request.pathname).toMatchObject({ action: 'verify', url: '/two-factor' });
      expect(await ask(passed.token, request), request.pathname).toBeNull();
    }
  });

  it('the tenant the session is in always counts, whatever else the request names', async () => {
    w().require('tenant_a');
    const inA = w().signIn('aEditor', { activeTenant: 'tenant_a' });
    const page = { pathname: '/content/pages', environmentHeader: null };
    expect(await ask(inA.token, page)).toMatchObject({ action: 'enrol' });
    expect(await ask(inA.token, { pathname: '/api/session/context', environmentHeader: null })).toMatchObject({ action: 'enrol' });
    expect(await ask(inA.token, { pathname: '/api/cms/v2/pages/', environmentHeader: null })).toMatchObject({ action: 'enrol' });
    // Naming something else does not talk the rule out of it: another tenant, an environment of another
    // tenant, or an environment that does not exist. (They switch to the other tenant first.)
    for (const request of [
      { pathname: '/api/tenants/tenant_b/members', environmentHeader: null },
      { pathname: '/settings/team', environmentHeader: 'env_b_dev' },
      { pathname: '/settings/team', environmentHeader: 'x' },
      { pathname: '/api/session/context', environmentHeader: 'no_such_environment' },
      { pathname: '/t/nosuchslug/e/dev', environmentHeader: null },
    ]) {
      expect(await ask(inA.token, request), `${request.pathname} ${request.environmentHeader}`).toMatchObject({ action: 'enrol' });
    }
    w().require('tenant_a', false);
    expect(await ask(inA.token, page)).toBeNull();
  });

  it('an id written with percent-escapes is still that tenant', async () => {
    w().require('tenant_a');
    const inB = w().signIn('aEditor', { activeTenant: 'tenant_b' });
    for (const pathname of ['/api/tenants/%74enant_a/members', '/t/%61cme/e/dev/content', '/open/env_a_%64ev/content/pages']) {
      expect(await ask(inB.token, { pathname, environmentHeader: null }), pathname).toMatchObject({ action: 'enrol' });
    }
  });

  it('goes by the session the auth library accepts for the request, read from the database', async () => {
    w().require('tenant_a');
    w().enrol('aEditor');
    const unverified = w().signIn('aEditor', { verified: false });
    const verified = w().signIn('aEditor', { verified: true });
    const other = w().signIn('bOwner');
    const name = 'better-auth.session_token';
    // The library takes the first cookie of its name. A second one, or one under another name, with the token of
    // a session that would pass (the person's own verified one, anyone else's) changes nothing.
    for (const extra of [`${name}=${verified.token}.sig`, `${name}=${verified.token}.x`, `__Secure-${name}=${verified.token}.sig`, `${name}=${other.token}.sig`]) {
      const refusal = await gateRequest({ pathname: '/dashboard', headers: new Headers({ cookie: `${name}=${unverified.token}.sig; ${extra}` }), environmentHeader: null });
      expect(refusal, extra).toMatchObject({ action: 'verify' });
    }
    // A cookie the library does not accept (no valid signature) is no session, even when its token is a live one
    expect(await gateRequest({ pathname: '/dashboard', headers: new Headers({ cookie: `${name}=${verified.token}.forged` }), environmentHeader: null })).toMatchObject({ action: 'sign-in' });
    expect(await gateRequest({ pathname: '/dashboard', headers: new Headers({ cookie: `__Secure-${name}=${verified.token}.sig` }), environmentHeader: null })).toMatchObject({ action: 'sign-in' });
    // ...and the library is asked without its cookie cache, every time
    expect(asked.length).toBeGreaterThan(0);
    expect(asked.every((a) => a.disableCookieCache)).toBe(true);
  });

  it('a session that is in no tenant yet is put in one first, and asked about that one', async () => {
    w().require('tenant_a');
    const session = w().signIn('aEditor', { activeTenant: null });
    expect(await ask(session.token, { pathname: '/dashboard', environmentHeader: null })).toMatchObject({ action: 'enrol' });
    expect(w().sessions.find((s) => s.id === session.id)!.activeTenantId).toBe('tenant_a');
  });

  it('someone asked to set it up for one tenant can still list their tenants and go to another; a super admin cannot', async () => {
    w().require('tenant_a');
    const member = w().signIn('aEditor', { activeTenant: 'tenant_a' });
    for (const escape of ['/api/session/tenants', '/api/session/switch']) expect(await ask(member.token, { pathname: escape, environmentHeader: null }), escape).toBeNull();
    const root = w().signIn('superAdmin', { activeTenant: 'tenant_a' });
    for (const escape of ['/api/session/tenants', '/api/session/switch']) expect(await ask(root.token, { pathname: escape, environmentHeader: null }), escape).toMatchObject({ action: 'enrol' });
  });

  it('switching to a tenant that requires it is refused; to another, allowed', async () => {
    w().require('tenant_a');
    const session = w().signIn('aEditor', { activeTenant: 'tenant_b' });
    expect(await tenantEntryRefusal(session.token, 'tenant_a')).toMatchObject({ action: 'enrol', url: '/two-factor/setup' });
    expect(await tenantEntryRefusal(session.token, 'tenant_b')).toBeNull();
    w().enrol('aEditor');
    expect(await tenantEntryRefusal(session.token, 'tenant_a')).toMatchObject({ action: 'verify' });
    w().sessions.find((s) => s.id === session.id)!.twoFactorVerifiedAt = new Date();
    expect(await tenantEntryRefusal(session.token, 'tenant_a')).toBeNull();
  });

  it('a local install may let its super admin in without it; a tenant\'s rule still holds for members', async () => {
    vi.stubEnv('REQUIRE_SUPER_ADMIN_TWO_FACTOR', 'false');
    vi.stubEnv('ALLOW_INSECURE_DEFAULT_SECRETS', 'true');
    w().require('tenant_a');
    expect(await ask(w().signIn('superAdmin').token, { pathname: '/dashboard', environmentHeader: null })).toBeNull();
    expect(await ask(w().signIn('aOwner', { activeTenant: 'tenant_a' }).token, { pathname: '/dashboard', environmentHeader: null })).toMatchObject({ action: 'enrol' });
  });

  it('is not asked for exempt pages, a cookie that is no session, or a session that has run out', async () => {
    w().require('tenant_a');
    w().enrol('aEditor');
    const session = w().signIn('aEditor', { verified: false });
    for (const open of ['/two-factor', '/api/auth/two-factor/verify-totp', '/api/two-factor/disable', '/login']) expect(await ask(session.token, { pathname: open, environmentHeader: null }), open).toBeNull();
  });

  it('a cookie that is no live session is signed out, whatever a cached copy of the session says', async () => {
    const ended = { action: 'sign-in', url: '/login' };
    // No such session (it was deleted: a reset, signing out elsewhere), one that has run out, and a cookie that is not a token
    const old = w().signIn('aEditor', { expired: true });
    for (const token of ['nosuchtoken00000000', old.token, 'x']) {
      for (const pathname of ['/dashboard', '/api/session/context', '/api/two-factor', '/two-factor/setup', '/api/tenants/tenant_a/members']) {
        expect(await gateRequest({ pathname, headers: cookieOf(token), environmentHeader: null }), `${token} ${pathname}`).toMatchObject(ended);
      }
    }
    expect(await gateRequest({ pathname: '/dashboard', headers: new Headers(), environmentHeader: null })).toMatchObject(ended);
    expect(await sessionStanding(old.token)).toMatchObject({ live: false });
    expect(await tenantEntryRefusal('nosuchtoken00000000', 'tenant_b')).toMatchObject(ended);
    // A live one is not
    const live = w().signIn('aEditor');
    expect(await gateRequest({ pathname: '/dashboard', headers: cookieOf(live.token), environmentHeader: null })).toBeNull();
    w().sessions.splice(w().sessions.findIndex((x) => x.id === live.id), 1);
    expect(await gateRequest({ pathname: '/dashboard', headers: cookieOf(live.token), environmentHeader: null })).toMatchObject(ended);
  });
});
