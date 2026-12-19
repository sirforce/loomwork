/**
 * Two-factor sign-in and magic links through the real authentication library (spec 069), on an in-memory
 * database: enrolment, wrong and replayed codes, the clock skew window, backup codes, the lockout, sessions that
 * came without a password, magic links, the closed endpoints and the rate limits.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { createTestAuth, TEST_SECRET } from '../../helpers/test-auth';
import { secretOf, totp } from '../../helpers/totp';
import { hashCode, isHashedCode } from '@/lib/two-factor/codes';

const PASSWORD = 'a-long-enough-password';
const EMAIL = 'ada@example.com';
type Fixture = ReturnType<typeof createTestAuth>;
type Browser = ReturnType<Fixture['browser']>;

let fx: Fixture;
let clock = 0;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  clock = Date.parse('2026-12-19T12:00:10Z');
  vi.setSystemTime(clock);
  fx = createTestAuth();
});
afterEach(() => vi.useRealTimers());

const later = (seconds: number) => {
  clock += seconds * 1000;
  vi.setSystemTime(clock);
};
const userRow = (email = EMAIL) => fx.db.user!.find((u) => u.email === email)!;
const factorRow = (email = EMAIL) => fx.db.twoFactor!.find((t) => t.userId === userRow(email).id)!;
const sessionRow = (b: Browser) => fx.db.session!.find((s) => s.token === b.sessionToken());

async function signUp(email = EMAIL): Promise<Browser> {
  const b = fx.browser();
  const res = await b.post('/sign-up/email', { email, password: PASSWORD, name: 'Ada' });
  expect(res.status, res.text).toBe(200);
  // The address is confirmed, as it is for every account that can get a sign-in link (auth-emails.ts)
  userRow(email).emailVerified = true;
  return b;
}
/** An account with two-factor on: its secret, its backup codes, and the browser that turned it on */
async function enrolled(email = EMAIL) {
  const b = await signUp(email);
  const started = await b.post('/two-factor/enable', { password: PASSWORD });
  expect(started.status, started.text).toBe(200);
  const secret = secretOf(started.json!.totpURI as string);
  const backupCodes = started.json!.backupCodes as string[];
  const verified = await b.post('/two-factor/verify-totp', { code: totp(secret, clock) });
  expect(verified.status, verified.text).toBe(200);
  // The next period: a code is never used twice
  later(30);
  return { b, secret, backupCodes };
}
/** A password sign-in that now owes its second factor */
async function passwordSignIn(email = EMAIL): Promise<Browser> {
  const b = fx.browser();
  const res = await b.post('/sign-in/email', { email, password: PASSWORD });
  expect(res.json, res.text).toMatchObject({ twoFactorRedirect: true });
  expect(b.sessionToken()).toBeNull();
  return b;
}

describe('turning two-factor on', () => {
  it('is not on until a code from the app was verified', async () => {
    const b = await signUp();
    const started = await b.post('/two-factor/enable', { password: PASSWORD });
    expect(started.json).toMatchObject({ method: 'totp' });
    expect(String(started.json!.totpURI)).toMatch(/^otpauth:\/\/totp\/Loomwork:/);
    expect(started.json!.backupCodes).toHaveLength(10);
    expect(userRow().twoFactorEnabled ?? false).toBe(false);
    expect(factorRow().verified).toBe(false);

    const wrong = await b.post('/two-factor/verify-totp', { code: '000000' });
    expect(wrong.status).toBe(401);
    expect(userRow().twoFactorEnabled ?? false).toBe(false);

    const right = await b.post('/two-factor/verify-totp', { code: totp(secretOf(started.json!.totpURI as string), clock) });
    expect(right.status).toBe(200);
    expect(userRow().twoFactorEnabled).toBe(true);
    expect(factorRow().verified).toBe(true);
    // The session that turned it on has given its second factor
    expect(sessionRow(b)?.twoFactorVerifiedAt).toBeInstanceOf(Date);
    expect(fx.outcomes.filter((o) => o.enabled)).toEqual([{ enabled: true, userId: userRow().id }]);
  });

  it('needs the password of an account that has one', async () => {
    const b = await signUp();
    expect((await b.post('/two-factor/enable', {})).status).toBe(400);
    expect((await b.post('/two-factor/enable', { password: 'not-the-password-at-all' })).status).toBe(400);
    expect(fx.db.twoFactor).toHaveLength(0);
  });

  it('stores backup codes as hashes only, and the secret encrypted', async () => {
    const { backupCodes, secret } = await enrolled();
    const stored = JSON.parse(factorRow().backupCodes as string) as string[];
    expect(stored).toHaveLength(10);
    expect(stored.every(isHashedCode)).toBe(true);
    expect(stored).toEqual(backupCodes.map((c) => hashCode(c, TEST_SECRET)));
    const everything = JSON.stringify(fx.db);
    for (const code of backupCodes) expect(everything).not.toContain(code);
    expect(everything).not.toContain(secret);
  });
});

describe('signing in with a password, then the code', () => {
  it('gives no session until the code is right, and marks the session that it passed', async () => {
    const { secret } = await enrolled();
    const b = await passwordSignIn();
    expect((await b.get('/get-session')).json).toBeNull();
    expect((await b.post('/two-factor/verify-totp', { code: '123456' })).status).toBe(401);
    expect(b.sessionToken()).toBeNull();
    const ok = await b.post('/two-factor/verify-totp', { code: totp(secret, clock) });
    expect(ok.status, ok.text).toBe(200);
    expect(b.sessionToken()).toBeTruthy();
    expect(sessionRow(b)?.twoFactorVerifiedAt).toBeInstanceOf(Date);
  });

  it('does not accept a code twice', async () => {
    const { secret } = await enrolled();
    const code = totp(secret, clock);
    const first = await passwordSignIn();
    expect((await first.post('/two-factor/verify-totp', { code })).status).toBe(200);
    // Someone who saw the code typed uses it within its window
    const second = await passwordSignIn();
    const replay = await second.post('/two-factor/verify-totp', { code });
    expect(replay.status).toBe(401);
    expect(second.sessionToken()).toBeNull();
    // The next code works
    later(30);
    expect((await second.post('/two-factor/verify-totp', { code: totp(secret, clock) })).status).toBe(200);
  });

  it('accepts one period either side of the clock, and nothing further', async () => {
    const { secret } = await enrolled();
    // Well clear of the code that turned it on (a used code is refused, whatever the clock says)
    later(120);
    for (const [offset, status] of [[-30, 200], [30, 200], [-60, 401], [60, 401], [-90, 401]] as const) {
      const b = await passwordSignIn();
      const res = await b.post('/two-factor/verify-totp', { code: totp(secret, clock + offset * 1000) });
      expect(res.status, `offset ${offset}`).toBe(status);
      later(120);
    }
  });

  it('a backup code works once', async () => {
    const { backupCodes } = await enrolled();
    const first = await passwordSignIn();
    const ok = await first.post('/two-factor/verify-backup-code', { code: backupCodes[3] });
    expect(ok.status, ok.text).toBe(200);
    expect(sessionRow(first)?.twoFactorVerifiedAt).toBeInstanceOf(Date);
    const left = JSON.parse(factorRow().backupCodes as string) as string[];
    expect(left).toHaveLength(9);
    expect(left.every(isHashedCode)).toBe(true);

    const second = await passwordSignIn();
    expect((await second.post('/two-factor/verify-backup-code', { code: backupCodes[3] })).status).toBe(401);
    expect(second.sessionToken()).toBeNull();
    // A hash from the database is not a code
    expect((await second.post('/two-factor/verify-backup-code', { code: left[0] })).status).toBe(401);
    expect((await second.post('/two-factor/verify-backup-code', { code: backupCodes[4] })).status).toBe(200);
  });

  it('locks the second factor after ten wrong codes in a row, for fifteen minutes', async () => {
    const { secret } = await enrolled();
    let wrong = 0;
    // The library ends a sign-in after five wrong codes; the count goes on across sign-ins
    for (let round = 0; round < 2; round++) {
      const b = await passwordSignIn();
      for (let i = 0; i < 5; i++) {
        const res = await b.post('/two-factor/verify-totp', { code: String(100000 + wrong++) });
        expect(res.status).toBe(401);
      }
      later(601);
    }
    const locked = await passwordSignIn();
    expect((await locked.post('/two-factor/verify-totp', { code: totp(secret, clock) })).status).toBe(429);
    later(15 * 60 + 1);
    const after = await passwordSignIn();
    expect((await after.post('/two-factor/verify-totp', { code: totp(secret, clock) })).status).toBe(200);
  });

  it('never trusts a device: the request for it is dropped', async () => {
    const { secret } = await enrolled();
    const b = await passwordSignIn();
    expect((await b.post('/two-factor/verify-totp', { code: totp(secret, clock), trustDevice: true })).status).toBe(200);
    expect([...b.jar.keys()].some((name) => name.includes('trust_device'))).toBe(false);
    // The same browser signs in again: asked again
    later(30);
    expect((await b.post('/sign-in/email', { email: EMAIL, password: PASSWORD })).json).toMatchObject({ twoFactorRedirect: true });
  });
});

describe('a session that came without a password (Google, a magic link)', () => {
  /** Signed in by a magic link: a session, but no second factor yet */
  async function byLink(email = EMAIL): Promise<Browser> {
    const b = fx.browser();
    fx.links.length = 0;
    expect((await b.post('/sign-in/magic-link', { email, callbackURL: '/dashboard' })).status).toBe(200);
    const url = new URL(fx.links[0]!.url);
    const res = await b.get(`${url.pathname.replace('/api/auth', '')}${url.search}`);
    expect(res.status).toBe(302);
    expect(b.sessionToken()).toBeTruthy();
    return b;
  }

  it('has not passed the second factor until it gives a code', async () => {
    const { secret } = await enrolled();
    const b = await byLink();
    expect(sessionRow(b)?.twoFactorVerifiedAt ?? null).toBeNull();
    expect((await b.post('/two-factor/verify-totp', { code: '654321' })).status).toBe(401);
    expect(sessionRow(b)?.twoFactorVerifiedAt ?? null).toBeNull();
    expect((await b.post('/two-factor/verify-totp', { code: totp(secret, clock) })).status).toBe(200);
    expect(sessionRow(b)?.twoFactorVerifiedAt).toBeInstanceOf(Date);
  });

  it('is locked after ten wrong codes too (the library counts only password sign-ins)', async () => {
    const { secret, backupCodes } = await enrolled();
    const b = await byLink();
    // Spread over time, so that it is the count of wrong codes that stops it and not the rate limit
    later(601);
    for (let i = 0; i < 10; i++) {
      expect((await b.post('/two-factor/verify-totp', { code: String(200000 + i) })).status, `code ${i}`).toBe(401);
      later(121);
    }
    expect((await b.post('/two-factor/verify-totp', { code: totp(secret, clock) })).json).toMatchObject({ code: 'ACCOUNT_TEMPORARILY_LOCKED' });
    expect((await b.post('/two-factor/verify-backup-code', { code: backupCodes[0] })).status).toBe(429);
    expect(sessionRow(b)?.twoFactorVerifiedAt ?? null).toBeNull();
    later(15 * 60 + 1);
    expect((await b.post('/two-factor/verify-totp', { code: totp(secret, clock) })).status).toBe(200);
  });

  it('can do nothing else with the account until it has: no new backup codes, no look at the other sessions', async () => {
    const { b: owner, secret } = await enrolled();
    const thief = await byLink();
    const stored = factorRow().backupCodes;
    // Making new backup codes would be a way to give oneself a second factor
    for (const body of [{}, { password: PASSWORD }]) {
      const made = await thief.post('/two-factor/generate-backup-codes', body);
      expect(made.status).toBe(403);
      expect(made.json).toMatchObject({ code: 'TWO_FACTOR_REQUIRED' });
    }
    expect(factorRow().backupCodes).toBe(stored);
    // ...and the rest of the account waits too: the tokens of the owner's sessions, ending them, the profile
    const sessions = await thief.get('/list-sessions');
    expect(sessions.status).toBe(403);
    expect(sessions.text).not.toContain(owner.sessionToken()!);
    for (const [path, body] of [['/revoke-other-sessions', {}], ['/revoke-sessions', {}], ['/update-user', { name: 'Mallory' }], ['/change-password', { currentPassword: PASSWORD, newPassword: 'another-long-password' }], ['/two-factor/enable', { password: PASSWORD }]] as const) {
      expect((await thief.post(path, body)).status, path).toBe(403);
    }
    expect(sessionRow(owner)).toBeTruthy();
    expect(userRow().name).toBe('Ada');
    // What it may do: read itself, give the code, sign out
    expect((await thief.get('/get-session')).status).toBe(200);
    expect((await thief.post('/two-factor/verify-totp', { code: totp(secret, clock) })).status).toBe(200);
    expect((await thief.get('/list-sessions')).status).toBe(200);
    const leaving = await byLink();
    expect((await leaving.post('/sign-out', {})).status).toBe(200);
    // Someone without two-factor is not held up by any of this
    const plain = await signUp('grace@example.com');
    expect((await plain.get('/list-sessions')).status).toBe(200);
    expect((await plain.post('/update-user', { name: 'Grace' })).status).toBe(200);
  });

  it('a backup code passes it, once', async () => {
    const { backupCodes } = await enrolled();
    const b = await byLink();
    expect((await b.post('/two-factor/verify-backup-code', { code: backupCodes[0] })).status).toBe(200);
    expect(sessionRow(b)?.twoFactorVerifiedAt).toBeInstanceOf(Date);
    const other = await byLink();
    expect((await other.post('/two-factor/verify-backup-code', { code: backupCodes[0] })).status).toBe(401);
  });
});

describe('magic links', () => {
  it('sign in once, for fifteen minutes, and never make an account', async () => {
    await signUp();
    const b = fx.browser();
    fx.links.length = 0;
    const asked = await b.post('/sign-in/magic-link', { email: EMAIL, callbackURL: '/dashboard' });
    expect(asked).toMatchObject({ status: 200, json: { status: true } });
    const link = new URL(fx.links[0]!.url);
    const path = `${link.pathname.replace('/api/auth', '')}${link.search}`;
    // Stored hashed: the token in the link is nowhere in the database
    expect(JSON.stringify(fx.db.verification)).not.toContain(link.searchParams.get('token')!);

    const used = await b.get(path);
    expect(used.status).toBe(302);
    expect(used.location).toBe('http://localhost:3801/dashboard');
    expect(b.sessionToken()).toBeTruthy();
    // A second use, by anyone
    const again = await fx.browser().get(path);
    expect(again.location).toContain('error=INVALID_TOKEN');

    // Too late
    fx.links.length = 0;
    const late = fx.browser();
    await late.post('/sign-in/magic-link', { email: EMAIL, callbackURL: '/dashboard' });
    const lateLink = new URL(fx.links[0]!.url);
    later(15 * 60 + 1);
    const expired = await late.get(`${lateLink.pathname.replace('/api/auth', '')}${lateLink.search}`);
    expect(expired.location).toContain('error=');
    expect(late.sessionToken()).toBeNull();
  });

  it('answer the same for an address with no account, and the link of one makes nobody', async () => {
    await signUp();
    const known = await fx.browser().post('/sign-in/magic-link', { email: EMAIL, callbackURL: '/dashboard' });
    fx.links.length = 0;
    const b = fx.browser();
    const unknown = await b.post('/sign-in/magic-link', { email: 'nobody@example.com', callbackURL: '/dashboard' });
    expect({ status: unknown.status, json: unknown.json }).toEqual({ status: known.status, json: known.json });
    // Whoever sends the email decides to send none (src/lib/auth.ts); even a link that got out signs nobody up
    const link = new URL(fx.links[0]!.url);
    const res = await b.get(`${link.pathname.replace('/api/auth', '')}${link.search}`);
    expect(res.location).toContain('error=new_user_signup_disabled');
    expect(b.sessionToken()).toBeNull();
    expect(fx.db.user!.map((u) => u.email)).toEqual([EMAIL]);
  });
});

describe('what is closed, and what is limited', () => {
  it('the library\'s own turn-off, emailed codes and read-back endpoints are not there', async () => {
    const { b } = await enrolled();
    for (const path of ['/two-factor/disable', '/two-factor/send-otp', '/two-factor/verify-otp', '/two-factor/get-totp-uri']) {
      const res = await b.post(path, { password: PASSWORD, code: '123456' });
      expect(res.status, path).toBe(404);
    }
    expect(userRow().twoFactorEnabled).toBe(true);
  });

  it('new backup codes replace the old ones, hashed', async () => {
    const { b, backupCodes } = await enrolled();
    const made = await b.post('/two-factor/generate-backup-codes', { password: PASSWORD });
    expect(made.status, made.text).toBe(200);
    const fresh = made.json!.backupCodes as string[];
    expect(fresh).toHaveLength(10);
    expect(JSON.parse(factorRow().backupCodes as string)).toEqual(fresh.map((c) => hashCode(c, TEST_SECRET)));
    const signIn = await passwordSignIn();
    expect((await signIn.post('/two-factor/verify-backup-code', { code: backupCodes[0] })).status).toBe(401);
    expect((await signIn.post('/two-factor/verify-backup-code', { code: fresh[0] })).status).toBe(200);
  });

  it('password sign-in: ten tries for one account, twenty from one address, then 429', async () => {
    await signUp();
    const statuses: number[] = [];
    for (let i = 0; i < 11; i++) statuses.push((await fx.browser(`198.51.100.${i}`).post('/sign-in/email', { email: EMAIL.toUpperCase(), password: 'wrong-password-here' })).status);
    expect(statuses.slice(0, 10).every((s) => s === 401)).toBe(true);
    expect(statuses[10]).toBe(429);
    // Even with the right password, until the window has passed
    expect((await fx.browser('198.51.100.99').post('/sign-in/email', { email: EMAIL, password: PASSWORD })).status).toBe(429);
    later(601);
    expect((await fx.browser('198.51.100.99').post('/sign-in/email', { email: EMAIL, password: PASSWORD })).status).toBe(200);

    const fromOne: number[] = [];
    for (let i = 0; i < 21; i++) fromOne.push((await fx.browser('192.0.2.50').post('/sign-in/email', { email: `person${i}@example.com`, password: 'wrong-password-here' })).status);
    expect(fromOne.slice(0, 20).every((s) => s === 401)).toBe(true);
    expect(fromOne[20]).toBe(429);
  });

  it('magic-link requests and second-factor codes are limited per account', async () => {
    const { secret } = await enrolled();
    const asked: number[] = [];
    for (let i = 0; i < 6; i++) asked.push((await fx.browser(`198.51.100.${i}`).post('/sign-in/magic-link', { email: EMAIL, callbackURL: '/dashboard' })).status);
    expect(asked).toEqual([200, 200, 200, 200, 200, 429]);

    later(601);
    void secret;
    const codes: number[] = [];
    let b = await passwordSignIn();
    // A fresh sign-in every four codes, so that the library's own five-per-sign-in does not end it first
    for (let i = 0; i < 11; i++) {
      if (i > 0 && i % 4 === 0) b = await passwordSignIn();
      codes.push((await b.post('/two-factor/verify-totp', { code: String(300000 + i) })).status);
    }
    expect(codes.slice(0, 10).every((s) => s === 401)).toBe(true);
    expect(codes[10]).toBe(429);
    // An address in the body of a step that is about one person is not that step's counter
    expect((await b.post('/two-factor/verify-totp', { code: '300099', email: 'someone-else@example.com' })).status).toBe(429);
  });
});
