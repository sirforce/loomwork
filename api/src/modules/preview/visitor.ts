/**
 * The address of a reviewer whose preview the Admin UI opens for them (spec 083, step 3).
 *
 * The Admin UI's preview page calls the public preview routes from its server, so every reviewer would arrive
 * from one address and share one allowance. It therefore names the reviewer's address in `X-Loomwork-Visitor`
 * and signs it with the secret it shares with the API (`PROVISIONING_SECRET`):
 * `X-Loomwork-Visitor-Signature: t=<unix seconds>,v1=<hex HMAC-SHA256 of "visitor:<t>:<address>">`, good for five
 * minutes. An address that is not signed, or not by this secret, is ignored: the request counts against whoever
 * sent it. The address is used for the rate limits only, and is not stored.
 */
import { createHmac, timingSafeEqual } from 'node:crypto';
import { isIP } from 'node:net';
import type { FastifyRequest } from 'fastify';

const MAX_AGE_MS = 5 * 60_000;
const mac = (address: string, t: number, secret: string) => createHmac('sha256', secret).update(`visitor:${t}:${address}`).digest('hex');

/** The two headers, as the Admin UI sends them (it has its own copy of this; exported for tests). */
export function signVisitor(address: string, secret: string, now: number = Date.now()): Record<string, string> {
  const t = Math.floor(now / 1000);
  return { 'x-loomwork-visitor': address, 'x-loomwork-visitor-signature': `t=${t},v1=${mac(address, t, secret)}` };
}

const first = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value);

/** Whose allowance a public preview request uses: the reviewer the Admin UI vouches for, else the sender. */
export function visitorAddress(request: FastifyRequest, env: Record<string, string | undefined> = process.env): string {
  const address = first(request.headers['x-loomwork-visitor'])?.trim();
  const signature = first(request.headers['x-loomwork-visitor-signature'])?.trim();
  const secret = env.PROVISIONING_SECRET;
  if (!address || !signature || !secret || address.length > 45 || isIP(address) === 0) return request.ip;
  const m = /^t=(\d{1,12}),v1=([0-9a-f]{64})$/.exec(signature);
  if (!m) return request.ip;
  const t = Number(m[1]);
  if (Math.abs(Date.now() - t * 1000) > MAX_AGE_MS) return request.ip;
  const expected = Buffer.from(mac(address, t, secret), 'hex');
  const given = Buffer.from(m[2]!, 'hex');
  return expected.length === given.length && timingSafeEqual(expected, given) ? `visitor:${address}` : request.ip;
}
