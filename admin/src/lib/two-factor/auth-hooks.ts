/**
 * Glue between the auth library's hooks and security.ts (spec 069): reads who a request is for out of the
 * library's context, and turns a refusal into the library's error.
 */
import { APIError, getSessionFromCtx } from 'better-auth/api';
import { authLimitsOff, type createAuthSecurity } from './security';

type Security = ReturnType<typeof createAuthSecurity>;
// The library's hook context: only what is used here
interface HookContext {
  path?: string;
  body?: unknown;
  headers?: Headers | undefined;
  request?: Request | undefined;
  getSignedCookie(name: string, secret: string): Promise<string | null | false | undefined>;
  context: {
    secret: string;
    returned?: unknown;
    newSession?: { session?: { token?: string }; user?: { id?: string; twoFactorEnabled?: boolean | null } } | null;
    createAuthCookie(name: string): { name: string };
    internalAdapter: { findVerificationValue(identifier: string): Promise<{ value: string; expiresAt: Date } | null | undefined> };
  };
}

/** The library's cookie for a password sign-in that still owes its second factor */
const PENDING_COOKIE = 'two_factor';

interface Seen {
  sessionUserId?: string;
  sessionToken?: string;
  wasEnabled?: boolean;
  refusedHere?: boolean;
}
/**
 * What `before` learned about a request, for `after`. Kept by the request itself: the context object is not the
 * same in both hooks once `before` has changed the body.
 */
const seen = new WeakMap<object, Seen>();
const keyOf = (ctx: HookContext): object => ctx.request ?? ctx.headers ?? ctx.context;

async function pendingUser(ctx: HookContext): Promise<string | undefined> {
  try {
    const cookie = ctx.context.createAuthCookie(PENDING_COOKIE);
    const signed = await ctx.getSignedCookie(cookie.name, ctx.context.secret);
    if (!signed) return undefined;
    const pending = await ctx.context.internalAdapter.findVerificationValue(signed);
    return pending && new Date(pending.expiresAt).getTime() > Date.now() ? pending.value : undefined;
  } catch {
    return undefined;
  }
}

function statusOf(returned: unknown): number | undefined {
  const code = (returned as { statusCode?: unknown } | null | undefined)?.statusCode;
  return typeof code === 'number' ? code : undefined;
}

/** For the auth `before` hook. Returns the changed context when the body was changed. */
export async function securityBefore(raw: unknown, security: Security) {
  const ctx = raw as HookContext;
  const path = ctx.path ?? '';
  const twoFactor = path.startsWith('/two-factor/');
  // Who is signed in, if anyone (nothing is looked up for a request without cookies)
  const session = ctx.headers?.get('cookie') ? await getSessionFromCtx(raw as Parameters<typeof getSessionFromCtx>[0]).catch(() => null) : null;
  const user = session?.user as { id: string; twoFactorEnabled?: boolean | null } | undefined;
  const state: Seen = { ...(user && { sessionUserId: user.id, wasEnabled: user.twoFactorEnabled === true }), ...(session?.session.token && { sessionToken: session.session.token }) };
  seen.set(keyOf(ctx), state);
  const result = await security.before({
    path,
    body: ctx.body,
    headers: ctx.headers,
    overNetwork: ctx.request !== undefined,
    limitsOff: authLimitsOff(),
    sessionUserId: user?.id,
    sessionToken: session?.session.token,
    pendingUserId: twoFactor && !user ? await pendingUser(ctx) : undefined,
    secret: ctx.context.secret,
  });
  if (result.refusal) {
    state.refusedHere = true;
    throw new APIError(result.refusal.status, { message: result.refusal.message, code: result.refusal.code });
  }
  // The library lays this over its context: only what changes is given
  return result.body ? { context: { body: result.body } } : undefined;
}

export interface SecurityOutcome {
  /** Two-factor was turned on by this request (the first verified code) */
  enabled: boolean;
  userId?: string;
}

/** For the auth `after` hook */
export async function securityAfter(raw: unknown, security: Security): Promise<SecurityOutcome> {
  const ctx = raw as HookContext;
  const path = ctx.path ?? '';
  const state = seen.get(keyOf(ctx)) ?? {};
  const status = statusOf(ctx.context.returned);
  const failed = status !== undefined && status >= 400;
  const fresh = ctx.context.newSession;
  await security.after({
    path,
    failed,
    status,
    refusedHere: state.refusedHere === true,
    sessionUserId: state.sessionUserId,
    sessionToken: state.sessionToken,
    newSessionToken: fresh?.session?.token,
  });
  const enabled = !failed && path === '/two-factor/verify-totp' && state.wasEnabled === false && fresh?.user?.twoFactorEnabled === true;
  return { enabled, ...((fresh?.user?.id ?? state.sessionUserId) && { userId: fresh?.user?.id ?? state.sessionUserId }) };
}
