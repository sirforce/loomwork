/**
 * The real authentication library with spec 069's plugins and hooks, on an in-memory database: what the Admin UI
 * runs (src/lib/auth.ts) without Prisma, so that sign-in flows can be tested end to end in a unit test.
 */
import { betterAuth } from 'better-auth';
import { memoryAdapter } from 'better-auth/adapters/memory';
import { createAuthMiddleware } from 'better-auth/api';
import { createAuthSecurity, type SecurityStore } from '@/lib/two-factor/security';
import { securityAfter, securityBefore, type SecurityOutcome } from '@/lib/two-factor/auth-hooks';
import { securityPlugins, type CaptchaConfig } from '@/lib/two-factor/plugins';

export const TEST_SECRET = 'test-auth-secret-0123456789abcdefghij';
const ORIGIN = 'http://localhost:3801';

type Row = Record<string, unknown>;

export function createTestAuth(options: { captcha?: CaptchaConfig | null; now?: () => number } = {}) {
  const db: Record<string, Row[]> = { user: [], session: [], account: [], verification: [], twoFactor: [], rateLimit: [] };
  const usedCodes = new Set<string>();
  const links: Array<{ email: string; url: string }> = [];
  const outcomes: SecurityOutcome[] = [];
  const factorOf = (userId: string) => db.twoFactor!.find((t) => t.userId === userId);
  const store: SecurityStore = {
    findTwoFactor: async (userId) => {
      const f = factorOf(userId);
      return f ? { lockedUntil: (f.lockedUntil as Date | null) ?? null, failedVerificationCount: (f.failedVerificationCount as number | null) ?? 0, verified: (f.verified as boolean | null) ?? null } : null;
    },
    claimCode: async (userId, hash) => {
      const key = `${userId}:${hash}`;
      if (usedCodes.has(key)) return false;
      usedCodes.add(key);
      return true;
    },
    recordFailure: async (userId, max, lockMs) => {
      const f = factorOf(userId);
      if (!f) return;
      f.failedVerificationCount = ((f.failedVerificationCount as number | null) ?? 0) + 1;
      if ((f.failedVerificationCount as number) >= max) f.lockedUntil = new Date((options.now?.() ?? Date.now()) + lockMs);
    },
    resetFailures: async (userId) => {
      const f = factorOf(userId);
      if (f) Object.assign(f, { failedVerificationCount: 0, lockedUntil: null });
    },
    sessionState: async (token) => {
      const s = db.session!.find((x) => x.token === token);
      const u = s ? db.user!.find((x) => x.id === s.userId) : undefined;
      return s && u ? { enabled: u.twoFactorEnabled === true, verified: s.twoFactorVerifiedAt instanceof Date } : null;
    },
    markSessionVerified: async (token) => {
      const s = db.session!.find((x) => x.token === token);
      if (s) s.twoFactorVerifiedAt = new Date();
    },
  };
  const security = createAuthSecurity(store, { ...(options.now && { now: options.now }) });
  const auth = betterAuth({
    baseURL: ORIGIN,
    secret: TEST_SECRET,
    database: memoryAdapter(db),
    emailAndPassword: { enabled: true, minPasswordLength: 12 },
    rateLimit: { enabled: false },
    plugins: securityPlugins({
      secret: () => TEST_SECRET,
      captcha: options.captcha ?? null,
      sendMagicLink: async (link) => void links.push(link),
    }),
    hooks: {
      before: createAuthMiddleware(async (ctx) => securityBefore(ctx, security)),
      after: createAuthMiddleware(async (ctx) => void outcomes.push(await securityAfter(ctx, security))),
    },
    trustedOrigins: [ORIGIN],
  });

  /** A browser: keeps cookies between calls */
  function browser(ip = '203.0.113.7') {
    const jar = new Map<string, string>();
    async function call(method: 'GET' | 'POST', path: string, body?: unknown, headers: Record<string, string> = {}) {
      const res = await auth.handler(
        new Request(`${ORIGIN}/api/auth${path}`, {
          method,
          redirect: 'manual',
          headers: {
            origin: ORIGIN,
            'x-forwarded-for': ip,
            ...(body !== undefined && { 'content-type': 'application/json' }),
            ...(jar.size && { cookie: [...jar].map(([k, v]) => `${k}=${v}`).join('; ') }),
            ...headers,
          },
          ...(body !== undefined && { body: JSON.stringify(body) }),
        })
      );
      for (const line of res.headers.getSetCookie()) {
        const [pair, ...attrs] = line.split(';');
        const eq = pair!.indexOf('=');
        const name = pair!.slice(0, eq).trim();
        const value = pair!.slice(eq + 1);
        const gone = !value || attrs.some((a) => /^\s*max-age=0\s*$/i.test(a));
        if (gone) jar.delete(name);
        else jar.set(name, value);
      }
      const text = await res.text();
      let json: Record<string, unknown> | null = null;
      try {
        json = text ? (JSON.parse(text) as Record<string, unknown>) : null;
      } catch {
        json = null;
      }
      return { status: res.status, json, text, location: res.headers.get('location') };
    }
    return {
      jar,
      post: (path: string, body: unknown = {}, headers?: Record<string, string>) => call('POST', path, body, headers),
      get: (path: string) => call('GET', path),
      /** The token of the session this browser holds */
      sessionToken: () => {
        const cookie = [...jar].find(([name]) => name.endsWith('session_token'))?.[1];
        return cookie ? decodeURIComponent(cookie).split('.')[0]! : null;
      },
    };
  }

  return { auth, db, links, outcomes, browser, store, usedCodes };
}
