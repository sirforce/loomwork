/**
 * Route inventory (spec 051, handoff 065 §3.2). Every route the API registers either runs a marked
 * authentication check, or is on PUBLIC_ROUTES with the reason it is open. A new route with neither fails here.
 *
 * (Workflow, bulk operations and preview links were once written with no authentication at all, and nothing
 * noticed until review.)
 */
import { describe, it, expect, afterAll } from 'vitest';
import { buildApp } from '../../src/app.js';
import { routeGuards } from '../../src/shared/http/route-inventory.js';
import { PUBLIC_ROUTES } from '../../src/shared/http/public-routes.js';

const app = await buildApp({ logger: false });
await app.ready();
afterAll(() => app.close());

const list = <T>(v: T | T[]): T[] => (Array.isArray(v) ? v : [v]);
const routes = app.routeInventory
  .flatMap((route) => list(route.method).map((method) => ({ method, url: route.url, key: `${method} ${route.url}`, guards: routeGuards(route) })))
  .filter((r) => r.method !== 'HEAD' && r.method !== 'OPTIONS');
const guards = (method: string, url: string) => routes.find((r) => r.method === method && r.url === url)?.guards;

describe('route inventory', () => {
  it('finds the routes and their hooks (the test itself works)', () => {
    expect(routes.length).toBeGreaterThan(150);
    expect(guards('GET', '/v2/pages/:pageType/:slug/')).toEqual(['api-key']);
    expect(guards('GET', '/v2/admin/overview/')).toContain('admin');
    // A hook added by a plugin for all its routes is seen too
    expect(guards('PUT', '/v2/internal/organizations/:externalId')).toEqual(['provisioning']);
    expect(guards('GET', '/health')).toEqual([]);
  });

  it('every route authenticates, or is public on purpose', () => {
    const open = routes.filter((r) => r.guards.length === 0).map((r) => r.key).sort();
    const unexplained = open.filter((key) => !(key in PUBLIC_ROUTES));
    expect(unexplained, 'routes with no authentication and no entry in PUBLIC_ROUTES').toEqual([]);
  });

  it('the public list holds only real, open routes, each with a reason', () => {
    const keys = new Set(routes.map((r) => r.key));
    for (const [key, reason] of Object.entries(PUBLIC_ROUTES)) {
      expect(keys.has(key), `${key} is on the public list but is not a route`).toBe(true);
      const [method, url] = key.split(' ') as [string, string];
      expect(guards(method, url), `${key} is on the public list but authenticates`).toEqual([]);
      expect(reason.length, `${key} needs a reason`).toBeGreaterThan(15);
    }
  });

  it('the routes of spec 051 are guarded as the spec says', () => {
    const of = (prefix: string) => routes.filter((r) => r.url.startsWith(prefix));
    const groups = [...of('/v2/workflows'), ...of('/v2/bulk'), ...of('/v2/preview'), ...routes.filter((r) => /^\/v2\/content\/:contentType\/:contentId\/(workflow|preview)\//.test(r.url))];
    // (Spec 083 added two: a team link opened, and commented on, by a member with its address)
    expect(groups.length).toBe(24);
    for (const r of groups) expect(guards(r.method, r.url), r.key).toEqual(['admin']);
    expect(of('/preview/').map((r) => r.key).sort()).toEqual(['GET /preview/:token', 'POST /preview/:token/feedback/', 'POST /preview/:token/unlock/', 'POST /preview/:token/verify-code/', 'POST /preview/:token/verify-email/']);
  });
});
