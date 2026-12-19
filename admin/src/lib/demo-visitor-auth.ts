/**
 * Sign-in and account rules for the read-only showcase visitor (spec 058 §2):
 * its sign-ins are rate-limited per IP, and while signed in it may only call
 * the auth endpoints on an allowlist (sign in, sign out, read its session), so
 * it can't list or revoke the shared account's sessions, change its password,
 * profile or email, or reset its password. Wired into BetterAuth's before hook.
 */
export interface RateLimiter {
  /** Count a hit; false once the key is over its budget for the window. */
  hit(key: string): boolean;
}

export function createRateLimiter(opts: { max: number; windowMs: number; now?: () => number }): RateLimiter {
  const now = opts.now ?? Date.now;
  const windows = new Map<string, { start: number; count: number }>();
  return {
    hit(key) {
      const t = now();
      const w = windows.get(key);
      if (!w || t - w.start > opts.windowMs) {
        windows.set(key, { start: t, count: 1 });
        if (windows.size > 10_000) {
          for (const [k, v] of windows) if (t - v.start > opts.windowMs) windows.delete(k);
        }
        return true;
      }
      w.count++;
      return w.count <= opts.max;
    },
  };
}

export function clientIp(headers: Headers | undefined): string {
  const forwarded = headers?.get('x-forwarded-for')?.split(',')[0]?.trim();
  return forwarded || headers?.get('x-real-ip')?.trim() || 'unknown';
}

/**
 * The only auth endpoints a signed-in visitor may call: signing in (again, or as someone else), signing out and
 * reading its own session. The account is shared by everyone who tries the demo, so everything else is refused:
 * listing sessions would hand out other visitors' session tokens, IP addresses and user agents, revoking sessions
 * would sign everyone out, and the account endpoints would change the shared password or profile. An endpoint
 * BetterAuth adds later is refused until it is listed here.
 */
export const VISITOR_ALLOWED: ReadonlySet<string> = new Set([
  '/sign-in/email',
  '/sign-in/social',
  '/callback/:id',
  '/sign-out',
  '/get-session',
  '/ok',
  '/error',
]);
/** Whether the visitor's session has to be looked up for this endpoint (everything not on the allowlist). */
export function visitorMayCall(path: string): boolean {
  return VISITOR_ALLOWED.has(path);
}
/** Endpoints addressed by email that the visitor's address may not use. */
export const VISITOR_EMAIL_BLOCKED = new Set(['/request-password-reset', '/forget-password', '/send-verification-email', '/sign-in/magic-link']);

type UserFlag = { id: string; isDemoVisitor: boolean } | null;

export interface VisitorAuthDeps {
  findUserByEmail(email: string): Promise<UserFlag>;
  findUserById(id: string): Promise<UserFlag>;
  limiter: RateLimiter;
}

export interface VisitorAuthInput {
  path: string;
  body?: unknown;
  headers?: Headers | undefined;
  /** The signed-in user, for session endpoints */
  userId?: string | undefined;
}

export type VisitorAuthRefusal = { status: 'FORBIDDEN' | 'TOO_MANY_REQUESTS'; message: string };

const emailOf = (body: unknown) => {
  const email = (body as { email?: unknown } | undefined)?.email;
  return typeof email === 'string' && email.length <= 320 ? email.trim().toLowerCase() : undefined;
};

export async function visitorAuthGuard(input: VisitorAuthInput, deps: VisitorAuthDeps): Promise<VisitorAuthRefusal | null> {
  if (input.path === '/sign-in/email' || VISITOR_EMAIL_BLOCKED.has(input.path)) {
    const email = emailOf(input.body);
    if (!email) return null;
    const user = await deps.findUserByEmail(email);
    if (!user?.isDemoVisitor) return null;
    if (VISITOR_EMAIL_BLOCKED.has(input.path)) {
      return { status: 'FORBIDDEN', message: input.path === '/sign-in/magic-link' ? 'The demo account signs in with its password.' : 'The demo account can not reset its password.' };
    }
    if (!deps.limiter.hit(`visitor-sign-in:${clientIp(input.headers)}`)) {
      return { status: 'TOO_MANY_REQUESTS', message: 'Too many demo sign-ins from this address. Try again in a few minutes.' };
    }
    return null;
  }
  if (!visitorMayCall(input.path) && input.userId) {
    const user = await deps.findUserById(input.userId);
    if (user?.isDemoVisitor) return { status: 'FORBIDDEN', message: 'The demo account is read-only: its sessions, password and profile can not be listed or changed.' };
  }
  return null;
}
