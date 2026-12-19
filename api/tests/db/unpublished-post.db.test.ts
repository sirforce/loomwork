/**
 * A post that has been unpublished is not served to a read key, by any route. Before this was fixed, the single
 * read of a post looked only for a published version of its text, not at the post's own status: a post set back
 * to draft without an edit kept being served by its address.
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../../src/app.js';
import { prisma } from '../../src/shared/database/client.js';
import { createAccessFixture, type AccessFixture } from './fixtures.js';

describe('an unpublished post (database)', () => {
  let app: FastifyInstance;
  let fx: AccessFixture;
  let key: Record<string, string>;
  const call = (method: 'GET' | 'POST' | 'PATCH', url: string, headers: Record<string, string> | null, payload?: unknown) =>
    app.inject({ method, url, ...(headers && { headers }), ...(payload !== undefined && { payload: payload as object }) });

  beforeAll(async () => {
    app = await buildApp({ logger: false });
    await app.ready();
  });
  afterAll(async () => app.close());

  beforeEach(async () => {
    fx = await createAccessFixture();
    key = fx.bearer(fx.env.aDev.write);
    const author = await prisma.author.create({ data: { organizationId: fx.env.aDev.id, slug: 'ada', firstName: 'Ada', lastName: 'L', email: 'ada@example.com' } });
    expect((await call('POST', '/v2/posts/', key, { slug: 'recalled', title: 'Recalled', body: '<p>Withdrawn text</p>', status: 'published', author: author.slug })).statusCode).toBe(202);
  });

  it('is served while published, and is not found by a read key once it is set back to draft', async () => {
    const url = `/v2/posts/recalled/?auth_token=${fx.env.aDev.read}`;
    expect((await call('GET', url, null)).statusCode).toBe(200);

    expect((await call('PATCH', '/v2/posts/recalled/', key, { status: 'draft' })).statusCode).toBe(202);
    expect((await prisma.post.findFirstOrThrow({ where: { organizationId: fx.env.aDev.id, slug: 'recalled' } })).status).toBe('DRAFT');

    const after = await call('GET', url, null);
    expect(after.statusCode).toBe(404);
    expect(after.body).not.toContain('Withdrawn text');
    // The same answer as for a post that never existed
    const never = await call('GET', `/v2/posts/never-existed/?auth_token=${fx.env.aDev.read}`, null);
    expect({ ...after.json(), message: '' }).toEqual({ ...never.json(), message: '' });
    expect((await call('GET', `/v2/posts/recalled/?format=md&auth_token=${fx.env.aDev.read}`, null)).statusCode).toBe(404);
    // A write key without preview gets what visitors get; with preview it sees the draft
    expect((await call('GET', '/v2/posts/recalled/', key)).statusCode).toBe(404);
    const preview = await call('GET', '/v2/posts/recalled/?preview=1', key);
    expect(preview.statusCode).toBe(200);
    expect(preview.json().data.status).toBe('draft');
  });
});
