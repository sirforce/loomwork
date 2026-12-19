/**
 * Who a request says it acts for (`X-Loomwork-Actor`), and whether to believe it.
 *
 * A write key can send any header, so a name alone would let a key holder put anybody's email in the audit log
 * and on timelines. The Admin UI therefore signs the name with the secret it shares with the API
 * (`PROVISIONING_SECRET`): `X-Loomwork-Actor-Signature: t=<unix seconds>,v1=<hex HMAC-SHA256 of "actor:<t>:<name>">`.
 * In production a person is named only with a valid signature no older than five minutes; without one the
 * request is recorded under its API key. `mcp` is not a person and needs no signature. Outside production an
 * unsigned name is accepted so local tools and tests work without the secret.
 *
 * Spec 051: the same header also carries `v2`, an HMAC that covers the person's Admin user id, their role in the
 * environment the request is for, whether they are a super admin, and that environment's id:
 * `v2=<hex HMAC-SHA256 of "actor2:<t>:<email>:<id>:<role>:<0|1>:<environment id>">`. Id and role are believed only
 * with a valid `v2`. `v1` stays, so a reader that only knows the email keeps working.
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
  const m = /^t=(\d{1,12}),v1=([0-9a-f]{64})(?:,v2=[0-9a-f]{64})?$/.exec(signature.trim());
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

// --- Spec 051: who the person is, and what they may do in this environment ---

export const ACTOR_ID_HEADER = 'x-loomwork-actor-id';
export const ACTOR_ROLE_HEADER = 'x-loomwork-actor-role';
export const ACTOR_SUPER_HEADER = 'x-loomwork-actor-super';
export const ACTOR_ROLES = ['OWNER', 'ADMIN', 'EDITOR', 'VIEWER'] as const;
export type ActorRole = (typeof ACTOR_ROLES)[number];
const ACTOR_ID = /^[A-Za-z0-9_-]{1,64}$/;
const IDENTITY_EMAIL = /^[^\s@\x00-\x1f\x7f]{1,200}@[^\s@\x00-\x1f\x7f]{1,200}$/;

export interface ActorIdentity {
  email: string;
  id: string;
  role: ActorRole;
  superAdmin: boolean;
}

const mac2 = (i: ActorIdentity, environment: string, t: number, secret: string) =>
  createHmac('sha256', secret).update(`actor2:${t}:${i.email}:${i.id}:${i.role}:${i.superAdmin ? 1 : 0}:${environment}`).digest('hex');

/** The signature header value for a person acting in an environment (its Admin id; `Organization.externalId`). */
export function signActorIdentity(identity: ActorIdentity & { environment: string }, secret: string, now: number = Date.now()): string {
  const t = Math.floor(now / 1000);
  return `t=${t},v1=${mac(identity.email, t, secret)},v2=${mac2(identity, identity.environment, t, secret)}`;
}

/**
 * The person a request may be believed to be, with their role in this request's environment. Undefined when the
 * headers are missing, malformed, unsigned in production, signed for another environment, or only name an email.
 */
export function namedIdentity(request: FastifyRequest, env: Record<string, string | undefined> = process.env): ActorIdentity | undefined {
  const email = first(request.headers?.[ACTOR_HEADER])?.trim();
  const id = first(request.headers?.[ACTOR_ID_HEADER])?.trim();
  const role = first(request.headers?.[ACTOR_ROLE_HEADER])?.trim() as ActorRole | undefined;
  if (!email || !id || !role) return undefined;
  // The signature is what vouches for the address; here it only has to be an address-shaped header value.
  // (Stricter than that would lock out people whose address has an apostrophe or an ampersand.)
  if (!IDENTITY_EMAIL.test(email) || !ACTOR_ID.test(id) || !ACTOR_ROLES.includes(role)) return undefined;
  const superAdmin = first(request.headers?.[ACTOR_SUPER_HEADER])?.trim() === '1';
  const identity: ActorIdentity = { email, id, role, superAdmin };

  const signature = first(request.headers?.[ACTOR_SIGNATURE_HEADER]);
  if (signature === undefined) return env.NODE_ENV === 'production' ? undefined : identity;

  const secret = env.PROVISIONING_SECRET;
  const environment = (request as { organization?: { externalId?: string | null } }).organization?.externalId;
  if (!secret || !environment) return undefined;
  const m = /^t=(\d{1,12}),v1=[0-9a-f]{64},v2=([0-9a-f]{64})$/.exec(signature.trim());
  if (!m) return undefined;
  const t = Number(m[1]);
  if (Math.abs(Date.now() - t * 1000) > MAX_AGE_MS) return undefined;
  const expected = Buffer.from(mac2(identity, environment, t, secret), 'hex');
  const given = Buffer.from(m[2]!, 'hex');
  return expected.length === given.length && timingSafeEqual(expected, given) ? identity : undefined;
}
