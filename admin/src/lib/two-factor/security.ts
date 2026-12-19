/**
 * What is added around the authentication library's two-factor and magic-link plugins (spec 069):
 *
 *  - rate limits per IP address and per account on every sign-in step (429);
 *  - a backup code is compared as its hash (codes.ts), so only hashes are ever stored;
 *  - an authenticator code that was accepted cannot be used again;
 *  - the library locks an account's second factor after ten wrong codes only while signing in with a password;
 *    here the same lock covers a session that came from Google or a magic link;
 *  - a session is marked when it passes the second factor (the library asks only after a password sign-in;
 *    standing.ts sends every other session of a person with two-factor to the code page);
 *  - the library's own "turn off" (password only), "trust this device" and emailed codes are closed.
 *
 * `before` and `after` are called from the auth hooks (src/lib/auth.ts). They talk to the database through a
 * small store, so that the same code runs against the real library in tests with an in-memory database.
 */
import { createRateLimiter, clientIp, type RateLimiter } from '@/lib/demo-visitor-auth';
import { hashCode } from './codes';

export interface SecurityStore {
  /** The person's second factor, if they have started or finished setting one up */
  findTwoFactor(userId: string): Promise<{ lockedUntil: Date | null; failedVerificationCount: number | null; verified: boolean | null } | null>;
  /** Remember that this code was used; false when it already was (within the last minutes) */
  claimCode(userId: string, codeHash: string): Promise<boolean>;
  /** Count a wrong code; lock for `lockMs` once `max` is reached */
  recordFailure(userId: string, max: number, lockMs: number): Promise<void>;
  resetFailures(userId: string): Promise<void>;
  markSessionVerified(token: string): Promise<void>;
  /** From the database (not a cached copy): whether the session's person has two-factor on, and whether this session gave its code */
  sessionState(token: string): Promise<{ enabled: boolean; verified: boolean } | null>;
}

export const MAX_FAILED_CODES = 10;
export const LOCK_MS = 15 * 60_000;
const WINDOW_MS = 10 * 60_000;

type Limit = { ip: number; account?: number };
/** Per ten minutes. Keys are auth endpoint paths; a path ending in `/*` covers everything under it. */
export const AUTH_LIMITS: Record<string, Limit> = {
  '/sign-in/email': { ip: 20, account: 10 },
  '/sign-in/magic-link': { ip: 10, account: 5 },
  '/magic-link/verify': { ip: 20 },
  '/request-password-reset': { ip: 10, account: 5 },
  '/forget-password': { ip: 10, account: 5 },
  '/sign-up/email': { ip: 10, account: 5 },
  '/two-factor/verify-totp': { ip: 20, account: 10 },
  '/two-factor/verify-backup-code': { ip: 20, account: 10 },
  '/two-factor/enable': { ip: 20, account: 10 },
  '/two-factor/generate-backup-codes': { ip: 20, account: 10 },
  '/two-factor/disable': { ip: 20, account: 10 },
};

/** Endpoints of the library that are not offered here */
export const CLOSED_PATHS: ReadonlySet<string> = new Set([
  // Turning off needs the current factor: POST /api/two-factor/disable
  '/two-factor/disable',
  // Codes by email or SMS are not a factor here
  '/two-factor/send-otp',
  '/two-factor/verify-otp',
  // Reading the secret or the codes back is never needed
  '/two-factor/get-totp-uri',
  '/two-factor/view-backup-codes',
  '/totp/generate',
]);

const CODE_PATHS = new Set(['/two-factor/verify-totp', '/two-factor/verify-backup-code']);

/**
 * All that a session may ask of the auth endpoints while it owes its second factor: give the code, read itself,
 * sign out, or sign in afresh. Everything else waits: making new backup codes (which would be a way to give
 * oneself a second factor), listing or ending the person's other sessions, changing the account.
 */
export const UNVERIFIED_ALLOWED: ReadonlySet<string> = new Set([
  '/get-session',
  '/sign-out',
  '/two-factor/verify-totp',
  '/two-factor/verify-backup-code',
  '/sign-in/email',
  '/sign-in/social',
  '/sign-in/magic-link',
  '/magic-link/verify',
  '/callback/:id',
  '/ok',
  '/error',
]);

export type Refusal = { status: 'TOO_MANY_REQUESTS' | 'NOT_FOUND' | 'UNAUTHORIZED' | 'FORBIDDEN'; message: string; code: string };

export interface BeforeInput {
  path: string;
  body: unknown;
  headers: Headers | undefined;
  /**
   * False for a call made inside the server (bootstrap, provisioning scripts): it did not come over the network,
   * so it is not counted. Default true.
   */
  overNetwork?: boolean;
  /** Set to switch the limits off (a local test stack only; see authLimitsOff) */
  limitsOff?: boolean;
  /** The signed-in person, when the request has a session */
  sessionUserId?: string | undefined;
  /** That session's token */
  sessionToken?: string | undefined;
  /** The person a pending sign-in is for (the library's two-factor cookie), when there is no session yet */
  pendingUserId?: string | undefined;
  secret: string;
}

/**
 * The limits can be switched off for a local test stack that signs in over and over from one address:
 * `AUTH_RATE_LIMITS=off`, honoured only together with `ALLOW_INSECURE_DEFAULT_SECRETS=true`.
 */
export function authLimitsOff(env: Record<string, string | undefined> = process.env): boolean {
  return (env.AUTH_RATE_LIMITS ?? '').trim().toLowerCase() === 'off' && (env.ALLOW_INSECURE_DEFAULT_SECRETS ?? '').trim().toLowerCase() === 'true';
}

export interface BeforeResult {
  refusal?: Refusal;
  /** The body to go on with, when it was changed */
  body?: Record<string, unknown>;
}

const emailOf = (body: unknown) => {
  const email = (body as { email?: unknown } | null | undefined)?.email;
  return typeof email === 'string' && email.length <= 320 ? email.trim().toLowerCase() : undefined;
};

export function createAuthSecurity(store: SecurityStore, options: { now?: () => number } = {}) {
  const limiters = new Map<string, RateLimiter>();
  const limiter = (name: string, max: number): RateLimiter => {
    let found = limiters.get(name);
    if (!found) {
      found = createRateLimiter({ max, windowMs: WINDOW_MS, ...(options.now && { now: options.now }) });
      limiters.set(name, found);
    }
    return found;
  };
  const tooMany: Refusal = { status: 'TOO_MANY_REQUESTS', message: 'Too many attempts. Wait a few minutes and try again.', code: 'RATE_LIMITED' };

  async function before(input: BeforeInput): Promise<BeforeResult> {
    if (CLOSED_PATHS.has(input.path)) return { refusal: { status: 'NOT_FOUND', message: 'Not found', code: 'NOT_FOUND' } };

    // A session that owes its second factor does nothing else with the account first
    if (input.sessionToken && !UNVERIFIED_ALLOWED.has(input.path)) {
      const state = await store.sessionState(input.sessionToken);
      if (state?.enabled && !state.verified) {
        return { refusal: { status: 'FORBIDDEN', message: 'Enter the code from your authenticator app first.', code: 'TWO_FACTOR_REQUIRED' } };
      }
    }

    const limit = AUTH_LIMITS[input.path];
    const userId = input.sessionUserId ?? input.pendingUserId;
    if (limit && input.overNetwork !== false && !input.limitsOff) {
      if (!limiter(`ip:${input.path}`, limit.ip).hit(clientIp(input.headers))) return { refusal: tooMany };
      // The account: the person the step is for; where nobody is signed in yet, the address that was typed.
      // (Never an address from the body of a step that is about a signed-in person: the caller would choose
      // their own counter.)
      const account = input.path.startsWith('/two-factor/') ? userId : (emailOf(input.body) ?? userId);
      if (limit.account && account && !limiter(`account:${input.path}`, limit.account).hit(account)) return { refusal: tooMany };
    }

    if (!CODE_PATHS.has(input.path)) return {};
    const body = { ...((input.body ?? {}) as Record<string, unknown>) };
    // Not offered: a device that skips the second factor for a month. Set, not removed: the library lays the
    // changed body over the one that was sent, so a key that is only left out would still be there.
    body.trustDevice = false;
    const code = typeof body.code === 'string' ? body.code.trim() : '';
    if (!userId || !code) return { body };

    // A session that came without a password (Google, a magic link) gets the same lock as a password sign-in
    if (input.sessionUserId) {
      const factor = await store.findTwoFactor(userId);
      if (factor?.lockedUntil && factor.lockedUntil.getTime() > (options.now?.() ?? Date.now())) {
        return { refusal: { status: 'TOO_MANY_REQUESTS', message: 'Too many wrong codes. Try again in 15 minutes.', code: 'ACCOUNT_TEMPORARILY_LOCKED' } };
      }
      // A lock that has run out starts the count again
      if (factor?.lockedUntil) await store.resetFailures(userId);
    }
    if (input.path === '/two-factor/verify-totp') {
      // A code that was accepted once is not accepted again. Claimed before the library looks at it, so that
      // two requests with the same code cannot both get through.
      const fresh = await store.claimCode(userId, hashCode(code, input.secret));
      if (!fresh) return { refusal: { status: 'UNAUTHORIZED', message: 'Invalid code', code: 'INVALID_CODE' } };
      return { body: { ...body, code } };
    }
    // Backup codes are stored as hashes; the library compares what it is given with what is stored
    return { body: { ...body, code: hashCode(code, input.secret) } };
  }

  /** After a code was checked: mark the session, and keep the count of wrong codes for sessions the library does not count */
  async function after(input: AfterInput): Promise<void> {
    if (!CODE_PATHS.has(input.path)) return;
    if (!input.failed) {
      const token = input.newSessionToken ?? input.sessionToken;
      if (token) await store.markSessionVerified(token);
      if (input.sessionUserId) await store.resetFailures(input.sessionUserId);
      return;
    }
    // Only wrong codes count (401), not a refusal that was ours or a request that made no sense
    if (input.sessionUserId && input.status === 401 && !input.refusedHere) await store.recordFailure(input.sessionUserId, MAX_FAILED_CODES, LOCK_MS);
  }

  return { before, after };
}

export interface AfterInput {
  path: string;
  failed: boolean;
  status?: number | undefined;
  /** The refusal came from `before` (a replayed code), not from the library looking at the code */
  refusedHere?: boolean;
  /** The person who was signed in when the request came (not someone finishing a password sign-in) */
  sessionUserId?: string | undefined;
  sessionToken?: string | undefined;
  newSessionToken?: string | undefined;
}
