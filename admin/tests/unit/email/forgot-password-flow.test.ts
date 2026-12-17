// @vitest-environment node
/**
 * Integration: BetterAuth's real forgot-password and sign-up endpoints with the
 * Admin's email callbacks. Resend's HTTP endpoint is mocked; no real key, no network.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { betterAuth } from 'better-auth';
import { memoryAdapter } from 'better-auth/adapters/memory';

const audit = vi.fn();
vi.mock('../../../src/lib/audit/audit-service', () => ({ audit: (...a: unknown[]) => audit(...a) }));

import { authEmailOptions } from '../../../src/lib/email/auth-emails';

const BASE = 'https://cms.example.com';
const sent: Array<{ url: string; body: Record<string, unknown> }> = [];
let resendStatus = 200;

function makeAuth() {
  const db = { user: [], session: [], account: [], verification: [] } as Record<string, unknown[]>;
  return betterAuth({
    baseURL: BASE,
    secret: 'test-secret-test-secret-test-secret-0000',
    database: memoryAdapter(db),
    emailAndPassword: { enabled: true, minPasswordLength: 12, requireEmailVerification: false, ...authEmailOptions.emailAndPassword },
    emailVerification: authEmailOptions.emailVerification,
  });
}

const post = (path: string, body: unknown) =>
  new Request(`${BASE}/api/auth${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: BASE },
    body: JSON.stringify(body),
  });

beforeEach(() => {
  sent.length = 0;
  resendStatus = 200;
  audit.mockReset();
  vi.stubEnv('RESEND_API_KEY', 're_test_not_a_real_key');
  vi.stubEnv('EMAIL_FROM', 'Loomwork <no-reply@example.com>');
  vi.stubEnv('EMAIL_PROVIDER', '');
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit) => {
    if (!String(url).startsWith('https://api.resend.com/')) throw new Error(`unexpected fetch ${url}`);
    sent.push({ url: String(url), body: JSON.parse(String(init.body)) });
    return resendStatus === 200
      ? new Response(JSON.stringify({ id: 'em_1' }), { status: 200 })
      : new Response('{"message":"boom"}', { status: resendStatus });
  }));
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe('forgot password through Resend', () => {
  it('sends the reset link that BetterAuth generated to the account email', async () => {
    const auth = makeAuth();
    await auth.api.signUpEmail({ body: { email: 'ada@example.com', password: 'correct-horse-battery', name: 'Ada' } });
    expect(sent).toHaveLength(0); // server-side sign-ups (bootstrap, showcase) send nothing

    const res = await auth.handler(post('/request-password-reset', { email: 'ada@example.com', redirectTo: '/reset-password' }));
    expect(res.status).toBe(200);
    await vi.waitFor(() => expect(sent).toHaveLength(1));

    const { url, body } = sent[0];
    expect(url).toBe('https://api.resend.com/emails');
    expect(body.to).toEqual(['ada@example.com']);
    expect(body.from).toBe('Loomwork <no-reply@example.com>');
    expect(body.subject).toBe('Reset your Loomwork password');
    const link = String(body.text).match(/https:\/\/cms\.example\.com\/api\/auth\/reset-password\/[A-Za-z0-9]+\?callbackURL=%2Freset-password/)?.[0];
    expect(link).toBeTruthy();
    expect(String(body.html)).toContain(link!.replace(/&/g, '&amp;'));

    // The link works: following it redirects to the Admin's reset page with the token
    const follow = await auth.handler(new Request(link!, { method: 'GET' }));
    expect(follow.status).toBe(302);
    expect(follow.headers.get('location')).toMatch(/^https:\/\/cms\.example\.com\/reset-password\?token=[A-Za-z0-9]+$/);
  });

  it('answers the same for an unknown email and sends nothing', async () => {
    const auth = makeAuth();
    await auth.api.signUpEmail({ body: { email: 'ada@example.com', password: 'correct-horse-battery', name: 'Ada' } });
    const known = await auth.handler(post('/request-password-reset', { email: 'ada@example.com', redirectTo: '/reset-password' }));
    const unknown = await auth.handler(post('/request-password-reset', { email: 'nobody@example.com', redirectTo: '/reset-password' }));
    expect(unknown.status).toBe(known.status);
    expect(await unknown.json()).toEqual(await known.json());
    await vi.waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0].body.to).toEqual(['ada@example.com']);
  });

  it('a Resend failure does not change the answer, and is audited', async () => {
    const auth = makeAuth();
    await auth.api.signUpEmail({ body: { email: 'ada@example.com', password: 'correct-horse-battery', name: 'Ada' } });
    resendStatus = 500;
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    const res = await auth.handler(post('/request-password-reset', { email: 'ada@example.com', redirectTo: '/reset-password' }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ status: true, message: 'If this email exists in our system, check your email for the reset link' });
    await vi.waitFor(() => expect(audit).toHaveBeenCalledWith(expect.objectContaining({ action: 'email.send_failed' }), expect.anything()));
    expect(JSON.stringify(errors.mock.calls)).not.toMatch(/reset-password\//);
    errors.mockRestore();
  });
});

describe('email verification through Resend', () => {
  it('a sign-up through the HTTP endpoint gets a verification email', async () => {
    const auth = makeAuth();
    const res = await auth.handler(post('/sign-up/email', { email: 'grace@example.com', password: 'correct-horse-battery', name: 'Grace' }));
    expect(res.status).toBe(200);
    await vi.waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0].body.to).toEqual(['grace@example.com']);
    expect(sent[0].body.subject).toBe('Verify your email for Loomwork');
    expect(String(sent[0].body.text)).toMatch(/https:\/\/cms\.example\.com\/api\/auth\/verify-email\?token=[^\s]+/);
  });

  it('can be requested again from /send-verification-email', async () => {
    const auth = makeAuth();
    await auth.api.signUpEmail({ body: { email: 'grace@example.com', password: 'correct-horse-battery', name: 'Grace' } });
    const res = await auth.handler(post('/send-verification-email', { email: 'grace@example.com', callbackURL: '/profile' }));
    expect(res.status).toBe(200);
    await vi.waitFor(() => expect(sent).toHaveLength(1));
    expect(String(sent[0].body.text)).toContain('callbackURL=%2Fprofile');
  });
});
