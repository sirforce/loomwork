/**
 * Spec 079, step 2 (first part): what does not fit its page type or collection. Told, not enforced: saving and
 * publishing are as they were.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../../src/app.js';
import { prisma } from '../../src/shared/database/client.js';
import { resetStorageDriver } from '../../src/shared/storage/index.js';
import { importPackage } from '../../src/modules/transfer/import.service.js';
import type { LoomworkPackage } from '../../src/modules/transfer/package.types.js';
import { contentReport } from '../../src/modules/content-model/validate.js';
import { createAccessFixture, createOrganization, memoryStorage, type AccessFixture } from './fixtures.js';

const REPORT = '/v2/admin/content-model/report/';
const FIELDS = [
  { key: 'headline', name: 'Headline', type: 'short_text', required: true },
  { key: 'price', type: 'number', max: 10 },
  { key: 'next', type: 'reference', reference_type: 'page', page_type: 'offer' },
  { key: 'faqs', type: 'reference', reference_type: 'collection', collection_key: 'faq', multiple: true },
];

describe('content checked against its type (database)', () => {
  let app: FastifyInstance;
  let fx: AccessFixture;
  let org: string;
  let typeId: string;
  let faqId: string;

  beforeAll(async () => {
    app = await buildApp({ logger: false });
    await app.ready();
  });
  afterAll(async () => app.close());
  beforeEach(async () => {
    fx = await createAccessFixture();
    org = fx.env.aDev.id;
    typeId = (await prisma.pageType.create({ data: { organizationId: org, slug: 'offer', name: 'Offer', schema: { fields: FIELDS } } })).id;
    faqId = (await prisma.collection.create({ data: { organizationId: org, key: 'faq', name: 'FAQ', schema: { fields: [{ key: 'question', type: 'short_text', required: true }] } } })).id;
  });

  type Version = { fields: object; locale?: string; isDraft?: boolean };
  const page = (slug: string, versions: Version[], status: 'DRAFT' | 'PUBLISHED' | 'SCHEDULED' = 'PUBLISHED', more: object = {}) =>
    prisma.page.create({
      data: {
        organizationId: org, slug, pageTypeId: typeId, status, ...more,
        versions: { create: versions.map((v, i) => ({ title: slug, fields: v.fields, locale: v.locale ?? 'en', versionNumber: i + 1, isDraft: v.isDraft ?? false })) },
      },
    });
  const item = (numericId: number, fields: object, more: object = {}) =>
    prisma.collectionItem.create({ data: { organizationId: org, collectionId: faqId, numericId, status: 'PUBLISHED', ...more, versions: { create: { fields: fields as never, isDraft: false } } } });
  const get = async (query = '', key = fx.env.aDev.write) => {
    const res = await app.inject({ method: 'GET', url: `${REPORT}${query}`, headers: fx.bearer(key) });
    return { status: res.statusCode, body: res.json(), text: res.body };
  };
  const validate = async (type: string, id: string, payload: object = {}) => {
    const res = await app.inject({ method: 'POST', url: `/v2/content/${type}/${id}/validate/`, headers: fx.bearer(fx.env.aDev.write), payload });
    return { status: res.statusCode, body: res.json(), text: res.body };
  };
  const mine = (body: { data: Array<{ slug?: string }> }) => body.data.map((d) => d.slug);

  it('lists live items that would be refused, with every problem by path', async () => {
    await page('good', [{ fields: { title: 'Good', headline: 'H', price: 3 } }]);
    const bad = await page('bad', [{ fields: { price: 20, colour: 'vermilion' } }]);
    await item(901, {});
    const { status, body, text } = await get('?page_type=offer');
    expect(status, text).toBe(200);
    expect(body.data).toEqual([
      {
        type: 'page', id: bad.id, page_type: 'offer', slug: 'bad', title: 'bad', status: 'published', locale: 'en', problem_count: 3,
        problems: [
          { path: 'headline', code: 'required', message: 'Headline is required' },
          { path: 'price', code: 'above_max', message: 'price is above 10' },
          { path: 'colour', code: 'unknown_field', message: 'colour is not a field here' },
        ],
      },
    ]);
    expect(body.summary).toEqual({ checked: 2, refused: 1, by_problem: { required: 1, above_max: 1, unknown_field: 1 } });
    expect(text).not.toContain('vermilion');
    const items = (await get('?collection=faq')).body;
    expect(items.data).toMatchObject([{ type: 'collection_item', collection: 'faq', item: 901, problems: [{ path: 'question', code: 'required' }] }]);
  });

  it('checks the newest version of each language: what Publish would put live', async () => {
    await page('waiting', [{ fields: { headline: 'H' } }, { fields: {}, isDraft: true }]);
    await page('mended', [{ fields: {} }, { fields: { headline: 'H' }, isDraft: true }]);
    await page('half', [{ fields: { headline: 'H' } }, { fields: {}, locale: 'nl' }]);
    const { body } = await get('?page_type=offer');
    expect(body.data.map((d: { slug: string; locale: string }) => `${d.slug} ${d.locale}`)).toEqual(['half nl', 'waiting en']);
  });

  it('covers live and scheduled items; drafts when asked; never the trash or pages without a type', async () => {
    await page('live', [{ fields: {} }]);
    await page('soon', [{ fields: {} }], 'SCHEDULED');
    await page('draft', [{ fields: {} }], 'DRAFT');
    await page('gone', [{ fields: {} }], 'PUBLISHED', { deletedAt: new Date() });
    await page('single', [{ fields: { anything: 1 } }], 'PUBLISHED', { pageTypeId: null });
    expect(mine((await get('?page_type=offer')).body)).toEqual(['live', 'soon']);
    expect(mine((await get('?page_type=offer&status=draft')).body)).toEqual(['draft']);
    expect(mine((await get('?page_type=offer&status=all')).body)).toEqual(['draft', 'live', 'soon']);
    expect((await get('?status=nope')).status).toBe(400);
  });

  it('finds references to what is missing, in the trash, in another environment or of another kind', async () => {
    await item(901, { question: 'Q' });
    await item(902, { question: 'Q' }, { deletedAt: new Date() });
    await page('target', [{ fields: { headline: 'H' } }], 'DRAFT');
    await prisma.page.create({ data: { organizationId: fx.env.aProd.id, slug: 'elsewhere', status: 'PUBLISHED' } });
    await prisma.page.create({ data: { organizationId: org, slug: 'untyped', status: 'PUBLISHED' } });
    const at = async (fields: object) => {
      const p = await page(`p${Math.random().toString(36).slice(2)}`, [{ fields: { headline: 'H', ...fields } }]);
      return (await validate('page', p.id)).body.data.problems.map((x: { path: string; code: string }) => `${x.path}: ${x.code}`);
    };
    expect(await at({ next: '/v2/pages/offer/target/', faqs: [901] })).toEqual([]);
    expect(await at({ next: '/v2/pages/offer/nothing/' })).toEqual(['next: missing_target']);
    expect(await at({ next: '/v2/pages/offer/elsewhere/' })).toEqual(['next: missing_target']);
    expect(await at({ next: '/v2/pages/*/untyped/' })).toEqual(['next: wrong_target']);
    expect(await at({ faqs: [901, 902, 903] })).toEqual(['faqs[1]: missing_target', 'faqs[2]: missing_target']);
  });

  it('pages through the findings and keeps the totals', async () => {
    for (const n of [1, 2, 3]) await page(`p${n}`, [{ fields: {} }]);
    const first = (await get('?page_type=offer&page_size=2')).body;
    expect(mine(first)).toEqual(['p1', 'p2']);
    expect(first.meta).toEqual({ count: 3, previous_page: null, next_page: 2 });
    const second = (await get('?page_type=offer&page_size=2&page=2')).body;
    expect(mine(second)).toEqual(['p3']);
    expect(second.summary.refused).toBe(3);
  });

  it('looks at more items than one batch', async () => {
    await prisma.page.createMany({ data: Array.from({ length: 450 }, (_, i) => ({ id: `bulk${i}`, organizationId: org, slug: `bulk-${i}`, pageTypeId: typeId, status: 'PUBLISHED' as const })) });
    await prisma.pageVersion.createMany({ data: Array.from({ length: 450 }, (_, i) => ({ pageId: `bulk${i}`, title: 'x', fields: i % 2 ? {} : { headline: 'H' }, isDraft: false })) });
    expect((await contentReport(org, { page_type: 'offer' })).summary).toMatchObject({ checked: 450, refused: 225 });
  });

  it('checks one item, or a change to it before it is saved, and saves nothing', async () => {
    const p = await page('one', [{ fields: { headline: 'H' } }]);
    expect((await validate('page', p.id)).body.data).toEqual({ valid: true, locale: 'en', problems: [] });
    const changed = await validate('page', p.id, { fields: { headline: '', price: 99 } });
    expect(changed.body.data).toMatchObject({ valid: false, problems: [{ path: 'headline', code: 'required' }, { path: 'price', code: 'above_max' }] });
    expect(await prisma.pageVersion.count({ where: { pageId: p.id } })).toBe(1);
    expect((await validate('page', 'nope')).status).toBe(404);
    expect((await validate('post', p.id)).status).toBe(400);
    expect((await validate('page', p.id, { field: {} })).status).toBe(400);
  });

  it('enforces nothing yet: an incomplete page still publishes', async () => {
    const res = await app.inject({ method: 'POST', url: '/v2/pages/', headers: fx.bearer(fx.env.aDev.write), payload: { page_type: 'offer', slug: 'empty', status: 'published', fields: { title: 'Empty', price: 99 } } });
    expect(res.statusCode, res.body).toBeLessThan(300);
  });

  it('is for write keys, any role, of the environment itself', async () => {
    await page('bad', [{ fields: {} }]);
    expect((await get('', fx.env.aDev.read)).status).toBe(403);
    expect(mine((await get('?page_type=offer', fx.env.aProd.write)).body)).toEqual([]);
    const p = await prisma.page.findFirstOrThrow({ where: { slug: 'bad' } });
    const other = await app.inject({ method: 'POST', url: `/v2/content/page/${p.id}/validate/`, headers: fx.bearer(fx.env.bDev.write), payload: {} });
    expect(other.statusCode).toBe(404);
  });
});

const DIST = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../samples/dist');
const packs = fs.existsSync(DIST) ? fs.readdirSync(DIST).filter((f) => f.endsWith('.loomwork.json')).sort() : [];

describe.skipIf(packs.length === 0)('the sample packs fit their own types (database)', () => {
  beforeEach(() => resetStorageDriver(memoryStorage().driver));
  for (const file of packs) {
    it(file, { timeout: 180_000 }, async () => {
      const org = await createOrganization(file.replace('.loomwork.json', ''));
      await importPackage(org.id, JSON.parse(fs.readFileSync(path.join(DIST, file), 'utf8')) as LoomworkPackage);
      const report = await contentReport(org.id, { status: 'all', page_size: 100 });
      expect(report.summary.checked).toBeGreaterThan(0);
      expect(report.data.flatMap((d) => d.problems.map((p) => `${d.type} ${'slug' in d ? d.slug : `${d.collection}/${d.item}`} ${d.locale} ${p.path}: ${p.code}`))).toEqual([]);
    });
  }
});
