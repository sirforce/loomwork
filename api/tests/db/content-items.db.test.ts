/**
 * GET /v2/admin/content-items/ (spec 051 follow-up): how a client finds the ids the id-based routes take, and
 * what is in the trash. Write key, any role, one environment only.
 */
import { describe, it, expect, beforeEach, afterAll } from 'vitest';
import { prisma } from '../../src/shared/database/client.js';
import { buildApp } from '../../src/app.js';
import { routeDoc } from '../../src/shared/http/route-docs.js';
import { createAccessFixture, createPageType, PEOPLE, type AccessFixture, type PersonName } from './fixtures.js';
import { problems } from './conforms.js';

const app = await buildApp({ logger: false });
await app.ready();
afterAll(() => app.close());

describe('finding items and their ids (database)', () => {
  let fx: AccessFixture;
  const URL = '/v2/admin/content-items/';
  const get = (query: string, headers: Record<string, string> = fx.bearer(fx.env.aDev.write)) => app.inject({ method: 'GET', url: `${URL}?${query}`, headers });
  const key = (method: 'POST' | 'DELETE', url: string, payload?: object, env: 'aDev' | 'bDev' = 'aDev') => app.inject({ method, url, headers: fx.bearer(fx.env[env].write), ...(payload && { payload }) });

  beforeEach(async () => {
    fx = await createAccessFixture();
    await createPageType(fx.env.aDev.id);
    await createPageType(fx.env.bDev.id);
    for (const slug of ['one', 'two', 'three']) await key('POST', '/v2/pages/', { page_type: 'landing-page', slug, status: slug === 'two' ? 'published' : 'draft', fields: { headline: slug } });
    await key('POST', '/v2/pages/', { page_type: 'landing-page', slug: 'theirs', status: 'draft', fields: { headline: 'b' } }, 'bDev');
  });

  it('lists pages with the ids the other routes take', async () => {
    const res = await get('type=page');
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(problems(routeDoc('GET', URL)!.response![200]!, body)).toEqual([]);
    expect(body.meta).toEqual({ count: 3, previous_page: null, next_page: null });
    expect(body.data.map((p: any) => p.slug).sort()).toEqual(['one', 'three', 'two']);
    const one = (await get('type=page&slug=one')).json().data;
    expect(one).toHaveLength(1);
    expect(one[0]).toMatchObject({ type: 'page', slug: 'one', page_type: 'landing-page', status: 'draft', trashed: false, deleted_at: null });
    const row = await prisma.page.findFirstOrThrow({ where: { organizationId: fx.env.aDev.id, slug: 'one' } });
    expect(one[0].id).toBe(row.id);
    // The id works where ids are taken
    expect((await app.inject({ method: 'GET', url: `/v2/content/page/${one[0].id}/versions/`, headers: fx.bearer(fx.env.aDev.write) })).statusCode).toBe(200);
  });

  it('filters by status and page type, and pages through results', async () => {
    expect((await get('type=page&status=published')).json().data.map((p: any) => p.slug)).toEqual(['two']);
    expect((await get('type=page&page_type=no-such-type')).json().meta.count).toBe(0);
    const first = (await get('type=page&page_size=2')).json();
    expect(first.data).toHaveLength(2);
    expect(first.meta).toEqual({ count: 3, previous_page: null, next_page: 2 });
    const second = (await get('type=page&page_size=2&page=2')).json();
    expect(second.data).toHaveLength(1);
    expect(second.meta).toEqual({ count: 3, previous_page: 1, next_page: null });
    expect(new Set([...first.data, ...second.data].map((p: any) => p.id)).size).toBe(3);
  });

  it('shows the trash only when asked, under the slug the item had', async () => {
    await key('DELETE', '/v2/pages/landing-page/one/');
    expect((await get('type=page')).json().meta.count).toBe(2);
    const trash = (await get('type=page&trashed=true')).json().data;
    expect(trash).toHaveLength(1);
    expect(trash[0]).toMatchObject({ slug: 'one', trashed: true });
    expect(trash[0].deleted_at).toBeTruthy();
    // The slug is taken again: the trashed one is still listed as "one"
    await key('POST', '/v2/pages/', { page_type: 'landing-page', slug: 'one', status: 'draft', fields: { headline: 'again' } });
    expect((await get('type=page&trashed=true')).json().data[0].slug).toBe('one');
    expect((await get('type=page&slug=one')).json().data).toHaveLength(1);
  });

  it('finds posts and collection items', async () => {
    await prisma.author.create({ data: { organizationId: fx.env.aDev.id, slug: 'ana', firstName: 'Ana', lastName: 'W', email: 'ana@a.test' } });
    await key('POST', '/v2/posts/', { title: 'Hello', slug: 'hello', body: '<p>Hi</p>', status: 'draft', author: 'ana' });
    const posts = (await get('type=post&slug=hello')).json().data;
    expect(posts[0]).toMatchObject({ type: 'post', slug: 'hello', status: 'draft' });
    expect(posts[0].page_type).toBeUndefined();

    await prisma.collection.create({ data: { organizationId: fx.env.aDev.id, key: 'faqs', name: 'FAQs', schema: { fields: [{ key: 'question', type: 'text' }] } } });
    await key('POST', '/v2/content/', { key: 'faqs', status: 'published', fields: { question: 'Why?' } });
    await key('POST', '/v2/content/', { key: 'faqs', status: 'draft', fields: { question: 'How?' } });
    const items = (await get('type=collection_item&collection=faqs')).json();
    expect(items.meta.count).toBe(2);
    expect(problems(routeDoc('GET', URL)!.response![200]!, items)).toEqual([]);
    const second = (await get(`type=collection_item&collection=faqs&item=${Math.max(...items.data.map((i: any) => i.item))}`)).json().data;
    expect(second).toHaveLength(1);
    expect(second[0]).toMatchObject({ type: 'collection_item', collection: 'faqs', status: 'draft' });
  });

  it('never shows another environment or tenant', async () => {
    expect((await get('type=page', fx.bearer(fx.env.bDev.write))).json().data.map((p: any) => p.slug)).toEqual(['theirs']);
    expect((await get('type=page&slug=theirs')).json().data).toEqual([]);
    expect((await get('type=page', fx.bearer(fx.env.aProd.write))).json().meta.count).toBe(0);
  });

  it('needs a write key; every role may read; a person from elsewhere may not', async () => {
    expect((await app.inject({ method: 'GET', url: `${URL}?type=page` })).statusCode).toBe(401);
    expect((await get('type=page', fx.bearer(fx.env.aDev.read))).statusCode).toBe(403);
    expect((await app.inject({ method: 'GET', url: `${URL}?type=page&auth_token=${fx.env.aDev.read}` })).statusCode).toBe(403);
    for (const person of Object.keys(PEOPLE) as PersonName[]) {
      const headers = fx.as(person, 'aDev');
      if (!headers) continue;
      const res = await get('type=page', headers);
      const member = PEOPLE[person].roles.aDev !== undefined || PEOPLE[person].superAdmin;
      expect([person, res.statusCode]).toEqual([person, member ? 200 : 403]);
    }
  });

  it('refuses bad filters', async () => {
    for (const query of ['', 'type=media', 'type=page&status=live', 'type=page&page=0', 'type=page&page_size=101', 'type=page&trashed=yes', 'type=collection_item&item=abc', 'type=page&nonsense=1', `type=page&slug=${'x'.repeat(256)}`]) {
      expect([query, (await get(query)).statusCode]).toEqual([query, 400]);
    }
  });
});
