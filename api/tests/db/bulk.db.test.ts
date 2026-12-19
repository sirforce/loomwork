/**
 * Bulk operations against the real database (spec 051): each item is changed inside its own organization through
 * the content services, results are per item, running is safe to repeat, and cancelling stops before the next.
 */
import { describe, it, expect, beforeEach, vi, afterAll } from 'vitest';

const { add } = vi.hoisted(() => ({ add: vi.fn(async () => ({})) }));
vi.mock('../../src/jobs/webhooks/webhook.queue.js', () => ({ getWebhookQueue: () => ({ add }) }));

import { prisma } from '../../src/shared/database/client.js';
import { buildApp } from '../../src/app.js';
import { bulkService, setBulkEnqueue } from '../../src/modules/bulk/bulk.service.js';
import { processBulkJob } from '../../src/jobs/bulk/bulk.worker.js';
import { workerRegistry } from '../../src/jobs/registry.js';
import { createAccessFixture, createPageType, REVIEW_PIPELINE as PIPELINE, type AccessFixture, type PersonName } from './fixtures.js';

const app = await buildApp({ logger: false });
await app.ready();
afterAll(() => app.close());

describe('bulk operations (database)', () => {
  let fx: AccessFixture;
  let pages: string[];
  let queued: string[];

  const call = (person: PersonName | 'key', method: 'GET' | 'POST', url: string, payload?: unknown, env: 'aDev' | 'bDev' = 'aDev') =>
    app.inject({ method, url, headers: person === 'key' ? fx.bearer(fx.env[env].write) : fx.as(person, env)!, ...(payload !== undefined && { payload: payload as object }) });
  const start = (person: PersonName | 'key', body: object) => call(person, 'POST', '/v2/bulk/', body);
  const runAll = async () => {
    for (const id of queued.splice(0)) await processBulkJob({ data: { bulkOperationId: id } });
  };
  const statusOf = async (ids: string[]) => (await prisma.page.findMany({ where: { id: { in: ids } }, orderBy: { slug: 'asc' } })).map((p) => p.status);
  const events = () => add.mock.calls.map((c) => (c[1] as { event: string }).event);

  beforeEach(async () => {
    fx = await createAccessFixture();
    queued = [];
    setBulkEnqueue(async (id) => void queued.push(id));
    await createPageType(fx.env.aDev.id);
    for (const slug of ['one', 'two', 'three']) {
      await call('key', 'POST', '/v2/pages/', { page_type: 'landing-page', slug, status: 'draft', fields: { headline: slug } });
    }
    pages = (await prisma.page.findMany({ where: { organizationId: fx.env.aDev.id }, orderBy: { slug: 'asc' } })).map((p) => p.id);
    await prisma.webhook.create({ data: { organizationId: fx.env.aDev.id, name: 'All', url: 'https://hooks.example/all', events: ['PAGE_ALL', 'POST_ALL', 'WORKFLOW_ALL'], isActive: true } });
    add.mockClear();
  });

  it('publishes many items the way a single publish does, and reports each one', async () => {
    const res = await start('aEditor', { operation: 'publish', content_type: 'page', content_ids: [...pages, pages[0], 'no-such-id'] });
    expect(res.statusCode).toBe(202);
    expect(res.json().data).toMatchObject({ operation: 'publish', content_type: 'page', status: 'pending', total_items: 4, processed_items: 0, created_by: { type: 'admin_user', id: 'usr_a_editor', email: 'editor@a.test' } });
    const id = res.json().data.id;
    expect(await statusOf(pages)).toEqual(['DRAFT', 'DRAFT', 'DRAFT']);

    await runAll();
    const done = (await call('aViewer', 'GET', `/v2/bulk/${id}/`)).json().data;
    expect(done).toMatchObject({ status: 'partially_completed', processed_items: 4, success_count: 3, failure_count: 1, progress_percent: 100 });
    expect(done.results.at(-1)).toEqual({ content_id: 'no-such-id', status: 'failed', error: 'Content not found' });
    expect(done.started_at && done.completed_at).toBeTruthy();

    expect(await statusOf(pages)).toEqual(['PUBLISHED', 'PUBLISHED', 'PUBLISHED']);
    const versions = await prisma.pageVersion.findMany({ where: { pageId: pages[0]! }, orderBy: { versionNumber: 'desc' } });
    expect(versions[0]).toMatchObject({ status: 'PUBLISHED', isDraft: false });
    expect(events().filter((e) => e === 'page.published')).toHaveLength(3);

    const list = (await call('aViewer', 'GET', '/v2/bulk/?status=partially_completed')).json();
    expect(list.meta.count).toBe(1);
    expect(list.data[0].results).toBeUndefined();
  });

  it('never touches another environment or tenant: their ids are just not found', async () => {
    // Tenant B's key names tenant A's pages
    const res = await call('key', 'POST', '/v2/bulk/', { operation: 'publish', content_type: 'page', content_ids: pages }, 'bDev');
    expect(res.statusCode).toBe(202);
    const del = await call('key', 'POST', '/v2/bulk/', { operation: 'delete', content_type: 'page', content_ids: pages }, 'bDev');
    await runAll();
    for (const r of [res, del]) {
      const op = (await call('key', 'GET', `/v2/bulk/${r.json().data.id}/`, undefined, 'bDev')).json().data;
      expect(op).toMatchObject({ status: 'failed', success_count: 0, failure_count: 3 });
      expect(new Set(op.results.map((x: any) => x.error))).toEqual(new Set(['Content not found']));
    }
    expect(await statusOf(pages)).toEqual(['DRAFT', 'DRAFT', 'DRAFT']);
    expect(await prisma.page.count({ where: { id: { in: pages }, deletedAt: null } })).toBe(3);
    expect(events()).toEqual([]);
  });

  it('is safe to run twice, and carries on after an interruption', async () => {
    const id = (await start('aEditor', { operation: 'publish', content_type: 'page', content_ids: pages })).json().data.id;
    // A worker that died after the first item: one result saved, operation still in progress
    await prisma.bulkOperation.update({
      where: { id },
      data: { status: 'IN_PROGRESS', startedAt: new Date(), processedItems: 1, successCount: 1, results: [{ content_id: pages[0], status: 'success' }, { content_id: pages[1], status: 'pending' }, { content_id: pages[2], status: 'pending' }] },
    });
    const first = await bulkService.run(id);
    expect(first).toMatchObject({ status: 'COMPLETED', processedItems: 3, successCount: 3 });
    // The first page was not processed again (it is still a draft: the "dead" worker never really published it)
    expect(await statusOf(pages)).toEqual(['DRAFT', 'PUBLISHED', 'PUBLISHED']);

    add.mockClear();
    const again = await bulkService.run(id);
    expect(again).toMatchObject({ status: 'COMPLETED', processedItems: 3 });
    expect(events()).toEqual([]);
    expect((await bulkService.run('no-such-operation')).status).toBe('MISSING');
  });

  it('cancels: the person who started it or an Admin, and nothing after the cancel is processed', async () => {
    const id = (await start('aEditor', { operation: 'publish', content_type: 'page', content_ids: pages })).json().data.id;
    expect((await call('aAdmin', 'POST', `/v2/bulk/${id}/cancel/`)).json().data).toMatchObject({ status: 'cancelled' });
    expect((await call('aViewer', 'GET', `/v2/bulk/${id}/`)).json().data.status).toBe('cancelled');
    await runAll();
    expect(await statusOf(pages)).toEqual(['DRAFT', 'DRAFT', 'DRAFT']);
    expect((await call('aAdmin', 'POST', `/v2/bulk/${id}/cancel/`)).json()).toMatchObject({ status: 409, code: 'CONFLICT' });

    // Someone else's operation: an Editor cannot cancel it, its owner can
    const owners = (await start('aOwner', { operation: 'unpublish', content_type: 'page', content_ids: pages })).json().data.id;
    expect((await call('aEditor', 'POST', `/v2/bulk/${owners}/cancel/`)).statusCode).toBe(403);
    const mine = (await start('aEditor', { operation: 'unpublish', content_type: 'page', content_ids: pages })).json().data.id;
    expect((await call('aEditor', 'POST', `/v2/bulk/${mine}/cancel/`)).json().data).toMatchObject({ status: 'cancelled', processed_items: 0 });

    // Cancelled half way: the item in flight finishes, the rest are left alone
    const half = (await start('aEditor', { operation: 'publish', content_type: 'page', content_ids: pages })).json().data.id;
    const original = bulkService.processItem.bind(bulkService);
    const spy = vi.spyOn(bulkService, 'processItem').mockImplementation(async (...args) => {
      await original(...args);
      await prisma.bulkOperation.update({ where: { id: half }, data: { status: 'CANCELLED', completedAt: new Date() } });
    });
    queued.splice(0);
    expect(await bulkService.run(half)).toMatchObject({ status: 'CANCELLED' });
    spy.mockRestore();
    expect(await statusOf(pages)).toEqual(['PUBLISHED', 'DRAFT', 'DRAFT']);
    expect((await prisma.bulkOperation.findUniqueOrThrow({ where: { id: half } })).status).toBe('CANCELLED');
  });

  it('needs the Admin role to delete, and refuses what is not an operation', async () => {
    const body = { operation: 'delete', content_type: 'page', content_ids: pages };
    expect((await start('aEditor', body)).json()).toMatchObject({ status: 403, message: 'Admin role or higher is required for a bulk delete' });
    expect((await start('aAdmin', body)).statusCode).toBe(202);
    await runAll();
    expect(await prisma.page.count({ where: { id: { in: pages }, deletedAt: null } })).toBe(0);
    expect(await prisma.page.count({ where: { id: { in: pages } } })).toBe(3); // in the trash, not gone
    expect(events().filter((e) => e === 'page.deleted')).toHaveLength(3);

    const bad = async (over: object) => (await start('aOwner', { operation: 'publish', content_type: 'page', content_ids: pages, ...over })).statusCode;
    expect(await bad({ operation: 'explode' })).toBe(400);
    expect(await bad({ content_type: 'media' })).toBe(400);
    expect(await bad({ content_ids: [] })).toBe(400);
    expect(await bad({ content_ids: ['has spaces'] })).toBe(400);
    expect(await bad({ content_ids: Array.from({ length: 101 }, (_, i) => `id${i}`) })).toBe(400);
    expect(await bad({ operation: 'add_tags', parameters: { tags: ['news'] } })).toBe(400); // posts only
    expect(await bad({ parameters: { fields: { headline: 'x' } } })).toBe(400);
    expect(await prisma.bulkOperation.count({ where: { operation: { not: 'DELETE' } } })).toBe(0);
  });

  it('changes tags, categories and authors of posts, and sends items for review', async () => {
    const org = fx.env.aDev.id;
    const [ana, ben] = await Promise.all(['ana', 'ben'].map((slug) => prisma.author.create({ data: { organizationId: org, slug, firstName: slug, lastName: 'Writer', email: `${slug}@a.test` } })));
    const other = await prisma.author.create({ data: { organizationId: fx.env.bDev.id, slug: 'eve', firstName: 'Eve', lastName: 'Other', email: 'eve@b.test' } });
    await prisma.tag.createMany({ data: [{ organizationId: org, name: 'News', slug: 'news' }, { organizationId: org, name: 'Launch', slug: 'launch' }] });
    await prisma.category.create({ data: { organizationId: org, name: 'Updates', slug: 'updates' } });
    const post = await prisma.post.create({ data: { organizationId: org, slug: 'hello', authorId: ana!.id, status: 'DRAFT', versions: { create: { locale: 'en', versionNumber: 1, title: 'Hello', body: '<p>Hi</p>' } } } });
    const run = async (operation: string, parameters?: object, type = 'post', ids = [post.id]) => {
      const res = await start('aEditor', { operation, content_type: type, content_ids: ids, ...(parameters && { parameters }) });
      expect(res.statusCode).toBe(202);
      await runAll();
      return (await call('aViewer', 'GET', `/v2/bulk/${res.json().data.id}/`)).json().data;
    };

    expect(await run('add_tags', { tags: ['news', 'launch'] })).toMatchObject({ status: 'completed' });
    expect(await run('add_tags', { tags: ['news'] })).toMatchObject({ status: 'completed' }); // already there: fine
    expect(await prisma.postTag.count({ where: { postId: post.id } })).toBe(2);
    expect((await run('add_tags', { tags: ['nope'] })).results[0]).toMatchObject({ status: 'failed', error: 'No tag "nope"' });
    expect(await run('remove_tags', { tags: ['launch', 'nope'] })).toMatchObject({ status: 'completed' });
    expect(await prisma.postTag.count({ where: { postId: post.id } })).toBe(1);
    expect(await run('add_categories', { categories: ['updates'] })).toMatchObject({ status: 'completed' });
    expect(await prisma.postCategory.count({ where: { postId: post.id } })).toBe(1);

    expect(await run('change_author', { author_id: ben!.id })).toMatchObject({ status: 'completed' });
    // Another tenant's author is not an author here
    expect((await run('change_author', { author_id: other.id })).results[0]).toMatchObject({ status: 'failed', error: 'No such author' });
    expect((await prisma.post.findUniqueOrThrow({ where: { id: post.id } })).authorId).toBe(ben!.id);
    expect(events().filter((e) => e === 'post.draft').length).toBeGreaterThanOrEqual(4);

    // Sending for review records the person who ran the operation
    expect((await call('aAdmin', 'POST', '/v2/workflows/', PIPELINE)).statusCode).toBe(201);
    const review = await run('workflow_submit', undefined, 'page', pages.slice(0, 2));
    expect(review).toMatchObject({ status: 'completed', success_count: 2 });
    const instances = await prisma.workflowInstance.findMany({ where: { organizationId: org } });
    expect(instances.map((i) => (i.startedBy as any).id)).toEqual(['usr_a_editor', 'usr_a_editor']);
    expect((await run('workflow_submit', undefined, 'page', pages.slice(0, 1))).results[0]).toMatchObject({ status: 'failed', error: 'This item already has a workflow in progress' });
  });

  describe('the rest of the operations, each through the content services (API coverage)', () => {
    const run = async (person: PersonName | 'key', body: object) => {
      const res = await start(person, body);
      if (res.statusCode !== 202) return res.json();
      await runAll();
      return (await call('aViewer', 'GET', `/v2/bulk/${res.json().data.id}/`)).json().data;
    };
    const versionsOf = async (id: string) => (await prisma.pageVersion.findMany({ where: { pageId: id }, orderBy: { versionNumber: 'asc' } })).map((v) => [v.locale, v.versionNumber, v.status, (v.fields as { headline?: string }).headline]);

    it('update_fields: saves a draft, checked against the type; what is live stays live until published', async () => {
      await run('aEditor', { operation: 'publish', content_type: 'page', content_ids: [pages[0]] });
      add.mockClear();
      const op = await run('aEditor', { operation: 'update_fields', content_type: 'page', content_ids: [pages[0], pages[1], 'missing-id'], parameters: { fields: { headline: 'New headline' } } });
      expect(op).toMatchObject({ status: 'partially_completed', success_count: 2, failure_count: 1 });
      // The published page keeps its published text; the change is a draft on top
      expect((await prisma.page.findUniqueOrThrow({ where: { id: pages[0]! } })).status).toBe('PUBLISHED');
      const live = await app.inject({ method: 'GET', url: `/v2/pages/landing-page/one/?auth_token=${fx.env.aDev.read}` });
      expect(live.json().data.fields.headline).toBe('one');
      expect((await versionsOf(pages[0]!)).at(-1)).toEqual(['en', 3, 'DRAFT', 'New headline']);
      expect((await versionsOf(pages[1]!)).at(-1)).toEqual(['en', 2, 'DRAFT', 'New headline']);
      expect(events()).toEqual(['page.draft', 'page.draft']);

      // Asked to publish, it publishes
      const pub = await run('aEditor', { operation: 'update_fields', content_type: 'page', content_ids: [pages[1]], parameters: { fields: { headline: 'Live now' }, publish: true } });
      expect(pub.status).toBe('completed');
      expect((await app.inject({ method: 'GET', url: `/v2/pages/landing-page/three/?auth_token=${fx.env.aDev.read}` })).json().data.fields.headline).toBe('Live now');

      // Bad input is refused before anything is queued
      for (const parameters of [undefined, { fields: {} }, { fields: { 'bad key!': 1 } }, { fields: { headline: 'x' }, locale: 'not a locale' }]) {
        expect((await start('aEditor', { operation: 'update_fields', content_type: 'page', content_ids: [pages[0]], ...(parameters && { parameters }) })).statusCode).toBe(400);
      }
      // Posts have fixed fields
      const author = await prisma.author.create({ data: { organizationId: fx.env.aDev.id, slug: 'ana', firstName: 'Ana', lastName: 'W', email: 'ana@a.test' } });
      const post = await prisma.post.create({ data: { organizationId: fx.env.aDev.id, slug: 'hello', authorId: author.id, status: 'DRAFT', versions: { create: { locale: 'en', versionNumber: 1, title: 'Hello', body: '<p>Hi</p>' } } } });
      const wrong = await run('aEditor', { operation: 'update_fields', content_type: 'post', content_ids: [post.id], parameters: { fields: { headline: 'x' } } });
      expect(wrong).toMatchObject({ status: 400, message: expect.stringMatching(/A post has no field "headline"/) });
      // ...and a post's values have the limits of the post routes, refused before anything is queued
      for (const fields of [{ title: '' }, { title: 'x'.repeat(256) }, { title: { a: 1 } }, { body: 'x'.repeat(100_001) }, { featured_image: 'javascript:alert(1)' }, { featured_image: 'not a url' }, { slug: 'other' }, { status: 'published' }, { author: 'ana' }]) {
        expect([JSON.stringify(fields).slice(0, 40), (await start('aEditor', { operation: 'update_fields', content_type: 'post', content_ids: [post.id], parameters: { fields } })).statusCode]).toEqual([JSON.stringify(fields).slice(0, 40), 400]);
      }
      expect(await prisma.postVersion.count({ where: { postId: post.id } })).toBe(1);
      const right = await run('aEditor', { operation: 'update_fields', content_type: 'post', content_ids: [post.id], parameters: { fields: { summary: 'Short' } } });
      expect(right.status).toBe('completed');
      expect((await prisma.postVersion.findFirstOrThrow({ where: { postId: post.id }, orderBy: { versionNumber: 'desc' } })).summary).toBe('Short');
    });

    it('duplicate: copies the latest text of every language, and its search settings', async () => {
      await prisma.organization.update({ where: { id: fx.env.aDev.id }, data: { settings: { locales: ['en', 'fr'], default_locale: 'en' } } });
      const patch = (payload: object) => app.inject({ method: 'PATCH', url: '/v2/pages/landing-page/two/', headers: fx.bearer(fx.env.aDev.write), payload });
      // Edited three times in English (the last with a search setting), once in French
      expect((await patch({ fields: { headline: 'second' } })).statusCode).toBeLessThan(300);
      expect((await patch({ fields: { headline: 'bonjour' }, locale: 'fr' })).statusCode).toBeLessThan(300);
      expect((await patch({ fields: { headline: 'third' }, seo: { noindex: true } })).statusCode).toBeLessThan(300);
      const source = await prisma.pageVersion.findMany({ where: { pageId: pages[2]! }, orderBy: { versionNumber: 'asc' } });
      expect(source.length).toBeGreaterThanOrEqual(4);

      const op = await run('aEditor', { operation: 'duplicate', content_type: 'page', content_ids: [pages[2]] });
      expect(op.results[0]).toMatchObject({ status: 'success', item: 'page:landing-page/two-copy' });
      const copy = await prisma.page.findFirstOrThrow({ where: { organizationId: fx.env.aDev.id, slug: 'two-copy' }, include: { versions: { orderBy: { versionNumber: 'asc' } } } });
      expect(copy.status).toBe('DRAFT');
      const latest = new Map(copy.versions.map((v) => [v.locale, v]));
      expect((latest.get('en')!.fields as { headline: string }).headline).toBe('third');
      expect((latest.get('fr')!.fields as { headline: string }).headline).toBe('bonjour');
      // A page kept out of search stays out of search when copied
      expect(latest.get('en')!.seo).toEqual(source.at(-1)!.seo);
      expect(JSON.stringify(latest.get('en')!.seo)).toContain('noindex');
    });

    it('duplicate: a new draft with a free slug, and the result says which', async () => {
      await run('aEditor', { operation: 'publish', content_type: 'page', content_ids: [pages[0]] });
      add.mockClear();
      const op = await run('aEditor', { operation: 'duplicate', content_type: 'page', content_ids: [pages[0]] });
      expect(op.results[0]).toEqual({ content_id: pages[0], status: 'success', item: 'page:landing-page/one-copy' });
      const copy = await prisma.page.findFirstOrThrow({ where: { organizationId: fx.env.aDev.id, slug: 'one-copy' }, include: { versions: true } });
      expect(copy).toMatchObject({ status: 'DRAFT', publishedAt: null });
      expect(copy.versions).toHaveLength(1);
      expect(copy.versions[0]).toMatchObject({ versionNumber: 1, isDraft: true, fields: { headline: 'one' } });
      expect(events()).toEqual(['page.draft']);
      // Again: the next free slug
      expect((await run('aEditor', { operation: 'duplicate', content_type: 'page', content_ids: [pages[0]] })).results[0].item).toBe('page:landing-page/one-copy-2');
      // The copy is not visible to a read key
      expect((await app.inject({ method: 'GET', url: `/v2/pages/landing-page/one-copy/?auth_token=${fx.env.aDev.read}` })).statusCode).toBe(404);
    });

    it('move_locale: copies the latest content into another language as a draft, and keeps the source', async () => {
      await prisma.organization.update({ where: { id: fx.env.aDev.id }, data: { settings: { locales: ['en', 'fr'], default_locale: 'en' } } });
      const op = await run('aEditor', { operation: 'move_locale', content_type: 'page', content_ids: [pages[0]], parameters: { from_locale: 'en', to_locale: 'fr' } });
      expect(op.status).toBe('completed');
      expect(await versionsOf(pages[0]!)).toEqual([['en', 1, 'DRAFT', 'one'], ['fr', 1, 'DRAFT', 'one']]);
      const none = await run('aEditor', { operation: 'move_locale', content_type: 'page', content_ids: [pages[1]], parameters: { from_locale: 'de', to_locale: 'fr' } });
      expect(none.results[0].error).toBe('This item has no content in "de"');
      for (const parameters of [{ from_locale: 'en' }, { from_locale: 'en', to_locale: 'en' }, { from_locale: 'en', to_locale: 'x y' }]) {
        const res = await run('aEditor', { operation: 'move_locale', content_type: 'page', content_ids: [pages[0]], parameters });
        expect(res.status === 400 || res.results?.[0]?.status === 'failed', JSON.stringify(parameters)).toBe(true);
      }
    });

    it('works for posts and collection items too, through their own services', async () => {
      await prisma.organization.update({ where: { id: fx.env.aDev.id }, data: { settings: { locales: ['en', 'fr'], default_locale: 'en' } } });
      const key = (method: string, url: string, body?: object) => call('key', method, url, body);
      await prisma.author.create({ data: { organizationId: fx.env.aDev.id, slug: 'ana', firstName: 'Ana', lastName: 'W', email: 'ana@a.test' } });
      expect((await key('POST', '/v2/posts/', { title: 'Hello', slug: 'hello', body: '<p>Hi</p>', status: 'published', author: 'ana', tags: ['news'], categories: ['updates'] })).statusCode).toBeLessThan(300);
      const post = await prisma.post.findFirstOrThrow({ where: { organizationId: fx.env.aDev.id, slug: 'hello' } });

      const copy = await run('aEditor', { operation: 'duplicate', content_type: 'post', content_ids: [post.id] });
      expect(copy.results[0]).toMatchObject({ status: 'success', item: 'post:hello-copy' });
      const made = await prisma.post.findFirstOrThrow({ where: { organizationId: fx.env.aDev.id, slug: 'hello-copy' }, include: { versions: true, tags: { include: { tag: true } }, categories: { include: { category: true } }, author: true } });
      expect(made).toMatchObject({ status: 'DRAFT', author: { slug: 'ana' } });
      expect(made.versions.map((v) => [v.locale, v.title, v.body])).toEqual([['en', 'Hello (copy)', '<p>Hi</p>']]);
      expect([made.tags.map((t) => t.tag.slug), made.categories.map((c) => c.category.slug)]).toEqual([['news'], ['updates']]);

      const moved = await run('aEditor', { operation: 'move_locale', content_type: 'post', content_ids: [post.id], parameters: { from_locale: 'en', to_locale: 'fr' } });
      expect(moved.status).toBe('completed');
      const fr = await prisma.postVersion.findFirstOrThrow({ where: { postId: post.id, locale: 'fr' } });
      expect(fr).toMatchObject({ title: 'Hello', body: '<p>Hi</p>' });
      // The published English post is still what a read key gets
      expect((await app.inject({ method: 'GET', url: `/v2/posts/hello/?auth_token=${fx.env.aDev.read}` })).json().data.title).toBe('Hello');

      // Collection items: the copy gets the next number in its collection
      await prisma.collection.create({ data: { organizationId: fx.env.aDev.id, key: 'faqs', name: 'FAQs', schema: { fields: [{ key: 'question', type: 'text', required: true }, { key: 'answer', type: 'text' }] } } });
      expect((await key('POST', '/v2/content/', { key: 'faqs', status: 'published', fields: { question: 'Why?', answer: 'Because.' } })).statusCode).toBeLessThan(300);
      const item = await prisma.collectionItem.findFirstOrThrow({ where: { organizationId: fx.env.aDev.id } });
      const dup = await run('aEditor', { operation: 'duplicate', content_type: 'collection_item', content_ids: [item.id] });
      expect(dup.results[0].item).toBe(`collection_item:faqs/${item.numericId + 1}`);
      const twin = await prisma.collectionItem.findFirstOrThrow({ where: { organizationId: fx.env.aDev.id, numericId: item.numericId + 1 }, include: { versions: true } });
      expect(twin.status).toBe('DRAFT');
      expect(twin.versions[0]!.fields).toEqual({ question: 'Why?', answer: 'Because.' });

      const edit = await run('aEditor', { operation: 'update_fields', content_type: 'collection_item', content_ids: [item.id], parameters: { fields: { answer: 'Because it is.' } } });
      expect(edit.status).toBe('completed');
      const versions = await prisma.collectionItemVersion.findMany({ where: { collectionItemId: item.id }, orderBy: { versionNumber: 'asc' } });
      expect(versions.map((v) => [v.status, (v.fields as { answer: string }).answer, (v.fields as { question?: string }).question])).toEqual([['PUBLISHED', 'Because.', 'Why?'], ['DRAFT', 'Because it is.', 'Why?']]);

      const out = await start('aAdmin', { operation: 'export', content_type: 'collection_item', content_ids: [item.id] });
      await runAll();
      const pkg = (await call('aAdmin', 'GET', `/v2/bulk/${out.json().data.id}/download/`)).json();
      expect(JSON.stringify(pkg)).toContain('Because.');
      expect(pkg.pages ?? []).toEqual([]);
    });

    it('hard_delete: Admin, confirmed, and only what is already in the trash; what pointed at it goes too', async () => {
      const body = { operation: 'hard_delete', content_type: 'page', content_ids: pages, parameters: { confirm: true } };
      expect((await start('aEditor', body)).statusCode).toBe(403);
      expect((await start('aAdmin', { ...body, parameters: {} })).json()).toMatchObject({ status: 400, message: expect.stringMatching(/cannot be undone/) });
      expect((await start('aAdmin', { ...body, parameters: undefined })).statusCode).toBe(400);

      // One page is in the trash, with a review, a preview link and a schedule pointing at it
      const { workflowService } = await import('../../src/modules/workflow/workflow.service.js');
      const { createWorkflowSchema } = await import('../../src/modules/workflow/workflow.types.js');
      await workflowService.createWorkflow(fx.env.aDev.id, createWorkflowSchema.parse(PIPELINE));
      await call('aEditor', 'POST', `/v2/content/page/${pages[0]}/workflow/start/`, {});
      await call('aEditor', 'POST', `/v2/content/page/${pages[0]}/preview/`, { access_type: 'public' });
      await prisma.contentSchedule.create({ data: { organizationId: fx.env.aDev.id, contentType: 'PAGE', contentId: pages[0]!, scheduleType: 'ONE_TIME', publishAt: new Date(Date.now() + 86_400_000), timezone: 'UTC' } });
      await run('aAdmin', { operation: 'delete', content_type: 'page', content_ids: [pages[0]] });

      const op = await run('aAdmin', body);
      expect(op).toMatchObject({ status: 'partially_completed', success_count: 1, failure_count: 2 });
      expect(op.results.map((r: any) => r.error)).toEqual([undefined, 'Only an item in the trash can be deleted for good. Delete it first.', 'Only an item in the trash can be deleted for good. Delete it first.']);
      expect(await prisma.page.count({ where: { id: { in: pages } } })).toBe(2);
      expect(await prisma.pageVersion.count({ where: { pageId: pages[0]! } })).toBe(0);
      expect([await prisma.workflowInstance.count(), await prisma.workflowHistory.count(), await prisma.previewLink.count(), await prisma.contentSchedule.count()]).toEqual([0, 0, 0, 0]);

      // Another tenant's trash is not ours to empty
      await run('aAdmin', { operation: 'delete', content_type: 'page', content_ids: [pages[1]] });
      const res = await call('key', 'POST', '/v2/bulk/', { ...body, content_ids: [pages[1]] }, 'bDev');
      await runAll();
      expect((await call('key', 'GET', `/v2/bulk/${res.json().data.id}/`, undefined, 'bDev')).json().data.results[0].error).toBe('Content not found');
      expect(await prisma.page.count({ where: { id: pages[1]! } })).toBe(1);
    });

    it('export: Admin; a package of the items it found, built on download, never another environment\'s', async () => {
      const body = { operation: 'export', content_type: 'page', content_ids: [pages[0], pages[1], 'missing-id'] };
      expect((await start('aEditor', body)).statusCode).toBe(403);
      const res = await start('aAdmin', body);
      const id = res.json().data.id;
      expect((await call('aAdmin', 'GET', `/v2/bulk/${id}/download/`)).json()).toMatchObject({ status: 409 });
      await runAll();
      const op = (await call('aViewer', 'GET', `/v2/bulk/${id}/`)).json().data;
      expect(op.results.map((r: any) => r.item)).toEqual(['page:landing-page/one', 'page:landing-page/three', undefined]);

      const pkg = await call('aAdmin', 'GET', `/v2/bulk/${id}/download/`);
      expect(pkg.statusCode).toBe(200);
      expect(pkg.headers['content-disposition']).toContain(`bulk-export-${id}.json`);
      expect(pkg.json().pages.map((p: any) => p.slug).sort()).toEqual(['one', 'three']);
      // (The fixture's pages, by slug: one, three, two)
      expect(pkg.json().manifest).toBeTruthy();

      expect((await call('aEditor', 'GET', `/v2/bulk/${id}/download/`)).statusCode).toBe(403);
      expect((await call('key', 'GET', `/v2/bulk/${id}/download/`, undefined, 'bDev')).statusCode).toBe(404);
      // Only an export has a package
      const other = (await start('aAdmin', { operation: 'publish', content_type: 'page', content_ids: [pages[0]] })).json().data.id;
      await runAll();
      expect((await call('aAdmin', 'GET', `/v2/bulk/${other}/download/`)).statusCode).toBe(404);
      // The read-only demo visitor never gets an export
      const demo = await app.inject({ method: 'GET', url: `/v2/bulk/${id}/download/`, headers: { ...fx.as('aAdmin', 'aDev')!, 'X-Loomwork-Mask-Personal-Data': 'true' } });
      expect(demo.statusCode).toBe(403);
    });
  });

  it('says so when an operation could not be queued, instead of leaving it pending for ever', async () => {
    setBulkEnqueue(async () => {
      throw new Error('redis is down');
    });
    const res = await start('aEditor', { operation: 'publish', content_type: 'page', content_ids: pages });
    expect(res.statusCode).toBe(202);
    expect(res.json().data).toMatchObject({ status: 'failed', error_message: 'The operation could not be queued. Nothing was changed.' });
    expect(JSON.stringify(res.json())).not.toContain('redis');
  });

  it('is run by a registered worker', () => {
    expect(workerRegistry().map((w) => w.name)).toContain('bulk');
  });
});
