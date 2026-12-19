/**
 * Who is acting (spec 051). One shape for workflow, bulk operations, preview links, and later forms, review notes
 * and hooks, so every feature records and checks people the same way.
 *
 * A person exists only in the Admin UI's database. Its proxy names them on each request and signs the name, the
 * id, and the role they hold in that environment (shared/audit/actor-signature.ts). A write key with no person is
 * an `api_key` actor with Admin rights inside its environment, as write keys have everywhere else in the API. A
 * read key never names a person.
 */
import type { FastifyRequest } from 'fastify';
import { ApiError } from '../errors/api-error.js';
import { ACTOR_HEADER, ACTOR_ID_HEADER, ACTOR_ROLE_HEADER, namedIdentity, type ActorRole } from '../audit/actor-signature.js';
import '../audit/request-augment.js';

export type { ActorRole };

export type Actor =
  | { type: 'admin_user'; id: string; email: string; role: ActorRole; super_admin?: true }
  | { type: 'api_key'; id: string; label?: string }
  | { type: 'system'; id: string }
  | { type: 'visitor'; id: string; email?: string };

/** What is written to the database: who, never the role they held at the time. */
export type StoredActor =
  | { type: 'admin_user'; id: string; email: string }
  | { type: 'api_key'; id: string; label?: string }
  | { type: 'system'; id: string }
  | { type: 'visitor'; id: string; email?: string };

export const SYSTEM_ACTOR: Actor = { type: 'system', id: 'system' };

const RANK: Record<ActorRole, number> = { VIEWER: 1, EDITOR: 2, ADMIN: 3, OWNER: 4 };

const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v)?.trim();

/** Whether the request says a person is acting (as the Admin UI's proxy does), verified or not. */
function claimsPerson(request: FastifyRequest): boolean {
  const named = first(request.headers?.[ACTOR_HEADER]);
  return (!!named && named !== 'mcp') || !!first(request.headers?.[ACTOR_ID_HEADER]) || !!first(request.headers?.[ACTOR_ROLE_HEADER]);
}

/**
 * The actor behind an authenticated request, or null when it carries no credentials.
 *
 * Fails closed: a request that names a person but cannot prove who they are, or what role they hold here (a bad,
 * old or foreign signature; an Admin UI that predates signed roles), is refused. Treating it as the bare key
 * would hand that person the key's Admin rights.
 */
export function requestActor(request: FastifyRequest, env: Record<string, string | undefined> = process.env): Actor | null {
  const provisioning = request.provisioning === true;
  const key = request.apiTokenId;
  if (!provisioning && !key) return null;

  // Read keys are public: nothing they send about a person is believed, or needed
  if (provisioning || request.tokenType === 'WRITE') {
    const person = namedIdentity(request, env);
    if (person) {
      return { type: 'admin_user', id: person.id, email: person.email, role: person.role, ...(person.superAdmin && { super_admin: true as const }) };
    }
    if (claimsPerson(request)) throw ApiError.forbidden('The signed-in person could not be verified for this environment');
  }
  if (provisioning) return { type: 'system', id: 'provisioning' };
  return { type: 'api_key', id: key!, ...(request.apiTokenPrefix && { label: request.apiTokenPrefix }) };
}

/** The actor of a request that must have one (routes behind `adminAuth()`). */
export function requireActor(request: FastifyRequest): Actor {
  const actor = requestActor(request);
  if (!actor) throw ApiError.unauthorized('Write token required for this operation');
  return actor;
}

export function storedActor(actor: Actor): StoredActor {
  switch (actor.type) {
    case 'admin_user':
      return { type: 'admin_user', id: actor.id, email: actor.email };
    case 'api_key':
      return { type: 'api_key', id: actor.id, ...(actor.label && { label: actor.label }) };
    case 'system':
      return { type: 'system', id: actor.id };
    case 'visitor':
      return { type: 'visitor', id: actor.id, ...(actor.email && { email: actor.email }) };
  }
}

/** The role an actor acts with: a person's own; Admin for a key or the system inside its environment; none for a visitor. */
export function actorRole(actor: Actor): ActorRole | null {
  if (actor.type === 'admin_user') return actor.role;
  if (actor.type === 'api_key' || actor.type === 'system') return 'ADMIN';
  return null;
}

export function actorHasRole(actor: Actor, minimum: ActorRole): boolean {
  const role = actorRole(actor);
  return role !== null && RANK[role] >= RANK[minimum];
}

/** Refuse (403) unless the actor holds at least this role. */
export function assertActorRole(actor: Actor, minimum: ActorRole, what = 'this'): void {
  if (!actorHasRole(actor, minimum)) {
    throw ApiError.forbidden(`${minimum.charAt(0)}${minimum.slice(1).toLowerCase()} role or higher is required for ${what}`);
  }
}

/** True when both name the same person or key. */
export function sameActor(a: { type: string; id: string } | null | undefined, b: { type: string; id: string } | null | undefined): boolean {
  return !!a && !!b && a.type === b.type && a.id === b.id;
}

/** A stored actor read back from JSON; anything unrecognised is the system. */
export function readStoredActor(value: unknown): StoredActor {
  const v = value as Partial<StoredActor> | null;
  if (v && typeof v === 'object' && typeof v.id === 'string' && ['admin_user', 'api_key', 'system', 'visitor'].includes(v.type as string)) {
    return v as StoredActor;
  }
  return { type: 'system', id: 'unknown' };
}

/** How an actor is shown in API responses. */
export function actorView(value: unknown): { type: string; id: string; email?: string; label?: string } {
  const a = readStoredActor(value);
  return {
    type: a.type,
    id: a.id,
    ...('email' in a && a.email && { email: a.email }),
    ...('label' in a && a.label && { label: a.label }),
  };
}

/**
 * A stored actor rebuilt from a file (a backup): only the fields the API itself writes, each of the type and
 * size it writes. Anything else in the object is dropped; an unusable one is the system.
 */
export function cleanStoredActor(value: unknown): StoredActor {
  const v = value as Record<string, unknown> | null;
  const text = (x: unknown, max: number): x is string => typeof x === 'string' && x.length > 0 && x.length <= max;
  if (!v || typeof v !== 'object' || Array.isArray(v) || !text(v.id, 64)) return { type: 'system', id: 'unknown' };
  if (v.type === 'admin_user') return text(v.email, 320) && /^[^\s@]+@[^\s@]+$/.test(v.email) ? { type: 'admin_user', id: v.id, email: v.email.toLowerCase() } : { type: 'system', id: 'unknown' };
  if (v.type === 'api_key') return { type: 'api_key', id: v.id, ...(text(v.label, 64) && { label: v.label }) };
  if (v.type === 'visitor') return { type: 'visitor', id: v.id, ...(text(v.email, 320) && { email: v.email }) };
  if (v.type === 'system') return { type: 'system', id: v.id };
  return { type: 'system', id: 'unknown' };
}
