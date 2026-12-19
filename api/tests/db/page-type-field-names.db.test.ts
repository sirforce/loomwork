/**
 * A page type made through the API keeps what its fields are called. (The route's schema once had no `name`,
 * so it was dropped, and the editor showed inputs with no labels.)
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../../src/app.js';
import { createAccessFixture, type AccessFixture } from './fixtures.js';

describe('page type field names (database)', () => {
  let app: FastifyInstance;
  let fx: AccessFixture;
  beforeAll(async () => {
    app = await buildApp({ logger: false });
    await app.ready();
  });
  afterAll(async () => app.close());
  beforeEach(async () => {
    fx = await createAccessFixture();
  });

  it('keeps name, description and placeholder on create and on update', async () => {
    const key = fx.bearer(fx.env.aDev.write);
    const fields = [
      { key: 'headline', name: 'Headline', type: 'short_text', description: 'Shown at the top', placeholder: 'Harbor closed Monday' },
      { key: 'related', name: 'Related guides', type: 'reference', reference_type: 'page', page_type: 'notice', multiple: true },
      { key: 'unnamed', type: 'long_text' },
    ];
    const made = await app.inject({ method: 'POST', url: '/v2/admin/page-types/', headers: key, payload: { slug: 'notice', name: 'Notice', schema: { fields } } });
    expect(made.statusCode, made.body).toBeLessThan(300);
    const read = async () => (await app.inject({ method: 'GET', url: '/v2/admin/page-types/', headers: key })).json().data.find((t: { slug: string }) => t.slug === 'notice');
    const stored = (await read()).schema.fields;
    expect(stored[0]).toMatchObject({ key: 'headline', name: 'Headline', description: 'Shown at the top', placeholder: 'Harbor closed Monday' });
    expect(stored[1]).toMatchObject({ name: 'Related guides', reference_type: 'page', page_type: 'notice', multiple: true });
    expect(stored[2].name).toBeUndefined();
    const id = (await read()).id;
    const patched = await app.inject({ method: 'PATCH', url: `/v2/admin/page-types/${id}`, headers: key, payload: { schema: { fields: [{ ...fields[0], name: 'Title' }] } } });
    expect(patched.statusCode, patched.body).toBeLessThan(300);
    expect((await read()).schema.fields).toEqual([expect.objectContaining({ key: 'headline', name: 'Title' })]);
    // A name is text of a sensible length
    const long = await app.inject({ method: 'POST', url: '/v2/admin/page-types/', headers: key, payload: { slug: 'other', name: 'Other', schema: { fields: [{ key: 'a', name: 'x'.repeat(201), type: 'short_text' }] } } });
    expect(long.statusCode).toBeGreaterThanOrEqual(400);
  });
});
