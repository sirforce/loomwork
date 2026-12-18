/** Who made a change (spec 053): stored as a string on the timeline, sent as `{ type, id, label }` in webhooks. */
import type { FastifyRequest } from 'fastify';
import { extractToken } from '../../shared/auth/token.js';
import { namedActor } from '../../shared/audit/actor-signature.js';
import type { FormWebhookEnvelope } from '../webhooks/webhooks.types.js';

export const PIPELINE_ACTOR = 'pipeline';
export const RESPONDENT_ACTOR = 'respondent';
export const SYSTEM_ACTOR = 'system';

/** A plausible email (same bar as form actors from the Admin UI). */
const ACTOR_EMAIL = /^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i;

/**
 * The Admin UI user (X-Loomwork-Actor, set and signed by its proxy), else the API key's public prefix.
 * The name must be an email with a valid signature in production (shared/audit/actor-signature.ts), so a write
 * key can neither label events as `pipeline`, `system` or `respondent` nor put someone else's name on them.
 */
export function actorOf(request: FastifyRequest): string {
  const named = namedActor(request);
  if (named && ACTOR_EMAIL.test(named)) return named.slice(0, 200);
  const token = extractToken(request.headers.authorization, (request.query as Record<string, unknown> | undefined)?.auth_token as string | undefined);
  return token ? `api_key:${token.slice(0, 12)}` : 'api_key';
}

export function actorInfo(actor: string): FormWebhookEnvelope['actor'] {
  if (actor === PIPELINE_ACTOR) return { type: 'system', id: 'pipeline', label: 'Pipeline' };
  if (actor === SYSTEM_ACTOR) return { type: 'system', id: 'system', label: 'System' };
  if (actor === RESPONDENT_ACTOR) return { type: 'respondent', id: null, label: 'Respondent' };
  if (actor.startsWith('api_key')) {
    const id = actor.slice(8) || null;
    return { type: 'api_key', id, label: id ? `API key ${id}…` : 'API key' };
  }
  return { type: 'user', id: actor, label: actor };
}
