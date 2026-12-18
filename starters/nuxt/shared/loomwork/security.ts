/**
 * Webhook signatures and the preview cookie, with Web Crypto so the same code
 * runs on Node, edge and worker runtimes.
 *
 * Webhooks: `X-CMS-Signature: sha256=<hex HMAC-SHA256 of "{timestamp}.{raw body}">`
 * with `X-CMS-Timestamp` in Unix seconds.
 */
import { sameOriginPath } from './url';

const enc = new TextEncoder();

async function hmacHex(secret: string, message: string): Promise<string> {
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode(message)));
  return Array.from(sig, (b) => b.toString(16).padStart(2, '0')).join('');
}

/** Constant-time string comparison. */
export function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export async function signWebhook(body: string, timestamp: number, secret: string): Promise<string> {
  return `sha256=${await hmacHex(secret, `${timestamp}.${body}`)}`;
}

/**
 * Verify a webhook delivery against the raw body. Rejects missing secrets,
 * missing headers and timestamps more than `toleranceSeconds` away from now.
 */
export async function verifyWebhook(
  body: string,
  headers: { timestamp?: string | null; signature?: string | null },
  secret: string | undefined,
  { toleranceSeconds = 300, now = Date.now() }: { toleranceSeconds?: number; now?: number } = {}
): Promise<boolean> {
  if (!secret) return false;
  const timestamp = Number(headers.timestamp);
  const signature = headers.signature ?? '';
  if (!timestamp || !signature) return false;
  if (Math.abs(now / 1000 - timestamp) > toleranceSeconds) return false;
  return safeEqual(await signWebhook(body, timestamp, secret), signature);
}

export const PREVIEW_COOKIE = 'lw_preview';

/** A preview cookie value: "<expiry>.<hmac>", so it can't be forged without the secret. */
export async function createPreviewToken(secret: string, ttlSeconds = 60 * 60, now = Date.now()): Promise<string> {
  const exp = Math.floor(now / 1000) + ttlSeconds;
  return `${exp}.${await hmacHex(secret, `preview.${exp}`)}`;
}

export async function verifyPreviewToken(token: string | undefined | null, secret: string | undefined, now = Date.now()): Promise<boolean> {
  if (!token || !secret) return false;
  const [expStr, mac] = token.split('.');
  const exp = Number(expStr);
  if (!exp || !mac || exp < now / 1000) return false;
  return safeEqual(await hmacHex(secret, `preview.${exp}`), mac);
}

/**
 * Only allow redirects to a same-origin path after entering or leaving preview.
 * Parses against a fixed origin so `/\evil.example`, tabs and absolute URLs are refused.
 */
export function safeRedirectPath(path: string | null | undefined): string {
  return sameOriginPath(path, '/');
}
