/** Helpers for routes that act for a person (spec 051): validated input, and an actor holding a minimum role. */
import type { FastifyRequest } from 'fastify';
import type { z } from 'zod';
import { ApiError } from '../errors/api-error.js';
import { assertActorRole, requestActor, requireActor, type Actor, type ActorRole } from './index.js';

/** The value parsed by the schema, or 400 with the field errors. */
export function parsed<S extends z.ZodTypeAny>(schema: S, value: unknown, what = 'request body'): z.output<S> {
  const result = schema.safeParse(value ?? {});
  if (!result.success) throw ApiError.badRequest(`Invalid ${what}`, { errors: result.error.flatten() });
  return result.data;
}

/** The actor behind the request, holding at least this role in the environment (403 otherwise). */
export function actorWith(request: FastifyRequest, minimum: ActorRole, what: string): Actor {
  const actor = requireActor(request);
  assertActorRole(actor, minimum, what);
  return actor;
}

/**
 * For routes behind `adminAuth([...])` that are older than actors: a person the Admin UI signed for must hold the
 * role in this environment, whatever the key's own role is. A legacy session (`LEGACY_ADMIN_AUTH`) has no actor, and
 * its role was checked by `adminAuth` already.
 */
export function assertSignedRole(request: FastifyRequest, minimum: ActorRole, what: string): void {
  const actor = requestActor(request);
  if (actor) assertActorRole(actor, minimum, what);
}
