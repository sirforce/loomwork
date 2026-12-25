/**
 * What a reviewer has shown for one preview link, kept between requests (spec 083, step 3): the link's password,
 * or the pass the API gave after an emailed code. It is kept in one cookie that
 * - only this server can read: the value is encrypted (AES-256-GCM) with a key made from the Admin UI's secret,
 *   and bound to the link, so a cookie of one link opens nothing on another;
 * - scripts cannot read (HttpOnly), is sent over HTTPS only (Secure, except on a plain-http local address),
 *   never with a request that another site started (SameSite=Strict), and only to that link's own address
 *   (Path=/preview/<token>): no other page of the Admin UI ever receives it;
 * - ends by itself: after twelve hours, or when the pass does.
 * Nothing is put in localStorage or in an address.
 */
import { createCipheriv, createDecipheriv, createHmac, randomBytes } from 'node:crypto';

export const PREVIEW_COOKIE = 'lw-preview';
export const RETURN_COOKIE = 'lw-preview-return';
const HOURS = 12;

export interface Proof {
  password?: string;
  pass?: string;
}
/** What the cookie holds: the proof, and the id of the response this browser has sent (so that it can change it) */
export interface Kept extends Proof {
  response?: string;
}

type Env = Record<string, string | undefined>;

function key(env: Env): Buffer | null {
  const secret = env.BETTER_AUTH_SECRET;
  return secret ? createHmac('sha256', secret).update('loomwork:preview-page:v1').digest() : null;
}

function seal(value: unknown, bound: string, env: Env): string | null {
  const k = key(env);
  if (!k) return null;
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', k, iv);
  cipher.setAAD(Buffer.from(bound, 'utf8'));
  const body = Buffer.concat([cipher.update(JSON.stringify(value), 'utf8'), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), body]).toString('base64url');
}

function unseal(sealed: string | undefined, bound: string, env: Env): unknown {
  const k = key(env);
  if (!k || !sealed || sealed.length > 3000) return null;
  try {
    const raw = Buffer.from(sealed, 'base64url');
    if (raw.length < 29) return null;
    const decipher = createDecipheriv('aes-256-gcm', k, raw.subarray(0, 12));
    decipher.setAAD(Buffer.from(bound, 'utf8'));
    decipher.setAuthTag(raw.subarray(12, 28));
    return JSON.parse(Buffer.concat([decipher.update(raw.subarray(28)), decipher.final()]).toString('utf8'));
  } catch {
    return null;
  }
}

/** Secure unless the Admin UI is configured on plain http (local development and the test stack) */
export function secureCookies(env: Env = process.env): boolean {
  const address = env.NEXT_PUBLIC_APP_URL || env.BETTER_AUTH_URL || env.ADMIN_PUBLIC_URL || '';
  return !/^http:\/\//i.test(address);
}

export interface CookieToSet {
  name: string;
  value: string;
  httpOnly: true;
  secure: boolean;
  sameSite: 'strict' | 'lax';
  path: string;
  maxAge: number;
}

/** The cookie that keeps this proof for this link, or null when the server has no secret to seal it with */
export function proofCookie(token: string, proof: Kept, until: Date | null = null, env: Env = process.env, now: number = Date.now()): CookieToSet | null {
  const ends = Math.min(now + HOURS * 3600_000, until?.getTime() ?? Infinity);
  const value = seal({ ...proof, e: ends }, `proof:${token}`, env);
  if (!value) return null;
  return { name: PREVIEW_COOKIE, value, httpOnly: true, secure: secureCookies(env), sameSite: 'strict', path: `/preview/${token}`, maxAge: Math.max(1, Math.floor((ends - now) / 1000)) };
}

/** What the reviewer has shown for this link so far (nothing, when the cookie is absent, old, or another link's) */
export function readKept(token: string, sealed: string | undefined, env: Env = process.env, now: number = Date.now()): Kept {
  const value = unseal(sealed, `proof:${token}`, env) as { password?: unknown; pass?: unknown; response?: unknown; e?: unknown } | null;
  if (!value || typeof value.e !== 'number' || value.e < now) return {};
  return {
    ...(typeof value.password === 'string' && value.password.length <= 200 && { password: value.password }),
    ...(typeof value.pass === 'string' && value.pass.length <= 600 && { pass: value.pass }),
    ...(typeof value.response === 'string' && /^[a-z0-9]{20,40}$/.test(value.response) && { response: value.response }),
  };
}

/** Only what opens the link (what the API is sent) */
export function readProof(token: string, sealed: string | undefined, env: Env = process.env, now: number = Date.now()): Proof {
  const { password, pass } = readKept(token, sealed, env, now);
  return { ...(password && { password }), ...(pass && { pass }) };
}

/** Which link a member was opening when they went to sign in: fifteen minutes, read once at `/preview/return` */
export function returnCookie(token: string, env: Env = process.env, now: number = Date.now()): CookieToSet | null {
  const value = seal({ t: token, e: now + 15 * 60_000 }, 'return', env);
  if (!value) return null;
  // Lax: the way back from a sign-in at another site (Google) is a navigation that began there
  return { name: RETURN_COOKIE, value, httpOnly: true, secure: secureCookies(env), sameSite: 'lax', path: '/preview/return', maxAge: 15 * 60 };
}

export function readReturn(sealed: string | undefined, env: Env = process.env, now: number = Date.now()): string | null {
  const value = unseal(sealed, 'return', env) as { t?: unknown; e?: unknown } | null;
  if (!value || typeof value.t !== 'string' || typeof value.e !== 'number' || value.e < now) return null;
  return /^[A-Za-z0-9_-]{20,100}$/.test(value.t) ? value.t : null;
}
