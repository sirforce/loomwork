/**
 * Visitor claims (spec 073): a short-lived token a site signs for a visitor it has signed in its own way, saying
 * which access tags the visitor holds. HS256 only, verified here with the environment's own secret.
 *
 *   header   { "alg": "HS256", "typ": "JWT" }
 *   payload  { "sub": "<visitor>", "access": ["members"], "aud": "<environment id>", "iat": <s>, "exp": <s> }
 *
 * Nothing in a token is believed before its signature is: the algorithm is fixed (a token that names another,
 * or none, is refused), the audience must be this environment, and a token lives at most fifteen minutes.
 */
import { createHmac, timingSafeEqual } from 'node:crypto';

export const CLAIMS_HEADER = 'x-loomwork-visitor-claims';
export const MAX_LIFETIME_SECONDS = 15 * 60;
export const CLOCK_SKEW_SECONDS = 60;
export const MAX_TOKEN_LENGTH = 4096;
export const MAX_TAGS = 50;
/** An access tag: lower-case letters, digits, `-` and `_`, starting with a letter or digit, at most 50 long. */
export const ACCESS_TAG = /^[a-z0-9][a-z0-9_-]{0,49}$/;

export interface VisitorClaims {
  /** Who the site says the visitor is. Never used to decide anything; kept for the site's own hooks. */
  sub: string;
  tags: string[];
  /** Seconds since the epoch */
  expiresAt: number;
}

export type ClaimsFailure = 'malformed' | 'algorithm' | 'signature' | 'audience' | 'expired' | 'not_yet_valid' | 'lifetime' | 'claims';
export type ClaimsResult = { ok: true; claims: VisitorClaims } | { ok: false; reason: ClaimsFailure };

const B64URL = /^[A-Za-z0-9_-]+$/;
const fail = (reason: ClaimsFailure): ClaimsResult => ({ ok: false, reason });

function decodeJson(part: string): Record<string, unknown> | null {
  if (!B64URL.test(part)) return null;
  try {
    const value: unknown = JSON.parse(Buffer.from(part, 'base64url').toString('utf8'));
    return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

const seconds = (v: unknown): number | null => (typeof v === 'number' && Number.isInteger(v) && v > 0 && v < 1e11 ? v : null);

/**
 * @param secrets the environment's signing secrets that are valid now (the primary, and a secondary while a
 *   rotation is under way)
 * @param audience the environment's id, as the site knows it
 */
export function verifyVisitorClaims(token: unknown, options: { secrets: readonly string[]; audience: string; now?: number }): ClaimsResult {
  if (typeof token !== 'string' || token.length === 0 || token.length > MAX_TOKEN_LENGTH) return fail('malformed');
  const parts = token.split('.');
  if (parts.length !== 3) return fail('malformed');
  const [head, body, signature] = parts as [string, string, string];
  const header = decodeJson(head);
  if (!header) return fail('malformed');
  // One algorithm. "none", RS256 with the secret as a public key, an array of algorithms: all refused here,
  // before anything else in the token is looked at
  if (header.alg !== 'HS256' || (header.typ !== undefined && header.typ !== 'JWT') || header.crit !== undefined) return fail('algorithm');

  if (!B64URL.test(signature)) return fail('malformed');
  const given = Buffer.from(signature, 'base64url');
  // One spelling per signature: the last character of 43 has two bits to spare, and a decoder ignores them
  if (given.length !== 32 || given.toString('base64url') !== signature) return fail('signature');
  let signed = false;
  for (const secret of options.secrets) {
    if (typeof secret !== 'string' || secret.length === 0) continue;
    const expected = createHmac('sha256', secret).update(`${head}.${body}`).digest();
    // Every secret is tried, so that how long this takes does not say which one matched
    if (timingSafeEqual(expected, given)) signed = true;
  }
  if (!signed) return fail('signature');

  const payload = decodeJson(body);
  if (!payload) return fail('malformed');
  const audiences = typeof payload.aud === 'string' ? [payload.aud] : Array.isArray(payload.aud) ? payload.aud : [];
  if (!options.audience || !audiences.includes(options.audience)) return fail('audience');

  const now = Math.floor((options.now ?? Date.now()) / 1000);
  const iat = seconds(payload.iat);
  const exp = seconds(payload.exp);
  if (iat === null || exp === null || exp <= iat) return fail('claims');
  if (exp - iat > MAX_LIFETIME_SECONDS) return fail('lifetime');
  if (iat > now + CLOCK_SKEW_SECONDS) return fail('not_yet_valid');
  if (payload.nbf !== undefined && (seconds(payload.nbf) === null || (payload.nbf as number) > now + CLOCK_SKEW_SECONDS)) return fail('not_yet_valid');
  if (now > exp + CLOCK_SKEW_SECONDS) return fail('expired');

  if (typeof payload.sub !== 'string' || payload.sub.length === 0 || payload.sub.length > 200) return fail('claims');
  if (!Array.isArray(payload.access) || payload.access.length > MAX_TAGS) return fail('claims');
  const tags: string[] = [];
  for (const tag of payload.access) {
    if (typeof tag !== 'string' || !ACCESS_TAG.test(tag)) return fail('claims');
    if (!tags.includes(tag)) tags.push(tag);
  }
  return { ok: true, claims: { sub: payload.sub, tags, expiresAt: exp } };
}

/** Sign claims (tests, and the reference for what a site does). */
export function signVisitorClaims(payload: Record<string, unknown>, secret: string, header: Record<string, unknown> = { alg: 'HS256', typ: 'JWT' }): string {
  const encode = (v: unknown) => Buffer.from(JSON.stringify(v)).toString('base64url');
  const signingInput = `${encode(header)}.${encode(payload)}`;
  return `${signingInput}.${createHmac('sha256', secret).update(signingInput).digest('base64url')}`;
}
