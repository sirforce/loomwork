/**
 * Cache headers for visitor claims (spec 073).
 *
 * - A response to a request that carried claims is for that visitor: `private, no-store`, whatever the route
 *   set (feeds and sitemaps say `public`).
 * - Every response to a request with a key varies by the claims header, so a cache in front of the API keeps
 *   a member's answer and the public answer apart.
 */
import type { FastifyInstance } from 'fastify';
import { CLAIMS_HEADER } from './claims.js';

const VARY = 'X-Loomwork-Visitor-Claims';

export function visitorAccessPlugin(fastify: FastifyInstance): void {
  fastify.addHook('onSend', (request, reply, payload, done) => {
    if (request.headers[CLAIMS_HEADER] !== undefined) reply.header('Cache-Control', 'private, no-store');
    if (request.organization || request.headers[CLAIMS_HEADER] !== undefined) {
      const existing = reply.getHeader('Vary');
      const list = (Array.isArray(existing) ? existing.join(', ') : typeof existing === 'string' ? existing : '').split(',').map((v) => v.trim()).filter(Boolean);
      if (!list.includes('*') && !list.some((v) => v.toLowerCase() === VARY.toLowerCase())) reply.header('Vary', [...list, VARY].join(', '));
    }
    done(null, payload);
  });
}
