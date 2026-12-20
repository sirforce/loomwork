/**
 * The draft that waits over a live item: lists say it is there, and it can be discarded without deleting anything.
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../../src/app.js';
import { prisma } from '../../src/shared/database/client.js';
import { getAuditWriter } from '../../src/shared/audit/writer.js';
import { localizationService } from '../../src/modules/localization/localization.service.js';
import { createAccessFixture, type AccessFixture, type PersonName } from './fixtures.js';

describe('discarding a draft over a live item (database)', () => {
  let app: FastifyInstance;
  let fx: AccessFixture;
  let key: Record<string, string>;
  let org: string;
  type Res = Awaited<ReturnType<FastifyInstance['inject']>>;
  const call = (method: 'GET' | 'POST' | 'PATCH', url: string, payload?: unknown, headers: Record<string, string> | null = key): Promise<Res> =>
    app.inject({ method, url, ...(headers && { headers }), ...(payload !== undefined && { payload: payload as object }) });
  const pageId = async () => (await prisma.page.findFirstOrThrow({ where: { organizationId: org, slug: 'guide' } })).id;
  const discard = async (headers: Record<string, string> | null = key, body: object = {}) => call('POST', `/v2/content/page/${await pageId()}/draft/discard/`, body, headers);
  const live = async () => (await call('GET', '/v2/pages/*/guide/', undefined, fx.bearer(fx.env.aDev.read))).json().data;
  const editor = async () => (await call('GET', '/v2/pages/*/guide/?preview=1')).json().data;

  beforeAll(async () => {
    app = await buildApp({ logger: false });
    await app.ready();
  });
  afterAll(async () => app.close());
  beforeEach(async () => {
    fx = await createAccessFixture();
    key = fx.bearer(fx.env.aDev.write);
    org = fx.env.aDev.id;
    await call('POST', '/v2/pages/', { page_type: null, slug: 'guide', status: 'published', fields: { title: 'Guide', body: 'Live text', related: ['/v2/pages/*/other/'] } });
  });

  it('an editor\'s list says which live items have a draft waiting', async () => {
    await call('POST', '/v2/pages/', { page_type: null, slug: 'plain', status: 'published', fields: { title: 'Plain' } });
    await call('PATCH', '/v2/pages/*/guide/', { status: 'draft', fields: { related: [] } });
    const rows = (await call('GET', '/v2/pages/*/?preview=1')).json().data as Array<{ slug: string; has_unpublished_changes: boolean }>;
    expect(Object.fromEntries(rows.map((r) => [r.slug, r.has_unpublished_changes]))).toEqual({ guide: true, plain: false });
    // A site's list says nothing of drafts
    expect((await call('GET', '/v2/pages/*/', undefined, fx.bearer(fx.env.aDev.read))).body).not.toContain('has_unpublished_changes');
    // Posts too
    await prisma.author.create({ data: { organizationId: org, slug: 'ada', firstName: 'A', lastName: 'L', email: 'a@example.com' } });
    await call('POST', '/v2/posts/', { slug: 'hello', title: 'Hello', body: 'Live', status: 'published', author: 'ada' });
    await call('PATCH', '/v2/posts/hello/', { status: 'draft', body: 'Changed' });
    expect((await call('GET', '/v2/posts/?preview=1')).json().data[0]).toMatchObject({ slug: 'hello', has_unpublished_changes: true });
  });

  it('opening an item is not a change: a draft save of exactly what is live records nothing', async () => {
    // What the editor sends three seconds after a page was opened and nothing was typed
    const same = await call('PATCH', '/v2/pages/*/guide/', { status: 'draft', fields: { title: 'Guide', body: 'Live text', related: ['/v2/pages/*/other/'] }, seo: {}, base_version: 1 });
    expect(same.statusCode).toBe(202);
    expect(same.json().version).toBe(1);
    expect(await editor()).toMatchObject({ has_unpublished_changes: false, version: 1, status: 'published' });
    expect(await prisma.pageVersion.count({ where: { pageId: await pageId() } })).toBe(1);
    // The same for a post and a collection item
    await prisma.author.create({ data: { organizationId: org, slug: 'ada', firstName: 'A', lastName: 'L', email: 'a@example.com' } });
    await call('POST', '/v2/posts/', { slug: 'hello', title: 'Hello', body: '<p>Live <a href="https://example.com">link</a></p>', summary: 'S', status: 'published', author: 'ada' });
    await call('PATCH', '/v2/posts/hello/', { status: 'draft', title: 'Hello', body: '<p>Live <a href="https://example.com">link</a></p>', summary: 'S', author: 'ada', categories: [], tags: [], seo: {} });
    expect((await call('GET', '/v2/posts/hello/?preview=1')).json().data).toMatchObject({ has_unpublished_changes: false, version: 1 });
    await call('POST', '/v2/admin/collections/', { key: 'faq', name: 'FAQ', schema: { fields: [{ key: 'answer', name: 'Answer', type: 'long_text' }] } });
    await call('POST', '/v2/content/', { key: 'faq', status: 'published', fields: { answer: 'Live' } });
    await call('PATCH', '/v2/content/faq/1/', { status: 'draft', fields: { answer: 'Live' }, seo: {} });
    expect((await call('GET', '/v2/content/faq/?preview=1')).json().data.faq[0].meta).toMatchObject({ has_unpublished_changes: false, version: 1 });
    // A real change still waits as a draft
    await call('PATCH', '/v2/pages/*/guide/', { status: 'draft', fields: { body: 'Changed' } });
    expect(await editor()).toMatchObject({ has_unpublished_changes: true, version: 2 });
  });

  it('discarding makes the live text the newest version again, and keeps the draft in the history', async () => {
    await call('PATCH', '/v2/pages/*/guide/', { status: 'draft', fields: { related: [], body: 'Draft text' } }, fx.as('aEditor', 'aDev')!);
    expect(await editor()).toMatchObject({ has_unpublished_changes: true, version: 2, fields: { body: 'Draft text', related: [] } });
    expect((await live()).fields.body).toBe('Live text');

    const res = await discard(fx.as('aEditor', 'aDev')!);
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json().data.discarded).toEqual([{ locale: 'en', version: 3, discarded_version: 2, changed_fields: expect.arrayContaining(['body', 'related']) }]);
    const after = await editor();
    expect(after).toMatchObject({ has_unpublished_changes: false, status: 'published', version: 3, fields: { title: 'Guide', body: 'Live text', related: ['/v2/pages/*/other/'] }, version_saved_by: { type: 'person', name: fx.people.aEditor.email } });
    expect((await live()).fields).toEqual(after.fields);
    // Nothing was deleted: three versions, the discarded draft among them, one of them published
    const versions = await prisma.pageVersion.findMany({ where: { pageId: await pageId() }, orderBy: { versionNumber: 'asc' } });
    expect(versions.map((v) => [v.versionNumber, v.status, v.isDraft])).toEqual([[1, 'SUPERSEDED', false], [2, 'DRAFT', true], [3, 'PUBLISHED', false]]);
    expect((versions[1]!.fields as { body: string }).body).toBe('Draft text');
    expect(versions[2]!.changeSummary).toMatch(/Draft discarded \(version 2\)/);
    // A second time there is nothing to discard
    const again = await discard();
    expect(again.statusCode).toBe(409);
    expect(again.json().code).toBe('NO_DRAFT');
  });

  it('an editor that still holds the discarded draft is told its save is stale', async () => {
    await call('PATCH', '/v2/pages/*/guide/', { status: 'draft', fields: { body: 'Draft text' } });
    await discard();
    const late = await call('PATCH', '/v2/pages/*/guide/', { status: 'draft', fields: { body: 'More' }, base_version: 2 });
    expect(late.statusCode).toBe(409);
    expect(late.json().code).toBe('STALE_DRAFT');
  });

  it('an item that is not live has no live version to go back to', async () => {
    await call('POST', '/v2/pages/', { page_type: null, slug: 'new', status: 'draft', fields: { title: 'New' } });
    const id = (await prisma.page.findFirstOrThrow({ where: { organizationId: org, slug: 'new' } })).id;
    const res = await call('POST', `/v2/content/page/${id}/draft/discard/`, {});
    expect(res.statusCode).toBe(409);
    expect(res.json().code).toBe('NOT_PUBLISHED');
  });

  it('each language on its own: only those with a draft waiting, or the one named; a translation never live is left alone', async () => {
    await localizationService.addLocale(org, 'de');
    await localizationService.addLocale(org, 'fr');
    await call('PATCH', '/v2/pages/*/guide/', { locale: 'de', status: 'published', fields: { title: 'Leitfaden', body: 'Live' } });
    await call('PATCH', '/v2/pages/*/guide/', { locale: 'de', status: 'draft', fields: { body: 'Entwurf' } });
    await call('PATCH', '/v2/pages/*/guide/', { status: 'draft', fields: { body: 'Draft' } });
    await call('PATCH', '/v2/pages/*/guide/', { locale: 'fr', status: 'draft', fields: { title: 'Guide', body: 'Brouillon' } });
    const one = await discard(key, { locale: 'de' });
    expect(one.json().data.discarded.map((d: { locale: string }) => d.locale)).toEqual(['de']);
    expect((await call('GET', '/v2/pages/*/guide/?preview=1&locale=de')).json().data.fields.body).toBe('Live');
    expect((await editor()).fields.body).toBe('Draft');
    const rest = await discard();
    expect(rest.json().data.discarded.map((d: { locale: string }) => d.locale)).toEqual(['en']);
    // The French draft was never live: it is still there
    expect((await call('GET', '/v2/pages/*/guide/?preview=1&locale=fr')).json().data.fields.body).toBe('Brouillon');
    expect((await discard(key, { locale: 'x y' })).statusCode).toBe(422);
  });

  it('works for posts and collection items', async () => {
    await prisma.author.create({ data: { organizationId: org, slug: 'ada', firstName: 'A', lastName: 'L', email: 'a@example.com' } });
    await call('POST', '/v2/posts/', { slug: 'hello', title: 'Hello', body: 'Live', summary: 'S', status: 'published', author: 'ada' });
    await call('PATCH', '/v2/posts/hello/', { status: 'draft', body: 'Changed', title: 'Changed title' });
    const post = await prisma.post.findFirstOrThrow({ where: { organizationId: org, slug: 'hello' } });
    const p = await call('POST', `/v2/content/post/${post.id}/draft/discard/`, {});
    expect(p.statusCode, p.body).toBe(200);
    expect(p.json().data.discarded[0].changed_fields.sort()).toEqual(['body', 'title']);
    expect((await call('GET', '/v2/posts/hello/?preview=1')).json().data).toMatchObject({ title: 'Hello', body: 'Live', summary: 'S', has_unpublished_changes: false });

    await call('POST', '/v2/admin/collections/', { key: 'faq', name: 'FAQ', schema: { fields: [{ key: 'answer', name: 'Answer', type: 'long_text' }] } });
    await call('POST', '/v2/content/', { key: 'faq', status: 'published', fields: { answer: 'Live' } });
    await call('PATCH', '/v2/content/faq/1/', { status: 'draft', fields: { answer: 'Changed' } });
    const item = await prisma.collectionItem.findFirstOrThrow({ where: { organizationId: org, numericId: 1 } });
    expect((await call('POST', `/v2/content/collection_item/${item.id}/draft/discard/`, {})).statusCode).toBe(200);
    expect((await call('GET', '/v2/content/faq/?preview=1')).json().data.faq[0]).toMatchObject({ answer: 'Live', meta: { has_unpublished_changes: false } });
  });

  it('who may: Editors and above of this environment; it is audited without any text', async () => {
    await call('PATCH', '/v2/pages/*/guide/', { status: 'draft', fields: { body: 'Secret draft words' } });
    const expected: Record<string, number> = { aViewer: 403, bOwner: 403, demoVisitor: 403 };
    for (const [who, status] of Object.entries(expected)) {
      expect((await discard(fx.as(who as PersonName, 'aDev') ?? fx.replay(who as PersonName, 'bDev', 'aDev'))).statusCode, who).toBe(status);
    }
    expect((await discard(null)).statusCode).toBe(401);
    expect((await discard(fx.bearer(fx.env.aDev.read))).statusCode).toBe(403);
    for (const other of [fx.bearer(fx.env.bDev.write), fx.bearer(fx.env.aProd.write)]) expect((await discard(other)).statusCode).toBe(404);
    expect((await editor()).fields.body).toBe('Secret draft words');
    expect((await discard(fx.as('aAdmin', 'aDev')!)).statusCode).toBe(200);
    await getAuditWriter().flush();
    const events = await prisma.auditEvent.findMany({ where: { organizationId: org, action: 'content.draft.discarded' } });
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ actorLabel: fx.people.aAdmin.email, resourceType: 'page', resourceId: await pageId(), outcome: 'success' });
    expect(events[0]!.metadata).toMatchObject({ locales: ['en'], changed_fields: ['body'] });
    expect(JSON.stringify(events)).not.toContain('Secret draft words');
  });
});
