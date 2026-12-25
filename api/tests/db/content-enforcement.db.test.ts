/**
 * Spec 079, 4.5: a field its type does not have is refused on every save; content that does not fit its type is
 * refused wherever it would go live. A refusal names every problem and changes nothing.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../../src/app.js';
import { prisma } from '../../src/shared/database/client.js';
import { bulkService, setBulkEnqueue } from '../../src/modules/bulk/bulk.service.js';
import { SchedulingService } from '../../src/modules/scheduling/scheduling.service.js';
import { getAuditWriter } from '../../src/shared/audit/writer.js';
import { importPackage } from '../../src/modules/transfer/import.service.js';
import { exportPackage } from '../../src/modules/transfer/export.service.js';
import { createAccessFixture, type AccessFixture } from './fixtures.js';

const FIELDS = [
  { key: 'headline', name: 'Headline', type: 'short_text', required: true },
  { key: 'price', type: 'number', max: 10 },
  { key: 'rows', type: 'repeater', fields: [{ key: 'label', type: 'short_text', required: true }] },
];

describe('content that does not fit its type is refused (database)', () => {
  let app: FastifyInstance;
  let fx: AccessFixture;
  let org: string;
  beforeAll(async () => { app = await buildApp({ logger: false }); await app.ready(); });
  afterAll(async () => app.close());
  beforeEach(async () => {
    setBulkEnqueue(async () => undefined);
    fx = await createAccessFixture();
    org = fx.env.aDev.id;
    await prisma.pageType.create({ data: { organizationId: org, slug: 'offer', name: 'Offer', schema: { fields: FIELDS } } });
    await prisma.collection.create({ data: { organizationId: org, key: 'faq', name: 'FAQ', schema: { fields: [{ key: 'question', name: 'Question', type: 'short_text', required: true }] } } });
  });

  const call = async (method: 'POST' | 'PATCH' | 'PUT' | 'GET', url: string, payload?: object) => {
    const res = await app.inject({ method, url, headers: fx.bearer(fx.env.aDev.write), ...(payload && { payload }) });
    return { status: res.statusCode, body: res.body ? res.json() : null, text: res.body };
  };
  const create = (slug: string, fields: object, status = 'draft') => call('POST', '/v2/pages/', { page_type: 'offer', slug, status, fields: { title: slug, ...fields } });
  const save = (slug: string, body: object) => call('PATCH', `/v2/pages/offer/${slug}/`, body);
  const row = (slug: string) => prisma.page.findFirst({ where: { organizationId: org, slug, deletedAt: null }, include: { versions: { orderBy: { versionNumber: 'asc' } } } });
  const problems = (r: { body: any }) => r.body.details.problems.map((p: { path: string; code: string }) => `${p.path}: ${p.code}`);

  it('a draft may be incomplete, but not hold a field its type does not have', async () => {
    expect((await create('a', { price: 99 })).status).toBe(202);
    const refused = await save('a', { status: 'draft', fields: { colour: 'vermilion', rows: [{ label: 'x', size: 1 }] } });
    expect(refused.status).toBe(422);
    expect(refused.body).toMatchObject({ code: 'CONTENT_INVALID', message: expect.stringContaining('colour') });
    expect(problems(refused)).toEqual(['rows[0].size: unknown_field', 'colour: unknown_field']);
    expect(refused.text).not.toContain('vermilion');
    expect((await row('a'))!.versions).toHaveLength(1);
    expect((await create('b', { colour: 'red' })).status).toBe(422);
    expect(await row('b')).toBeNull();
    const item = await call('POST', '/v2/content/', { key: 'faq', status: 'draft', fields: { answer: 'x' } });
    expect(item.status).toBe(422);
    expect(await prisma.collectionItem.count({ where: { organizationId: org } })).toBe(0);
  });

  it('publishing tells everything that is wrong at once, and changes nothing', async () => {
    const made = await create('a', { price: 99, rows: [{}] }, 'published');
    expect(made.status).toBe(422);
    expect(problems(made)).toEqual(['headline: required', 'price: above_max', 'rows[0].label: required']);
    expect(made.body.message).toContain('Headline is required');
    expect(await row('a')).toBeNull();

    await create('a', { price: 99 });
    expect((await save('a', { status: 'published' })).status).toBe(422);
    expect(await row('a')).toMatchObject({ status: 'DRAFT', versions: [{ isDraft: true }] });
    expect((await save('a', { status: 'published', fields: { headline: 'H', price: 5 } })).status).toBe(202);
    expect(await row('a')).toMatchObject({ status: 'PUBLISHED' });
    // A change to a live page without a status goes live too; a draft over it does not
    expect((await save('a', { fields: { headline: '' } })).status).toBe(422);
    expect((await save('a', { status: 'draft', fields: { headline: '' } })).status).toBe(202);
    expect((await save('a', { status: 'published' })).status).toBe(422);
  });

  it('collection items, by PATCH and PUT', async () => {
    expect((await call('POST', '/v2/content/', { key: 'faq', status: 'published', fields: {} })).status).toBe(422);
    expect((await call('POST', '/v2/content/', { key: 'faq', status: 'published', fields: { question: 'Q' } })).status).toBe(202);
    const { numericId } = await prisma.collectionItem.findFirstOrThrow({ where: { organizationId: org } });
    expect((await call('PUT', `/v2/content/faq/${numericId}/`, { status: 'published', fields: {} })).status).toBe(422);
    expect((await call('PATCH', `/v2/content/faq/${numericId}/`, { status: 'draft', fields: { x: 1 } })).status).toBe(422);
    expect(await prisma.collectionItemVersion.count()).toBe(1);
  });

  it('every language of a save is checked before any is written', async () => {
    await prisma.organization.update({ where: { id: org }, data: { settings: { locales: ['en', 'nl'], default_locale: 'en' } } });
    await create('a', { headline: 'H' });
    const res = await save('a', { status: 'published', fields: { en: { headline: 'New' }, nl: { price: 1 } } });
    expect(res.status, res.text).toBe(422);
    expect(res.body.details.problems).toEqual([{ locale: 'nl', path: 'headline', code: 'required', message: 'Headline is required' }]);
    expect((await row('a'))!.versions).toHaveLength(1);
  });

  it('what was stored before a field left the type does not lock the item', async () => {
    await create('a', { headline: 'H', price: 5 });
    await prisma.pageType.updateMany({ where: { organizationId: org }, data: { schema: { fields: FIELDS.filter((f) => f.key !== 'price') } } });
    // The editor sends back every field it read
    expect((await save('a', { status: 'published', fields: { title: 'a', headline: 'New', price: 5 } })).status).toBe(202);
    expect((await save('a', { status: 'draft', fields: { price: 6 } })).status).toBe(422);
    const { id } = (await row('a'))!;
    expect((await call('POST', '/v2/bulk/', { operation: 'duplicate', content_type: 'page', content_ids: [id] })).status).toBe(202);
    const op = await prisma.bulkOperation.findFirstOrThrow({ where: { organizationId: org } });
    await bulkService.run(op.id);
    expect(await row('a-copy')).toMatchObject({ status: 'DRAFT' });
  });

  it('live content is left alone until it is next published: access, unpublishing', async () => {
    await create('a', { headline: 'H' }, 'published');
    await prisma.pageVersion.updateMany({ where: { page: { slug: 'a' } }, data: { fields: { price: 99 } } });
    expect((await save('a', { access: { mode: 'public' } })).status).toBe(202);
    expect((await save('a', { status: 'published' })).status).toBe(202); // nothing changes: already so
    expect((await save('a', { status: 'draft' })).status).toBe(202);
    expect((await save('a', { status: 'published' })).status).toBe(422);
  });

  it('a page without a type takes any fields', async () => {
    expect((await call('POST', '/v2/pages/', { page_type: null, slug: 'free', status: 'published', fields: { anything: 1 } })).status).toBe(202);
  });

  it('bulk publish refuses that item, says why, and no language of it goes live', async () => {
    await create('good', { headline: 'H' });
    await create('bad', { headline: 'H' });
    const bad = (await row('bad'))!;
    await prisma.pageVersion.create({ data: { pageId: bad.id, locale: 'nl', title: 'x', fields: { price: 1 } } });
    await call('POST', '/v2/bulk/', { operation: 'publish', content_type: 'page', content_ids: [(await row('good'))!.id, bad.id] });
    const op = await prisma.bulkOperation.findFirstOrThrow({ where: { organizationId: org } });
    await bulkService.run(op.id);
    const { results } = await prisma.bulkOperation.findFirstOrThrow({ where: { id: op.id } });
    expect(results).toMatchObject([{ status: 'success' }, { status: 'failed', error: expect.stringContaining('Headline is required') }]);
    expect(await row('good')).toMatchObject({ status: 'PUBLISHED' });
    expect(await row('bad')).toMatchObject({ status: 'DRAFT', versions: [{ isDraft: true }, { isDraft: true }] });
  });

  it('a schedule that comes due is ended with the reason, on itself and in the audit log', async () => {
    await create('a', {});
    const { id } = (await row('a'))!;
    await prisma.contentSchedule.create({ data: { organizationId: org, contentType: 'PAGE', contentId: id, scheduleType: 'ONE_TIME', status: 'PENDING', publishAt: new Date(Date.now() - 1000), nextExecutionAt: new Date(Date.now() - 1000), timezone: 'UTC' } as never });
    await new SchedulingService().processPendingSchedules();
    await getAuditWriter().flush();
    expect(await row('a')).toMatchObject({ status: 'DRAFT' });
    // (Spec 083: `FAILED`, with why, where it used to be `CANCELLED` and only the audit log knew)
    expect(await prisma.contentSchedule.findFirstOrThrow({ where: { contentId: id } })).toMatchObject({ status: 'FAILED', failure: { reason: 'content_invalid', message: expect.stringContaining('Headline is required') } });
    const event = await prisma.auditEvent.findFirstOrThrow({ where: { action: 'content.schedule.failed' } });
    expect(event.metadata).toMatchObject({ reason: 'content_invalid', message: expect.stringContaining('Headline is required') });
  });

  describe('a schedule for something never published', () => {
    const due = async (contentType: 'PAGE' | 'POST' | 'COLLECTION_ITEM', contentId: string) => {
      const at = new Date(Date.now() - 1000);
      await prisma.contentSchedule.create({ data: { organizationId: org, contentType, contentId, scheduleType: 'ONE_TIME', status: 'PENDING', publishAt: at, nextExecutionAt: at, timezone: 'UTC' } });
      return new SchedulingService().processPendingSchedules();
    };
    const visit = async (path: string) => app.inject({ method: 'GET', url: `${path}?auth_token=${fx.env.aDev.read}` });

    it('puts it live for visitors: a page in every language, a post, a collection item', async () => {
      await prisma.organization.update({ where: { id: org }, data: { settings: { locales: ['en', 'nl'], default_locale: 'en' } } });
      await create('a', { headline: 'Hello' });
      await save('a', { status: 'draft', locale: 'nl', fields: { title: 'a', headline: 'Hallo' } });
      expect(await due('PAGE', (await row('a'))!.id)).toMatchObject({ published: 1, failed: 0 });
      expect((await visit('/v2/pages/offer/a/')).json().data.fields.headline).toBe('Hello');
      expect((await row('a'))!.versions.filter((v) => !v.isDraft).map((v) => v.locale).sort()).toEqual(['en', 'nl']);

      const author = await prisma.author.create({ data: { organizationId: org, slug: 'ada', firstName: 'A', lastName: 'L', email: 'a@example.com' } });
      expect((await call('POST', '/v2/posts/', { slug: 'p', title: 'News', body: 'Text', status: 'draft', author: author.slug })).status).toBeLessThan(300);
      expect(await due('POST', (await prisma.post.findFirstOrThrow({ where: { organizationId: org, slug: 'p' } })).id)).toMatchObject({ published: 1, failed: 0 });
      expect((await visit('/v2/posts/p/')).json().data.title).toBe('News');

      await call('POST', '/v2/content/', { key: 'faq', status: 'draft', fields: { question: 'Q' } });
      expect(await due('COLLECTION_ITEM', (await prisma.collectionItem.findFirstOrThrow({ where: { organizationId: org } })).id)).toMatchObject({ published: 1, failed: 0 });
      expect((await visit('/v2/content/faq/')).json().data.faq).toMatchObject([{ question: 'Q' }]);
    });

    // Spec 083 (step 2, the default for its question 2): a schedule does what Publish would do at that moment.
    // Until then a draft over text that was published before stayed a draft, and the schedule changed nothing.
    it('publishes a draft that waits over text that was published before', async () => {
      await create('a', { headline: 'Live' }, 'published');
      await save('a', { status: 'draft', fields: { headline: 'Waiting' } });
      await due('PAGE', (await row('a'))!.id);
      expect((await visit('/v2/pages/offer/a/')).json().data.fields.headline).toBe('Waiting');
    });

    it('does not publish a waiting draft that does not fit its type: the site stays as it is, and the schedule says why', async () => {
      await create('a', { headline: 'Live' }, 'published');
      await save('a', { status: 'draft', fields: { headline: '' } });
      const { id } = (await row('a'))!;
      expect(await due('PAGE', id)).toMatchObject({ published: 0, failed: 1 });
      expect((await visit('/v2/pages/offer/a/')).json().data.fields.headline).toBe('Live');
      expect(await prisma.contentSchedule.findFirstOrThrow({ where: { contentId: id } })).toMatchObject({ status: 'FAILED', failure: { reason: 'content_invalid' } });
    });
  });

  it('restoring an old version as published is checked; as a draft it is not', async () => {
    await create('a', {});
    await save('a', { status: 'published', fields: { headline: 'H' } });
    const { id } = (await row('a'))!;
    const restore = (restore_as: string) => call('POST', `/v2/content/page/${id}/versions/1/restore/`, { restore_as });
    expect((await restore('published')).status).toBe(422);
    expect((await row('a'))!.versions).toHaveLength(2);
    expect((await restore('draft')).status).toBeLessThan(300);
  });

  describe('packages', () => {
    const broken = async () => {
      await create('a', { headline: 'H' }, 'published');
      await create('waiting', {});
      const pkg = await exportPackage(org, { includeMedia: 'reference' });
      const page = pkg.pages.find((p) => p.slug === 'a')!;
      page.versions.forEach((v) => { v.fields = { price: 99, left_over: 1 }; });
      // Changed by hand, so without the checksums of the original
      const { manifest: _checksums, ...rest } = pkg;
      return { ...rest, version: 1 as const };
    };

    it('an import that would put it live is refused whole; a preview lists it', async () => {
      const pkg = await broken();
      const target = fx.env.bDev.id;
      const before = await prisma.page.count({ where: { organizationId: target } });
      const preview = await importPackage(target, pkg, { mode: 'merge', dryRun: true, checkContent: true });
      expect(preview.warnings.join('\n')).toMatch(/offer\/a.*Headline is required/);
      await expect(importPackage(target, pkg, { mode: 'merge', checkContent: true })).rejects.toMatchObject({ status: 422, code: 'CONTENT_INVALID', details: { problems: [{ item: 'page offer/a', path: 'headline' }, { item: 'page offer/a', path: 'price' }] } });
      expect(await prisma.page.count({ where: { organizationId: target } })).toBe(before);
    });

    it('putting back a backup is not refused', async () => {
      await importPackage(fx.env.bDev.id, await broken(), { mode: 'merge' });
      expect(await prisma.page.findFirst({ where: { organizationId: fx.env.bDev.id, slug: 'a' } })).toMatchObject({ status: 'PUBLISHED' });
    });

    it('the import route checks', async () => {
      const pkg = await broken();
      const send = (body: object) => app.inject({ method: 'POST', url: '/v2/admin/import/', headers: fx.bearer(fx.env.bDev.write), payload: { package: pkg, mode: 'merge', ...body } });
      const res = await send({});
      expect(res.statusCode, res.body).toBe(422);
      expect(res.json().code).toBe('CONTENT_INVALID');
      expect((await send({ allow_invalid: true })).statusCode).toBe(200);
    });
  });
});
