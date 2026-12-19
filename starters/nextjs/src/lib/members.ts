import 'server-only';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { signVisitorClaims } from '@loomwork-cms/client';

/**
 * Members-only content: an example to replace with your own sign-in.
 *
 * Loomwork does not sign visitors in. This site does, and tells the API which access tags a visitor holds by
 * signing a short-lived token with the environment's visitor signing secret (Admin UI → Settings → Visitor
 * access). What is here:
 *
 * - a DEMO sign-in: one shared passphrase (DEMO_MEMBER_PASSPHRASE). It exists so the example works end to end.
 *   Replace `checkDemoSignIn` with your identity provider, your user table, your shop's customers;
 * - a session cookie that holds who the visitor is and their tags, signed so it cannot be edited;
 * - `visitorClaimsFor`, which signs the token the API checks, fresh for each request.
 *
 * Everything here runs on the server. The signing secret never reaches a browser.
 */
export const MEMBER_COOKIE = 'lw_member';
const SESSION_SECONDS = 8 * 60 * 60;

const list = (v: string | undefined) => (v ?? '').split(',').map((s) => s.trim()).filter(Boolean);

export const members = {
  /** The environment's visitor signing secret (`lwv_…`). Unset: the members area is off and answers 404. */
  secret: () => process.env.LOOMWORK_VISITOR_SECRET ?? '',
  /** The environment's id, shown beside the secret */
  audience: () => process.env.LOOMWORK_VISITOR_AUDIENCE ?? '',
  enabled: () => !!process.env.LOOMWORK_VISITOR_SECRET && !!process.env.LOOMWORK_VISITOR_AUDIENCE,
  /** Demo only: the passphrase that signs anyone in, and the tags they get */
  demoPassphrase: () => process.env.DEMO_MEMBER_PASSPHRASE ?? '',
  demoTags: () => {
    const tags = list(process.env.DEMO_MEMBER_TAGS);
    return tags.length ? tags : ['members'];
  },
};

export interface MemberSession {
  /** Your id for the visitor. Never anything private: it travels in the token */
  sub: string;
  tags: string[];
  /** Seconds since the epoch */
  exp: number;
}

// The cookie is signed with a key derived from the visitor secret, so there is one secret to keep, and a cookie
// made for the API's token can never be passed off as one or the reverse
const cookieKey = () => createHmac('sha256', members.secret()).update('loomwork-starter:member-session').digest();
const sign = (body: string) => createHmac('sha256', cookieKey()).update(body).digest('base64url');

/** The cookie value for a session */
export function sealSession(session: Omit<MemberSession, 'exp'>, now = Date.now()): string {
  const body = Buffer.from(JSON.stringify({ ...session, exp: Math.floor(now / 1000) + SESSION_SECONDS })).toString('base64url');
  return `${body}.${sign(body)}`;
}

/** The session in a cookie value, or null when it is missing, edited, expired or the area is off */
export function openSession(value: string | undefined | null, now = Date.now()): MemberSession | null {
  if (!value || !members.enabled()) return null;
  const [body, signature, ...rest] = value.split('.');
  if (!body || !signature || rest.length) return null;
  const expected = Buffer.from(sign(body));
  const given = Buffer.from(signature);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;
  try {
    const session = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as Partial<MemberSession>;
    if (typeof session.sub !== 'string' || !session.sub || !Array.isArray(session.tags) || typeof session.exp !== 'number') return null;
    if (session.exp * 1000 <= now) return null;
    return { sub: session.sub, tags: session.tags.filter((t): t is string => typeof t === 'string'), exp: session.exp };
  } catch {
    return null;
  }
}

export const sessionCookie = (value: string) => ({
  name: MEMBER_COOKIE,
  value,
  httpOnly: true,
  sameSite: 'lax' as const,
  secure: process.env.NODE_ENV === 'production',
  path: '/',
  maxAge: SESSION_SECONDS,
});

/**
 * DEMO: is this the shared passphrase? Replace with your real sign-in. Compared in constant time; off (always
 * false) when DEMO_MEMBER_PASSPHRASE is unset or shorter than 12 characters.
 */
export function checkDemoSignIn(passphrase: unknown): Omit<MemberSession, 'exp'> | null {
  const expected = members.demoPassphrase();
  if (!members.enabled() || expected.length < 12 || typeof passphrase !== 'string') return null;
  const a = createHmac('sha256', 'compare').update(passphrase).digest();
  const b = createHmac('sha256', 'compare').update(expected).digest();
  if (!timingSafeEqual(a, b)) return null;
  return { sub: 'demo-member', tags: members.demoTags() };
}

/** The token the API checks, for one request. Lives 5 minutes: it is signed again for the next request. */
export function visitorClaimsFor(session: MemberSession): Promise<string> {
  return signVisitorClaims({ secret: members.secret(), audience: members.audience(), subject: session.sub, tags: session.tags, expiresInSeconds: 300 });
}
