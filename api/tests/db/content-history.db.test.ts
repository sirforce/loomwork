/**
 * Version history as the Admin UI's History tab uses it (spec 083, step 1): who saved each version, which one is
 * live, a restore that is a save like any other (stale-draft protection, presence, events, audit), and what the
 * read-only demo visitor is shown.
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from 'vitest';

const { add } = vi.hoisted(() => ({ add: vi.fn(async () => ({})) }));
vi.mock('../../src/jobs/webhooks/webhook.queue.js', () => ({ getWebhookQueue: () => ({ add }) }));

import type { FastifyInstance } from 'fastify';
import { buildApp } from '../../src/app.js';
import { prisma } from '../../src/shared/database/client.js';
import { getAuditWriter } from '../../src/shared/audit/writer.js';
import { onContentSaved } from '../../src/modules/versions/stale.js';
import { versionsService } from '../../src/modules/versions/versions.service.js';
import { createAccessFixture, type AccessFixture } from './fixtures.js';

describe('content history for the History tab (database)', () => {
  let app: FastifyInstance;
  let fx: AccessFixture;
  let key: Record<string, string>;
  let org: string;
  type Res = Awaited<ReturnType<FastifyInstance['inject']>>;
  const call = (method: 'GET' | 'POST' | 'PATCH', url: string, payload?: unknown, headers: Record<string, string> | null = key): Promise<Res> =>
    app.inject({ method, url, ...(headers && { headers }), ...(payload !== undefined && { payload: payload as object }) });
  const pageId = async (slug = 'guide') => (await prisma.page.findFirstOrThrow({ where: { organizationId: org, slug } })).id;
  const versions = async (path = '') => `/v2/content/page/${await pageId()}/versions/${path}`;
  const live = async () => (await call('GET', '/v2/pages/*/guide/', undefined, fx.bearer(fx.env.aDev.read))).json().data;
  const editor = async () => (await call('GET', '/v2/pages/*/guide/?preview=1')).json().data;
  const events = () => add.mock.calls.map((c) => (c[1] as { event: string }).event);
  const rows = async () => (await prisma.pageVersion.findMany({ where: { pageId: await pageId() }, orderBy: { versionNumber: 'asc' } })).map((v) => [v.versionNumber, v.status, v.isDraft]);

  beforeAll(async () => {
    app = await buildApp({ logger: false });
    await app.ready();
  });
  afterAll(async () => app.close());
  beforeEach(async () => {
    add.mockClear();
    fx = await createAccessFixture();
    key = fx.bearer(fx.env.aDev.write);
    org = fx.env.aDev.id;
    await prisma.webhook.create({ data: { organizationId: org, name: 'Site', url: 'https://hooks.example/site', events: ['PAGE_ALL', 'POST_ALL', 'COLLECTION_ITEM_ALL'], isActive: true } });
    // 1: live. 2: live, another body. 3: a draft that waits over it
    await call('POST', '/v2/pages/', { page_type: null, slug: 'guide', status: 'published', fields: { title: 'Guide', body: 'First text' } }, fx.as('aAdmin', 'aDev')!);
    await call('PATCH', '/v2/pages/*/guide/', { status: 'published', fields: { body: 'Second text' }, seo: { title: 'Second for search' } }, fx.as('aEditor', 'aDev')!);
    await call('PATCH', '/v2/pages/*/guide/', { status: 'draft', fields: { body: 'Third text', saved_by: { name: 'A field of this name' } } }, fx.as('aEditor', 'aDev')!);
    add.mockClear();
  });

  it('the list says who saved each version, whether it is a draft, and which one is live', async () => {
    const res = await call('GET', await versions());
    expect(res.statusCode, res.body).toBe(200);
    const list = res.json().data as Array<Record<string, unknown>>;
    expect(list.map((v) => [v.version_number, v.status, v.is_draft, v.live])).toEqual([[3, 'draft', true, false], [2, 'published', false, true], [1, 'superseded', false, false]]);
    expect(list[0]!.saved_by).toEqual({ type: 'person', name: fx.people.aEditor.email });
    expect(list[2]!.saved_by).toEqual({ type: 'person', name: fx.people.aAdmin.email });
    expect(list[0]!.changed_fields).toEqual(expect.arrayContaining(['body']));
    // Nothing is live on an item that is not published
    await call('PATCH', '/v2/pages/*/guide/', { status: 'draft' });
    expect(((await call('GET', await versions())).json().data as Array<{ live: boolean }>).some((v) => v.live)).toBe(false);
  });

  it('one version is read with its SEO fields, and a comparison names SEO fields that differ', async () => {
    const one = (await call('GET', await versions('2/'))).json().data;
    expect(one).toMatchObject({ version_number: 2, is_draft: false, live: true, data: { title: 'Guide', body: 'Second text' }, seo: { title: 'Second for search' }, saved_by: { type: 'person', name: fx.people.aEditor.email } });
    const compared = (await call('GET', await versions('compare/?from=1&to=2'))).json().data;
    expect(compared.changes).toEqual(expect.arrayContaining([
      { field: 'body', type: 'modified', from: 'First text', to: 'Second text' },
      { field: 'seo.title', type: 'added', from: null, to: 'Second for search' },
    ]));
    expect(compared.summary).toEqual({ added: 1, modified: 1, removed: 0 });
  });

  it('the demo visitor sees who saved a version masked, and content as it is', async () => {
    const masked = { ...key, 'x-loomwork-mask-personal-data': 'true' };
    for (const path of ['', '3/']) {
      const body = (await call('GET', await versions(path), undefined, masked)).body;
      expect(body, path).not.toContain(fx.people.aEditor.email);
      expect(body, path).not.toContain(fx.people.aAdmin.email);
    }
    const one = (await call('GET', await versions('3/'), undefined, masked)).json().data;
    expect(one.saved_by.name).toMatch(/•••@/);
    // A field of the content that happens to be called `saved_by` is content, not a person
    expect(one.data.saved_by).toEqual({ name: 'A field of this name' });
    const compared = (await call('GET', await versions('compare/?from=2&to=3'), undefined, masked)).json().data;
    expect(compared.changes.find((c: { field: string }) => c.field === 'saved_by').to).toEqual({ name: 'A field of this name' });
  });

  it('restored as a draft: a new draft on top, with the names of what changed; the site stays as it is', async () => {
    const saved = vi.fn();
    onContentSaved(saved);
    const res = await call('POST', await versions('1/restore/'), { restore_as: 'draft', base_version: 3 }, fx.as('aEditor', 'aDev')!);
    expect(res.statusCode, res.body).toBe(202);
    expect(res.json()).toMatchObject({ status: 'accepted', new_version_number: 4, version: 4 });
    expect(await rows()).toEqual([[1, 'SUPERSEDED', false], [2, 'PUBLISHED', false], [3, 'DRAFT', true], [4, 'RESTORED', true]]);
    const newest = await prisma.pageVersion.findFirstOrThrow({ where: { pageId: await pageId(), versionNumber: 4 } });
    expect(newest.changedFields.sort()).toEqual(['body', 'saved_by', 'seo.title']);
    expect(newest.changeSummary).toBe('Restored from version 1');
    expect(newest.seo ?? null).toBeNull();
    expect(await editor()).toMatchObject({ status: 'published', has_unpublished_changes: true, version: 4, fields: { body: 'First text' }, version_saved_by: { type: 'person', name: fx.people.aEditor.email } });
    expect((await live()).fields.body).toBe('Second text');
    // Whoever has the item open is told, and a site that listens for drafts too
    expect(saved).toHaveBeenCalledWith(expect.objectContaining({ organizationId: org, kind: 'page', id: await pageId(), locale: 'en', version: 4, saved_by: { type: 'person', name: fx.people.aEditor.email } }));
    expect(events()).toEqual(['page.draft']);
    expect((add.mock.calls[0]![1] as { payload: { data: unknown } }).payload.data).toMatchObject({ type: 'page', slug: 'guide', page_type: '*', locale: 'en' });
  });

  it('restored and published: it is on the site, the version that was live is superseded, and it is recorded without content', async () => {
    const res = await call('POST', await versions('1/restore/'), { restore_as: 'published', base_version: 3 }, fx.as('aEditor', 'aDev')!);
    expect(res.statusCode, res.body).toBe(202);
    expect(await rows()).toEqual([[1, 'SUPERSEDED', false], [2, 'SUPERSEDED', false], [3, 'DRAFT', true], [4, 'RESTORED', false]]);
    expect((await live()).fields.body).toBe('First text');
    expect(await editor()).toMatchObject({ status: 'published', has_unpublished_changes: false, version: 4 });
    expect(((await call('GET', await versions())).json().data as Array<{ version_number: number; live: boolean }>).filter((v) => v.live).map((v) => v.version_number)).toEqual([4]);
    expect(events()).toEqual(['page.published']);

    await getAuditWriter().flush();
    const audit = await prisma.auditEvent.findFirstOrThrow({ where: { organizationId: org, action: 'content.version.restored' } });
    expect(audit).toMatchObject({ resourceType: 'page', resourceId: await pageId(), actorLabel: fx.people.aEditor.email });
    expect(audit.metadata).toMatchObject({ locale: 'en', restored_version: 1, new_version: 4, restore_as: 'published', changed_fields: expect.arrayContaining(['body']) });
    expect(JSON.stringify(audit.metadata)).not.toMatch(/First text|Second text|Third text/);
  });

  it('a restore from an older version than the newest is refused like any stale save, and writes nothing', async () => {
    const res = await call('POST', await versions('1/restore/'), { restore_as: 'published', base_version: 2 });
    expect(res.statusCode).toBe(409);
    expect(res.json()).toMatchObject({ code: 'STALE_DRAFT', details: { current_version: 3, base_version: 2, saved_by: { name: fx.people.aEditor.email } } });
    expect(JSON.stringify(res.json())).not.toContain('Third text');
    expect(await rows()).toHaveLength(3);
    expect((await live()).fields.body).toBe('Second text');
    expect(events()).toEqual([]);
  });

  it('two restores at once: with a base one is written and one is stale; without, both are, one on top of the other', async () => {
    const url = await versions('1/restore/');
    const both = await Promise.all([call('POST', url, { restore_as: 'draft', base_version: 3 }), call('POST', url, { restore_as: 'draft', base_version: 3 })]);
    expect(both.map((r) => r.statusCode).sort()).toEqual([202, 409]);
    expect(await rows()).toHaveLength(4);
    const free = await Promise.all([call('POST', url, { restore_as: 'draft' }), call('POST', url, { restore_as: 'draft' })]);
    expect(free.map((r) => r.statusCode)).toEqual([202, 202]);
    expect((await rows()).map((r) => r[0])).toEqual([1, 2, 3, 4, 5, 6]);
  });

  it('a Viewer may read the history and may not restore; a version that is not there is not found', async () => {
    const viewer = fx.as('aViewer', 'aDev')!;
    expect((await call('GET', await versions(), undefined, viewer)).statusCode).toBe(200);
    const refused = await call('POST', await versions('1/restore/'), { restore_as: 'draft' }, viewer);
    expect(refused.statusCode).toBe(403);
    expect(await rows()).toHaveLength(3);
    expect((await call('POST', await versions('9/restore/'), { restore_as: 'draft' })).statusCode).toBe(404);
    expect((await call('POST', await versions('1/restore/'), { restore_as: 'sideways' })).statusCode).toBe(400);
    expect((await call('GET', await versions('compare/?from=2&to=2'))).statusCode).toBe(400);
  });

  it('an item that was never published goes live by a restore that publishes, and one in another language is its own history', async () => {
    await call('POST', '/v2/pages/', { page_type: null, slug: 'new', status: 'draft', fields: { title: 'New', body: 'One' } });
    await call('PATCH', '/v2/pages/*/new/', { status: 'draft', fields: { body: 'Two' } });
    const id = await pageId('new');
    const list = (await call('GET', `/v2/content/page/${id}/versions/`)).json().data as Array<{ live: boolean }>;
    expect(list.map((v) => v.live)).toEqual([false, false]);
    expect((await call('POST', `/v2/content/page/${id}/versions/1/restore/`, { restore_as: 'published' })).statusCode).toBe(202);
    expect((await call('GET', '/v2/pages/*/new/', undefined, fx.bearer(fx.env.aDev.read))).json().data.fields.body).toBe('One');
    expect(events()).toContain('page.published');
    // No version 1 in German
    expect((await call('GET', `/v2/content/page/${id}/versions/?locale=de`)).json().meta.count).toBe(0);
    expect((await call('POST', `/v2/content/page/${id}/versions/1/restore/?locale=de`, { restore_as: 'draft' })).statusCode).toBe(404);
  });

  it('posts and collection items: restored with every field, and a post keeps the day it was first published', async () => {
    await prisma.author.create({ data: { organizationId: org, slug: 'ada', firstName: 'A', lastName: 'L', email: 'a@example.com' } });
    await call('POST', '/v2/posts/', { slug: 'hello', title: 'Hello', body: '<p>One</p>', summary: 'S1', status: 'published', author: 'ada' });
    await call('PATCH', '/v2/posts/hello/', { status: 'published', title: 'Hello again', body: '<p>Two</p>', summary: 'S2' });
    const post = await prisma.post.findFirstOrThrow({ where: { organizationId: org, slug: 'hello' } });
    await prisma.post.update({ where: { id: post.id }, data: { publishedAt: new Date('2024-03-01T10:00:00Z') } });
    add.mockClear();
    const res = await call('POST', `/v2/content/post/${post.id}/versions/1/restore/`, { restore_as: 'published', base_version: 2 });
    expect(res.statusCode, res.body).toBe(202);
    const shown = (await call('GET', '/v2/posts/hello/', undefined, fx.bearer(fx.env.aDev.read))).json().data;
    expect(shown).toMatchObject({ title: 'Hello', body: '<p>One</p>', summary: 'S1' });
    expect((await prisma.post.findUniqueOrThrow({ where: { id: post.id } })).publishedAt?.toISOString()).toBe('2024-03-01T10:00:00.000Z');
    expect(events()).toEqual(['post.published']);
    const newest = await prisma.postVersion.findFirstOrThrow({ where: { postId: post.id, versionNumber: 3 } });
    expect(newest.changedFields.sort()).toEqual(['body', 'summary', 'title']);

    await call('POST', '/v2/admin/collections/', { key: 'faq', name: 'FAQ', schema: { fields: [{ key: 'answer', name: 'Answer', type: 'long_text' }] } });
    await call('POST', '/v2/content/', { key: 'faq', status: 'published', fields: { answer: 'One' } });
    await call('PATCH', '/v2/content/faq/1/', { status: 'published', fields: { answer: 'Two' } });
    const item = await prisma.collectionItem.findFirstOrThrow({ where: { organizationId: org, numericId: 1 } });
    add.mockClear();
    expect((await call('POST', `/v2/content/collection_item/${item.id}/versions/1/restore/`, { restore_as: 'draft', base_version: 2 })).statusCode).toBe(202);
    expect((await call('GET', '/v2/content/faq/?preview=1')).json().data.faq[0]).toMatchObject({ answer: 'One', meta: { has_unpublished_changes: true, version: 3 } });
    expect((await call('GET', '/v2/content/faq/', undefined, fx.bearer(fx.env.aDev.read))).json().data.faq[0].answer).toBe('Two');
    expect(events()).toEqual(['collection_item.draft']);
    expect((add.mock.calls[0]![1] as { payload: { data: unknown } }).payload.data).toMatchObject({ type: 'collection_item', collection: 'faq', id: 1 });
  });
  it('the language of a request that names none is `en`, as for every content route, whatever the default language is', async () => {
    // (The page, post and collection routes default `locale` to `en`; so does the editor that uses them)
    await prisma.organization.update({ where: { id: org }, data: { settings: { locales: ['de', 'en'], default_locale: 'de' } } });
    await call('PATCH', '/v2/pages/*/guide/', { locale: 'de', status: 'draft', fields: { title: 'Leitfaden', body: 'Erster Text' } });
    // A save and a read that name no language are the English ones, and so is the history
    expect((await editor()).fields.body).toBe('Third text');
    const list = (await call('GET', await versions())).json();
    expect(list.meta.count).toBe(3);
    expect(list.data.every((v: { locale: string }) => v.locale === 'en')).toBe(true);
    expect((await call('GET', await versions('?locale=de'))).json().meta.count).toBe(1);
    expect((await call('POST', await versions('1/restore/'), { restore_as: 'draft', base_version: 3 })).statusCode).toBe(202);
    expect((await call('GET', '/v2/pages/*/guide/?preview=1&locale=de')).json().data.fields.body).toBe('Erster Text');
    expect((await editor()).fields.body).toBe('First text');
  });

  it('numbers, languages and ids out of range are refused as bad requests, never as a failure of the server', async () => {
    const id = await pageId();
    for (const path of ['99999999999/', '1000001/', '0/', 'compare/?from=99999999999&to=1', 'compare/?from=1&to=1000001', '?locale=en%27%20OR', '1/?locale=x', 'compare/?from=1&to=2&locale=..']) {
      const res = await call('GET', `/v2/content/page/${id}/versions/${path}`);
      expect(res.statusCode, path).toBe(400);
    }
    expect((await call('POST', `/v2/content/page/${id}/versions/99999999999/restore/`, { restore_as: 'draft' })).statusCode).toBe(400);
    expect((await call('POST', `/v2/content/page/${id}/versions/1/restore/?locale=x%20y`, { restore_as: 'draft' })).statusCode).toBe(400);
    expect((await call('GET', `/v2/content/page/${'x'.repeat(65)}/versions/`)).statusCode).toBe(400);
    expect((await call('POST', `/v2/content/page/${'x'.repeat(65)}/versions/1/restore/`, { restore_as: 'draft' })).statusCode).toBe(400);
    expect(await rows()).toHaveLength(3);
  });

  it('a restore that publishes is all or nothing: when the item cannot be switched on, no version is left behind', async () => {
    const failing = vi.spyOn(versionsService as unknown as { updateContentStatus: () => Promise<void> }, 'updateContentStatus').mockRejectedValueOnce(new Error('the database went away'));
    try {
      const res = await call('POST', await versions('1/restore/'), { restore_as: 'published', base_version: 3 });
      expect(res.statusCode).toBe(500);
    } finally {
      failing.mockRestore();
    }
    // Nothing written, nothing superseded, the site as it was, and nobody told
    expect(await rows()).toEqual([[1, 'SUPERSEDED', false], [2, 'PUBLISHED', false], [3, 'DRAFT', true]]);
    expect((await live()).fields.body).toBe('Second text');
    expect(events()).toEqual([]);
    // And it works afterwards, from the same base
    expect((await call('POST', await versions('1/restore/'), { restore_as: 'published', base_version: 3 })).statusCode).toBe(202);
    expect(await rows()).toEqual([[1, 'SUPERSEDED', false], [2, 'SUPERSEDED', false], [3, 'DRAFT', true], [4, 'RESTORED', false]]);
  });

  it('publishing an item that is not live by a restore checks its other languages first, as Publish does', async () => {
    await prisma.organization.update({ where: { id: org }, data: { settings: { locales: ['en', 'de'], default_locale: 'en' } } });
    await call('POST', '/v2/admin/page-types/', { name: 'Offer', slug: 'offer', schema: { fields: [{ key: 'title', name: 'Title', type: 'short_text' }, { key: 'headline', name: 'Headline', type: 'short_text', required: true }] } });
    await call('POST', '/v2/pages/', { page_type: 'offer', slug: 'spring', status: 'draft', fields: { title: 'Spring', headline: 'One' } });
    await call('PATCH', '/v2/pages/offer/spring/', { status: 'draft', fields: { headline: 'Two' } });
    // German has no headline: as a draft that is allowed
    expect((await call('PATCH', '/v2/pages/offer/spring/', { locale: 'de', status: 'draft', fields: { title: 'Frühling' } })).statusCode).toBe(202);
    const id = await pageId('spring');
    add.mockClear();
    const refused = await call('POST', `/v2/content/page/${id}/versions/1/restore/`, { restore_as: 'published' });
    expect(refused.statusCode, refused.body).toBe(422);
    expect(refused.json()).toMatchObject({ code: 'CONTENT_INVALID', details: { problems: [expect.objectContaining({ path: 'headline', locale: 'de' })] } });
    expect((await prisma.page.findUniqueOrThrow({ where: { id } })).status).toBe('DRAFT');
    expect(await prisma.pageVersion.count({ where: { pageId: id } })).toBe(3);
    expect(events()).toEqual([]);
    // A draft restore is not a publish, and passes
    expect((await call('POST', `/v2/content/page/${id}/versions/1/restore/`, { restore_as: 'draft' })).statusCode).toBe(202);
    // With German complete, the restore that publishes goes through. (English's own newest version is not
    // what goes live, so it is not what is checked: the restored one is.)
    await call('PATCH', '/v2/pages/offer/spring/', { locale: 'de', status: 'draft', fields: { headline: 'Eins' } });
    expect((await call('POST', `/v2/content/page/${id}/versions/1/restore/`, { restore_as: 'published' })).statusCode).toBe(202);
    expect((await prisma.page.findUniqueOrThrow({ where: { id } })).status).toBe('PUBLISHED');
  });
});
