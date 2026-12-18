import { describe, it, expect } from 'vitest';
import Fastify from 'fastify';
import { routePattern } from '../../../src/shared/http/route-pattern.js';

/**
 * Lookups keyed by route pattern (demo-visitor masking, audit actions, metrics labels) use the pattern with the
 * trailing slash the API requires. Fastify 5 reports a `/` route under a prefix without it, whatever was requested.
 */
describe('routePattern', () => {
  const build = async () => {
    const app = Fastify();
    await app.register(
      async (a) => {
        a.get('/', async (r) => ({ pattern: routePattern(r) }));
        a.post('/', async (r) => ({ pattern: routePattern(r) }));
        a.get('/:id/', async (r) => ({ pattern: routePattern(r) }));
        a.get('/export.csv', async (r) => ({ pattern: routePattern(r) }));
        a.get('/files/*', async (r) => ({ pattern: routePattern(r) }));
      },
      { prefix: '/v2/admin/audit' }
    );
    app.setNotFoundHandler(async (r) => ({ pattern: routePattern(r) }));
    await app.ready();
    return app;
  };
  const pattern = async (method: 'GET' | 'POST', url: string) => {
    const app = await build();
    const res = await app.inject({ method, url });
    await app.close();
    return res.json().pattern;
  };

  it('keeps the trailing slash of a prefix root route', async () => {
    expect(await pattern('GET', '/v2/admin/audit/')).toBe('/v2/admin/audit/');
    expect(await pattern('POST', '/v2/admin/audit/')).toBe('/v2/admin/audit/');
    expect(await pattern('GET', '/v2/admin/audit/?q=a/b/')).toBe('/v2/admin/audit/');
  });

  it('reports the slashless pattern when the request had no trailing slash', async () => {
    expect(await pattern('GET', '/v2/admin/audit')).toBe('/v2/admin/audit');
    expect(await pattern('GET', '/v2/admin/audit?x=1/')).toBe('/v2/admin/audit');
  });

  it('leaves other patterns alone', async () => {
    expect(await pattern('GET', '/v2/admin/audit/abc/')).toBe('/v2/admin/audit/:id/');
    expect(await pattern('GET', '/v2/admin/audit/export.csv')).toBe('/v2/admin/audit/export.csv');
    expect(await pattern('GET', '/v2/admin/audit/files/a/b/')).toBe('/v2/admin/audit/files/*');
  });

  it('is undefined for an unmatched request', async () => {
    expect(await pattern('GET', '/nope/')).toBeUndefined();
  });
});
