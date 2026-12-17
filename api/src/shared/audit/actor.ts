/**
 * Who made a request (spec 056).
 *
 * X-Loomwork-Actor names the person (an email) or the MCP server ("mcp"). It is
 * trusted only from requests authenticated with a write key (the Admin UI proxy
 * and the MCP server hold those) or with the internal provisioning secret; read
 * keys are public, so their header is ignored.
 */
import type { FastifyRequest } from 'fastify';
import type { AuditActor } from './types.js';
import './request-augment.js';

export const ACTOR_HEADER = 'x-loomwork-actor';
const EMAIL = /^[^\s@<>"']{1,200}@[^\s@<>"']{1,200}$/;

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
    const named = request.tokenType === 'WRITE' ? headerActor(request) : undefined;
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
