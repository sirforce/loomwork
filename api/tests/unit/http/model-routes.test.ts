import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../../../src/app.js';
import { singleTypePath } from '../../../src/shared/http/trailing-slash.js';

/** A single page type or collection answers with and without the trailing slash, and its answers are documented whole. */
describe('page type and collection routes', () => {
  let app: FastifyInstance;
  let spec: { paths: Record<string, Record<string, { responses: Record<string, { content: { 'application/json': { schema: { properties: { data: { properties: Record<string, unknown> } } } } } }> }>> };
  beforeAll(async () => {
    app = await buildApp({ logger: false });
    await app.ready();
    spec = (await app.inject({ method: 'GET', url: '/openapi.json' })).json();
  });
  afterAll(async () => app.close());

  it.each(['page-types', 'collections'])('%s: one of them is found with a trailing slash too', async (kind) => {
    for (const method of ['GET', 'PATCH', 'DELETE'] as const) {
      for (const url of [`/v2/admin/${kind}/abc`, `/v2/admin/${kind}/abc/`, `/v2/admin/${kind}/abc/?x=1`]) {
        // No key: refused by the route, which is how we know it was found
        expect([method, url, (await app.inject({ method, url, ...(method === 'PATCH' && { payload: {} }) })).statusCode]).toEqual([method, url, 401]);
      }
    }
  });

  it('every route of the content model documents the shape of its errors', () => {
    const paths = Object.entries(spec.paths).filter(([path]) => /^\/v2\/admin\/(page-types|collections|components)\//.test(path));
    expect(paths.length).toBeGreaterThan(30);
    const bare = paths.flatMap(([path, methods]) => Object.entries(methods).filter(([, op]) => !Object.keys(op.responses).some((status) => /^4/.test(status))).map(([method]) => `${method} ${path}`));
    expect(bare).toEqual([]);
  });

  it('only rewrites the one path', () => {
    expect(singleTypePath('/v2/admin/page-types/abc/')).toBe('/v2/admin/page-types/abc');
    expect(singleTypePath('/v2/admin/collections/a-b_c/?levels=2')).toBe('/v2/admin/collections/a-b_c?levels=2');
    for (const same of ['/v2/admin/page-types/', '/v2/admin/page-types/abc', '/v2/admin/page-types/abc/preview/', '/v2/admin/page-types/abc/versions/', '/v2/admin/components/hero/', '/v2/pages/a/b/', '/v2/admin/page-types//']) expect(singleTypePath(same)).toBe(same);
  });

  it.each([['page-types', 'page_count'], ['collections', 'item_count']])('%s: every answer has its version, count and dates', (kind, count) => {
    const answers = [
      spec.paths[`/v2/admin/${kind}/`]!.post!.responses['201']!,
      spec.paths[`/v2/admin/${kind}/{id}`]!.get!.responses['200']!,
      spec.paths[`/v2/admin/${kind}/{id}`]!.patch!.responses['200']!,
    ];
    for (const answer of answers) expect(Object.keys(answer.content['application/json'].schema.properties.data.properties)).toEqual(expect.arrayContaining(['id', 'name', 'schema', count, 'version', 'created_at', 'updated_at']));
  });
});
