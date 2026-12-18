/**
 * Who a request says it acts for (`X-Loomwork-Actor`), and whether to believe it.
 *
 * A write key can send any header, so a name alone would let a key holder put anybody's email in the audit log
 * and on timelines. The Admin UI therefore signs the name with the secret it shares with the API
 * (`PROVISIONING_SECRET`): `X-Loomwork-Actor-Signature: t=<unix seconds>,v1=<hex HMAC-SHA256 of "actor:<t>:<name>">`.
 * In production a person is named only with a valid signature no older than five minutes; without one the
 * request is recorded under its API key. `mcp` is not a person and needs no signature. Outside production an
 * unsigned name is accepted so local tools and tests work without the secret.
 */
import { createHmac, timingSafeEqual } from 'node:crypto';
import type { FastifyRequest } from 'fastify';

export const ACTOR_HEADER = 'x-loomwork-actor';
export const ACTOR_SIGNATURE_HEADER = 'x-loomwork-actor-signature';
const MAX_AGE_MS = 5 * 60 * 1000;
const EMAIL = /^[^\s@<>"'?&]{1,200}@[^\s@<>"'?&]{1,200}$/;

const mac = (actor: string, t: number, secret: string) => createHmac('sha256', secret).update(`actor:${t}:${actor}`).digest('hex');

/** The signature header value for an actor. */
export function signActor(actor: string, secret: string, now: number = Date.now()): string {
  const t = Math.floor(now / 1000);
  return `t=${t},v1=${mac(actor, t, secret)}`;
}

export function verifyActorSignature(actor: string, signature: string | undefined, secret: string | undefined, now: number = Date.now()): boolean {
  if (!secret || !signature) return false;
  const m = /^t=(\d{1,12}),v1=([0-9a-f]{64})$/.exec(signature.trim());
  if (!m) return false;
  const t = Number(m[1]);
  if (Math.abs(now - t * 1000) > MAX_AGE_MS) return false;
  const expected = Buffer.from(mac(actor, t, secret), 'hex');
  const given = Buffer.from(m[2]!, 'hex');
  return expected.length === given.length && timingSafeEqual(expected, given);
}

const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

/** The actor a request may be recorded under: an email with a valid signature, or `mcp`. Undefined otherwise. */
export function namedActor(request: FastifyRequest, env: Record<string, string | undefined> = process.env): string | undefined {
  const value = first(request.headers?.[ACTOR_HEADER])?.trim();
  if (!value) return undefined;
  if (value === 'mcp') return value;
  if (!EMAIL.test(value) || /[\x00-\x1f\x7f]/.test(value)) return undefined;
  const signature = first(request.headers?.[ACTOR_SIGNATURE_HEADER]);
  if (signature !== undefined) return verifyActorSignature(value, signature, env.PROVISIONING_SECRET) ? value : undefined;
  return env.NODE_ENV === 'production' ? undefined : value;
}
