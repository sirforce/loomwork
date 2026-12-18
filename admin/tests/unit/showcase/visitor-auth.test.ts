import { describe, it, expect, vi } from 'vitest';

vi.mock('../../../src/lib/db', () => ({ prisma: {} }));

import { createRateLimiter, visitorAuthGuard, clientIp, visitorMayCall, VISITOR_ALLOWED } from '../../../src/lib/demo-visitor-auth';
import { maskEmail, maskName, maskTeamForVisitor } from '../../../src/lib/demo-visitor';

const visitor = { id: 'v', isDemoVisitor: true };
const person = { id: 'p', isDemoVisitor: false };
const deps = (limiter = createRateLimiter({ max: 2, windowMs: 60_000 })) => ({
  findUserByEmail: vi.fn(async (email: string) => (email === 'demo@loomwork.link' ? visitor : person)),
  findUserById: vi.fn(async (id: string) => (id === 'v' ? visitor : person)),
  limiter,
});
const h = (ip = '198.51.100.7') => new Headers({ 'x-forwarded-for': `${ip}, 10.0.0.1` });

describe('visitor sign-in and account rules (spec 058 §2)', () => {
  it('rate-limits visitor sign-ins by IP', async () => {
    const d = deps();
    const signIn = (ip?: string) => visitorAuthGuard({ path: '/sign-in/email', body: { email: 'Demo@Loomwork.link' }, headers: h(ip) }, d);
    expect(await signIn()).toBeNull();
    expect(await signIn()).toBeNull();
    expect(await signIn()).toMatchObject({ status: 'TOO_MANY_REQUESTS' });
    expect(await signIn('203.0.113.1')).toBeNull(); // another IP has its own budget
  });

  it('never rate-limits other people here', async () => {
    const d = deps();
    for (let i = 0; i < 5; i++) {
      expect(await visitorAuthGuard({ path: '/sign-in/email', body: { email: 'ada@example.com' }, headers: h() }, d)).toBeNull();
    }
  });

  it('stops the visitor changing the password, profile or email, or resetting the password', async () => {
    const d = deps();
    for (const path of ['/change-password', '/set-password', '/update-user', '/change-email', '/delete-user', '/unlink-account']) {
      expect(await visitorAuthGuard({ path, body: {}, headers: h(), userId: 'v' }, d)).toMatchObject({ status: 'FORBIDDEN' });
      expect(await visitorAuthGuard({ path, body: {}, headers: h(), userId: 'p' }, d)).toBeNull();
    }
    for (const path of ['/request-password-reset', '/forget-password']) {
      expect(await visitorAuthGuard({ path, body: { email: 'demo@loomwork.link' }, headers: h() }, d)).toMatchObject({ status: 'FORBIDDEN' });
    }
  });

  it('refuses the visitor every session and account endpoint that is not on the allowlist', async () => {
    const d = deps();
    // The shared account: listing sessions leaks other visitors' tokens, revoking signs everyone out
    const refused = [
      '/list-sessions', '/revoke-session', '/revoke-sessions', '/revoke-other-sessions',
      '/list-accounts', '/account-info', '/get-access-token', '/refresh-token', '/link-social', '/verify-password',
      '/delete-user/callback', '/verify-email', '/reset-password', '/sign-up/email',
      '/some-endpoint-added-later',
    ];
    for (const path of refused) {
      expect(await visitorAuthGuard({ path, body: {}, headers: h(), userId: 'v' }, d), path).toMatchObject({ status: 'FORBIDDEN' });
      expect(await visitorAuthGuard({ path, body: {}, headers: h(), userId: 'p' }, d), path).toBeNull();
    }
  });

  it('lets the visitor sign in, sign out and read its own session', async () => {
    const d = deps(createRateLimiter({ max: 100, windowMs: 60_000 }));
    for (const path of ['/sign-in/email', '/sign-out', '/get-session', '/sign-in/social', '/callback/:id', '/ok', '/error']) {
      expect(visitorMayCall(path), path).toBe(true);
      expect(await visitorAuthGuard({ path, body: {}, headers: h(), userId: 'v' }, d), path).toBeNull();
    }
    expect([...VISITOR_ALLOWED].sort()).toEqual(['/callback/:id', '/error', '/get-session', '/ok', '/sign-in/email', '/sign-in/social', '/sign-out']);
    expect(visitorMayCall('/list-sessions')).toBe(false);
  });

  it('reads the client IP from the proxy headers', () => {
    expect(clientIp(h('192.0.2.5'))).toBe('192.0.2.5');
    expect(clientIp(new Headers({ 'x-real-ip': '192.0.2.9' }))).toBe('192.0.2.9');
    expect(clientIp(new Headers())).toBe('unknown');
  });

  it('expires the window', () => {
    let now = 0;
    const limiter = createRateLimiter({ max: 1, windowMs: 1000, now: () => now });
    expect(limiter.hit('a')).toBe(true);
    expect(limiter.hit('a')).toBe(false);
    now = 1001;
    expect(limiter.hit('a')).toBe(true);
  });
});

describe('team list for the visitor', () => {
  it('masks names and emails and hides invites', () => {
    expect(maskEmail('brent@example.com')).toBe('b•••@e•••.com');
    expect(maskName('Ada Lovelace')).toBe('A••• L•••');
    const out = maskTeamForVisitor({
      members: [{ id: 'm', role: 'OWNER', user: { id: 'u', email: 'owner@example.com', name: 'Owner Person', image: 'https://x/y.png' } }],
      invites: [{ id: 'i', email: 'new@example.com' }],
    });
    expect(out).toEqual({ members: [{ id: 'm', role: 'OWNER', user: { id: 'u', email: 'o•••@e•••.com', name: 'O••• P•••', image: null } }], invites: [] });
  });
});
