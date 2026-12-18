import type { FastifyRequest } from 'fastify';

/**
 * The matched route's pattern, as lookups keyed by pattern expect it (demo-visitor masking, audit actions, metrics
 * labels): `/v2/pages/`, `/v2/pages/:slug/`.
 *
 * Fastify 5 reports a `/` route registered under a prefix without its trailing slash (`/v2/pages`), whether or not
 * the request had one; Fastify 4 reported what was requested. This restores that: when the request path ends in a
 * slash and the reported pattern does not, the slash is added. Undefined for an unmatched request.
 */
export function routePattern(request: FastifyRequest): string | undefined {
  const pattern = request.routeOptions?.url;
  if (!pattern) return undefined;
  // A wildcard already covers whatever followed it
  if (pattern.endsWith('/') || pattern.endsWith('*')) return pattern;
  const q = request.url.indexOf('?');
  const path = q === -1 ? request.url : request.url.slice(0, q);
  return path.endsWith('/') ? `${pattern}/` : pattern;
}
