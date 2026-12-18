/**
 * Who made a request (spec 056).
 *
 * X-Loomwork-Actor names the person (an email) or the MCP server ("mcp"). A person is believed only from a
 * request authenticated with the internal provisioning secret, or with a write key when the name is signed by
 * the Admin UI (see actor-signature.ts); read keys are public, so their header is ignored.
 */
import type { FastifyRequest } from 'fastify';
import type { AuditActor } from './types.js';
import { ACTOR_HEADER, namedActor } from './actor-signature.js';
import './request-augment.js';

export { ACTOR_HEADER };
const EMAIL = /^[^\s@<>"']{1,200}@[^\s@<>"']{1,200}$/;

/** The header as sent, for requests that proved the provisioning secret themselves. */
function headerActor(request: FastifyRequest): string | undefined {
  const raw = request.headers?.[ACTOR_HEADER];
  const value = (Array.isArray(raw) ? raw[0] : raw)?.trim();
  if (!value) return undefined;
  if (value === 'mcp' || EMAIL.test(value)) return value;
  return undefined;
}

export function resolveActor(request: FastifyRequest): AuditActor {
  if (request.provisioning) {
    const named = headerActor(request);
    if (named === 'mcp') return { actorType: 'mcp', actorLabel: 'mcp' };
    if (named) return { actorType: 'user', actorLabel: named };
    return { actorType: 'system', actorLabel: 'provisioning' };
  }

  if (request.apiTokenId) {
    const prefix = request.apiTokenPrefix;
    const named = request.tokenType === 'WRITE' ? namedActor(request) : undefined;
    if (named === 'mcp') {
      return { actorType: 'mcp', actorId: request.apiTokenId, actorLabel: prefix ? `mcp (${prefix})` : 'mcp' };
    }
    if (named) return { actorType: 'user', actorId: request.apiTokenId, actorLabel: named };
    return { actorType: 'api_key', actorId: request.apiTokenId, ...(prefix && { actorLabel: prefix }) };
  }

  const user = (request as { user?: { id?: string } }).user;
  if (user?.id && !user.id.startsWith('api-token:')) return { actorType: 'user', actorId: user.id };

  return { actorType: 'anonymous' };
}
