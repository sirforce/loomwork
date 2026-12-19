/**
 * Visitor claims for members-only content.
 *
 * Your site signs its visitors in however it likes. To read restricted content for one of them, it signs a
 * short-lived token that says which access tags the visitor holds, and sends it beside its key. The API checks
 * the token against the environment's visitor signing secret (Settings → Visitor access).
 *
 * Server side only: the signing secret must never reach a browser.
 */

export interface SignVisitorClaimsOptions {
  /** The environment's visitor signing secret (`lwv_…`) */
  secret: string;
  /** The environment's id, shown beside the secret (the token's `aud`) */
  audience: string;
  /** Your name for the visitor: an id, never anything private. Not used to decide access */
  subject: string;
  /** The access tags the visitor holds */
  tags: string[];
  /** How long the token is good for, in seconds. At most 900 (15 minutes), which is also the default: sign a new one per request or per page */
  expiresInSeconds?: number;
  /** For tests */
  now?: number;
}

const MAX_SECONDS = 900;

function base64url(bytes: Uint8Array): string {
  let binary = '';
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
const text = (value: string) => new TextEncoder().encode(value);

/**
 * Sign claims for one visitor (HS256, Web Crypto: Node 18+, edge runtimes, Deno, Bun).
 *
 * ```ts
 * const claims = await signVisitorClaims({ secret, audience, subject: user.id, tags: user.plan === 'gold' ? ['members', 'gold'] : ['members'] });
 * const page = await cms.withVisitor(claims).pages.getOrNull('guide', slug);
 * ```
 */
export async function signVisitorClaims(options: SignVisitorClaimsOptions): Promise<string> {
  if (!options.secret) throw new Error('signVisitorClaims: secret is required');
  if (!options.audience) throw new Error('signVisitorClaims: audience is required (the environment id shown beside the secret)');
  if (!options.subject) throw new Error('signVisitorClaims: subject is required');
  if (!Array.isArray(options.tags)) throw new Error('signVisitorClaims: tags must be a list');
  const life = options.expiresInSeconds ?? MAX_SECONDS;
  if (!Number.isInteger(life) || life < 1 || life > MAX_SECONDS) throw new Error(`signVisitorClaims: expiresInSeconds must be 1 to ${MAX_SECONDS}`);
  const issued = Math.floor((options.now ?? Date.now()) / 1000);
  const header = base64url(text(JSON.stringify({ alg: 'HS256', typ: 'JWT' })));
  const payload = base64url(text(JSON.stringify({ sub: options.subject, access: [...new Set(options.tags)], aud: options.audience, iat: issued, exp: issued + life })));
  const key = await globalThis.crypto.subtle.importKey('raw', text(options.secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const signature = new Uint8Array(await globalThis.crypto.subtle.sign('HMAC', key, text(`${header}.${payload}`)));
  return `${header}.${payload}.${base64url(signature)}`;
}

export const VISITOR_CLAIMS_HEADER = 'X-Loomwork-Visitor-Claims';
