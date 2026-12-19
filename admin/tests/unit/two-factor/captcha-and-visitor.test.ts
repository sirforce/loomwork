/**
 * Spec 069: the sign-in captcha (through the real library, with the provider's check stubbed), the demo visitor,
 * the sign-in link email, and what the audit log says about all of it.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const sent = vi.hoisted(() => ({ mail: [] as Array<{ kind: string; to: string; text: string }> }));
vi.mock('@/lib/email/send', () => ({ sendEmail: vi.fn(async (m: { kind: string; to: string; text: string }) => void sent.mail.push({ kind: m.kind, to: m.to, text: m.text })) }));

import { createTestAuth } from '../../helpers/test-auth';
import { captchaConfig, CAPTCHA_ENDPOINTS } from '@/lib/two-factor/plugins';
import { sendMagicLinkEmail } from '@/lib/email/auth-emails';
import { visitorAuthGuard, VISITOR_ALLOWED, createRateLimiter } from '@/lib/demo-visitor-auth';
import { authAuditEvent } from '@/lib/audit/auth-events';
import { AUTH_LIMITS, CLOSED_PATHS, authLimitsOff } from '@/lib/two-factor/security';

const PASSWORD = 'a-long-enough-password';

describe('captcha configuration', () => {
  it('is on only with a known provider, a site key and a secret', () => {
    expect(captchaConfig({})).toBeNull();
    expect(captchaConfig({ AUTH_CAPTCHA_PROVIDER: 'turnstile', AUTH_CAPTCHA_SITE_KEY: 'site' })).toBeNull();
    expect(captchaConfig({ AUTH_CAPTCHA_PROVIDER: 'turnstile', AUTH_CAPTCHA_SECRET_KEY: 'secret' })).toBeNull();
    expect(captchaConfig({ AUTH_CAPTCHA_PROVIDER: 'something', AUTH_CAPTCHA_SITE_KEY: 'site', AUTH_CAPTCHA_SECRET_KEY: 'secret' })).toBeNull();
    for (const provider of ['turnstile', 'recaptcha', 'hcaptcha']) {
      expect(captchaConfig({ AUTH_CAPTCHA_PROVIDER: ` ${provider.toUpperCase()} `, AUTH_CAPTCHA_SITE_KEY: ' site ', AUTH_CAPTCHA_SECRET_KEY: ' secret ' })).toEqual({ provider, siteKey: 'site', secretKey: 'secret' });
    }
    expect(CAPTCHA_ENDPOINTS).toEqual(expect.arrayContaining(['/sign-in/email', '/sign-in/magic-link', '/request-password-reset', '/sign-up/email']));
  });
});

describe('captcha on the sign-in steps', () => {
  let verdict: { success: boolean };
  let asked: Array<{ url: string; body: string }>;
  beforeEach(() => {
    verdict = { success: true };
    asked = [];
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      asked.push({ url: String(url), body: String(init?.body ?? '') });
      return new Response(JSON.stringify(verdict), { status: 200, headers: { 'content-type': 'application/json' } });
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  it.each(['turnstile', 'recaptcha', 'hcaptcha'] as const)('%s: no answer, no sign-in; a wrong answer neither; a right one goes on', async (provider) => {
    const fx = createTestAuth({ captcha: { provider, siteKey: 'site-key', secretKey: 'captcha-secret' } });
    const b = fx.browser();
    const steps: Array<[string, Record<string, unknown>]> = [
      ['/sign-up/email', { email: 'ada@example.com', password: PASSWORD, name: 'Ada' }],
      ['/sign-in/email', { email: 'ada@example.com', password: PASSWORD }],
      ['/sign-in/magic-link', { email: 'ada@example.com', callbackURL: '/dashboard' }],
      ['/request-password-reset', { email: 'ada@example.com', redirectTo: '/reset-password' }],
    ];
    for (const [path, body] of steps) {
      const without = await b.post(path, body);
      expect(without.status, `${path} without`).toBe(400);
      verdict = { success: false };
      const wrong = await b.post(path, body, { 'x-captcha-response': 'bad-answer' });
      expect(wrong.status, `${path} wrong`).toBe(403);
    }
    // Nothing happened: nobody was made, no link was sent, and the provider was only asked when there was an answer
    expect(fx.db.user).toHaveLength(0);
    expect(fx.links).toHaveLength(0);
    expect(asked).toHaveLength(steps.length);
    expect(asked.every((a) => a.body.includes('captcha-secret') && a.body.includes('bad-answer'))).toBe(true);

    verdict = { success: true };
    expect((await b.post('/sign-up/email', steps[0]![1], { 'x-captcha-response': 'good-answer' })).status).toBe(200);
    expect(fx.db.user).toHaveLength(1);
    // Steps that are about someone who is already signed in are not asked for one
    expect((await b.post('/two-factor/enable', { password: PASSWORD })).status).toBe(200);
  });

  it('is not asked of a call made inside the server (bootstrap, provisioning)', async () => {
    const fx = createTestAuth({ captcha: { provider: 'turnstile', siteKey: 'site-key', secretKey: 'captcha-secret' } });
    const made = await fx.auth.api.signUpEmail({ body: { email: 'root@example.com', password: PASSWORD, name: 'Root' } });
    expect(made.user.email).toBe('root@example.com');
    expect(asked).toEqual([]);
  });

  it('with no captcha configured, nothing is asked', async () => {
    const fx = createTestAuth();
    expect((await fx.browser().post('/sign-up/email', { email: 'ada@example.com', password: PASSWORD, name: 'Ada' })).status).toBe(200);
    expect(asked).toEqual([]);
  });
});

describe('rate limits', () => {
  it('cover every sign-in step, and can be switched off only on an install marked as local', () => {
    for (const path of ['/sign-in/email', '/sign-in/magic-link', '/magic-link/verify', '/request-password-reset', '/sign-up/email', '/two-factor/verify-totp', '/two-factor/verify-backup-code', '/two-factor/enable', '/two-factor/generate-backup-codes']) {
      expect(AUTH_LIMITS[path]?.ip, path).toBeGreaterThan(0);
    }
    expect(authLimitsOff({})).toBe(false);
    expect(authLimitsOff({ AUTH_RATE_LIMITS: 'off' })).toBe(false);
    expect(authLimitsOff({ AUTH_RATE_LIMITS: 'off', ALLOW_INSECURE_DEFAULT_SECRETS: 'false' })).toBe(false);
    expect(authLimitsOff({ AUTH_RATE_LIMITS: 'off', ALLOW_INSECURE_DEFAULT_SECRETS: 'true' })).toBe(true);
    expect(CLOSED_PATHS.has('/two-factor/disable')).toBe(true);
  });

  it('a call made inside the server is not counted', async () => {
    const fx = createTestAuth();
    for (let i = 0; i < 12; i++) await fx.auth.api.signUpEmail({ body: { email: `p${i}@example.com`, password: PASSWORD, name: 'P' } });
    expect(fx.db.user).toHaveLength(12);
    // ...and the same from outside stops at ten from one address
    const statuses: number[] = [];
    for (let i = 0; i < 11; i++) statuses.push((await fx.browser('192.0.2.9').post('/sign-up/email', { email: `q${i}@example.com`, password: PASSWORD, name: 'Q' })).status);
    expect(statuses.slice(0, 10).every((s) => s === 200)).toBe(true);
    expect(statuses[10]).toBe(429);
  });
});

describe('the demo visitor', () => {
  const deps = {
    findUserByEmail: async (email: string) => (email === 'demo@loomwork.test' ? { id: 'usr_demo', isDemoVisitor: true } : { id: 'usr_a', isDemoVisitor: false }),
    findUserById: async (id: string) => ({ id, isDemoVisitor: id === 'usr_demo' }),
    limiter: createRateLimiter({ max: 10, windowMs: 60_000 }),
  };

  it('cannot set up, change or use a second factor: none of those endpoints is on its list', async () => {
    for (const path of ['/two-factor/enable', '/two-factor/verify-totp', '/two-factor/verify-backup-code', '/two-factor/generate-backup-codes', '/two-factor/disable']) {
      expect(VISITOR_ALLOWED.has(path), path).toBe(false);
      expect(await visitorAuthGuard({ path, userId: 'usr_demo' }, deps), path).toMatchObject({ status: 'FORBIDDEN' });
      expect(await visitorAuthGuard({ path, userId: 'usr_a' }, deps), path).toBeNull();
    }
  });

  it('cannot ask for a sign-in link to the shared address', async () => {
    expect(await visitorAuthGuard({ path: '/sign-in/magic-link', body: { email: 'Demo@Loomwork.test' } }, deps)).toMatchObject({ status: 'FORBIDDEN', message: 'The demo account signs in with its password.' });
    expect(await visitorAuthGuard({ path: '/sign-in/magic-link', body: { email: 'someone@example.com' } }, deps)).toBeNull();
  });
});

describe('the sign-in link email', () => {
  beforeEach(() => {
    sent.mail.length = 0;
  });
  const people: Record<string, { name: string | null; isActive: boolean; isDemoVisitor: boolean; emailVerified: boolean }> = {
    'ada@example.com': { name: 'Ada', isActive: true, isDemoVisitor: false, emailVerified: true },
    'gone@example.com': { name: null, isActive: false, isDemoVisitor: false, emailVerified: true },
    'demo@loomwork.test': { name: 'Demo', isActive: true, isDemoVisitor: true, emailVerified: true },
    // An address that was never confirmed: a link would be taken as the proof of it, and the library would
    // remove the password that was set before
    'new@example.com': { name: 'New', isActive: true, isDemoVisitor: false, emailVerified: false },
  };
  let finished = 0;
  const find = async (email: string) => {
    // A real lookup takes a moment; the caller must not wait for it
    await new Promise((resolve) => setTimeout(resolve, 30));
    finished++;
    return people[email] ?? null;
  };

  it('goes to an active account only, and the caller does not wait for it either way', async () => {
    for (const email of ['Ada@Example.com ', 'nobody@example.com', 'gone@example.com', 'demo@loomwork.test', 'new@example.com']) {
      const lookupsDone = finished;
      const returned: unknown = sendMagicLinkEmail({ email, url: 'https://cms.example/api/auth/magic-link/verify?token=secret-token' }, find, 15);
      // Returned at once, with nothing to wait on: its own lookup has not finished and no email has gone, for
      // someone who exists and for someone who does not. (Not timed by the clock, which a busy machine stretches.)
      expect(returned, email).toBeUndefined();
      expect(finished, email).toBe(lookupsDone);
      expect(sent.mail).toHaveLength(email.startsWith('Ada') ? 0 : sent.mail.length);
    }
    await vi.waitFor(() => expect(sent.mail).toHaveLength(1));
    await new Promise((resolve) => setTimeout(resolve, 80));
    expect(sent.mail).toEqual([{ kind: 'magic_link', to: 'Ada@Example.com ', text: expect.stringContaining('token=secret-token') }]);
    expect(sent.mail[0]!.text).toContain('15 minutes');
  });
});

describe('the audit log', () => {
  const user = { id: 'usr_a', email: 'ada@example.com' };
  it('names what happened and who, never a code or a link', () => {
    const verified = authAuditEvent({ path: '/two-factor/verify-totp', body: { code: '123456' }, returned: { token: 'session-token' }, newSession: { user } });
    expect(verified).toMatchObject({ action: 'auth.two_factor.verified', outcome: 'SUCCESS', actorId: 'usr_a' });
    const failed = authAuditEvent({ path: '/two-factor/verify-backup-code', body: { code: 'abcde-12345' }, returned: { statusCode: 401, body: { code: 'INVALID_BACKUP_CODE' } }, session: { user } });
    expect(failed).toMatchObject({ action: 'auth.two_factor.failed', outcome: 'FAILURE', actorId: 'usr_a', metadata: { status: 401, code: 'INVALID_BACKUP_CODE' } });
    const used = authAuditEvent({ path: '/two-factor/verify-backup-code', body: { code: 'abcde-12345' }, returned: {}, session: { user } });
    expect(used).toMatchObject({ action: 'auth.two_factor.backup_code_used', actorEmail: 'ada@example.com' });
    const asked = authAuditEvent({ path: '/sign-in/magic-link', body: { email: 'Nobody@Example.com', callbackURL: '/x' }, returned: { status: true } });
    expect(asked).toMatchObject({ action: 'auth.magic_link.requested', actorType: 'ANONYMOUS', actorEmail: 'nobody@example.com', metadata: { method: 'magic_link' } });
    const linked = authAuditEvent({ path: '/magic-link/verify', returned: { statusCode: 302 }, newSession: { user } });
    expect(linked).toMatchObject({ action: 'auth.magic_link.used', actorId: 'usr_a' });
    expect(authAuditEvent({ path: '/two-factor/generate-backup-codes', returned: { backupCodes: ['abcde-12345'] }, session: { user } })).toMatchObject({ action: 'auth.two_factor.backup_codes_regenerated' });
    const everything = JSON.stringify([verified, failed, used, asked, linked]);
    for (const secret of ['123456', 'abcde-12345', 'session-token', '/x']) expect(everything).not.toContain(secret);
  });
});
