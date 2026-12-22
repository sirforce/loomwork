/**
 * References that an editor overwrote with copies of what they pointed at: how it happened, and putting them back.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../../src/app.js';
import { prisma } from '../../src/shared/database/client.js';
import { contentReport } from '../../src/modules/content-model/validate.js';
import { createAccessFixture, type AccessFixture } from './fixtures.js';

const events = vi.hoisted(() => [] as string[]);
vi.mock('../../src/modules/webhooks/content-events.js', async (original) => ({
  ...(await original<typeof import('../../src/modules/webhooks/content-events.js')>()),
  emitContentEvent: (_org: string, kind: string, _what: unknown, data: { slug?: string; id?: number }) => (events.push(`${kind} ${data.slug ?? data.id}`), Promise.resolve()),
}));

const URL_ = '/v2/admin/content-model/repair-references/';
const products = { key: 'coffees', type: 'reference', reference_type: 'collection', collection_key: 'products', multiple: true };
const SCHEMA = {
  fields: [
    { key: 'headline', type: 'short_text' },
    products,
    { key: 'next', type: 'reference', reference_type: 'page', page_type: 'guide' },
    { key: 'rows', type: 'repeater', fields: [products] },
    { key: 'sections', type: 'component_picker', components: ['grid'] },
  ],
  components: { grid: { fields: [products] } },
};

describe('references kept and repaired (database)', () => {
  let app: FastifyInstance;
  let fx: AccessFixture;
  let org: string;
  beforeAll(async () => { app = await buildApp({ logger: false }); await app.ready(); });
  afterAll(async () => app.close());

  async function model(organizationId: string, ids: [number, number]) {
    const type = await prisma.pageType.create({ data: { organizationId, slug: 'guide', name: 'Guide', schema: SCHEMA } });
    const collection = await prisma.collection.create({ data: { organizationId, key: 'products', name: 'Products', schema: { fields: [{ key: 'name', type: 'short_text' }, { key: 'slug', type: 'short_text' }] } } });
    for (const [i, slug] of (['daybreak', 'ember'] as const).entries())
      await prisma.collectionItem.create({ data: { organizationId, collectionId: collection.id, numericId: ids[i]!, status: 'PUBLISHED', versions: { create: { fields: { name: slug.toUpperCase(), slug }, isDraft: false } } } });
    return type.id;
  }
  const page = (organizationId: string, pageTypeId: string | null, slug: string, versions: Array<{ fields: object; isDraft?: boolean }>) =>
    prisma.page.create({ data: { organizationId, pageTypeId, slug, status: 'PUBLISHED', versions: { create: versions.map((v, i) => ({ title: slug, fields: v.fields, versionNumber: i + 1, isDraft: v.isDraft ?? false })) } } });
  const stored = async (slug: string) => (await prisma.pageVersion.findMany({ where: { page: { slug, organizationId: org } }, orderBy: { versionNumber: 'asc' } })).map((v) => v.fields as any);
  const repair = async (payload: object = {}, key = fx.env.aDev.write) => {
    const res = await app.inject({ method: 'POST', url: URL_, headers: fx.bearer(key), payload });
    return { status: res.statusCode, body: res.json(), text: res.body };
  };
  /** An item as the API gives it in place of a reference */
  const copy = (id: number, slug: string, more: object = {}) => ({ meta: { id, collection: 'products', locale: 'en' }, name: slug.toUpperCase(), slug, ...more });
  const pageCopy = (slug: string, page_type: string | null = 'guide') => ({ slug, page_type, title: slug, locale: 'en', fields: { headline: 'secret text' } });

  let typeId: string;
  beforeEach(async () => {
    events.length = 0;
    fx = await createAccessFixture();
    org = fx.env.aDev.id;
    typeId = await model(org, [11, 12]);
    await page(org, typeId, 'press', [{ fields: { headline: 'P' } }]);
  });

  it('a page read as the editor reads it and saved again is unchanged; read the default way it is not', async () => {
    const fields = { headline: 'H', coffees: [11], next: '/v2/pages/guide/press/', sections: [{ type: 'grid', fields: { coffees: [12] } }] };
    await page(org, typeId, 'mine', [{ fields }]);
    const roundTrip = async (query: string, status = 'published', expected = 202) => {
      const read = await app.inject({ method: 'GET', url: `/v2/pages/guide/mine/?preview=1${query}`, headers: fx.bearer(fx.env.aDev.write) });
      const res = await app.inject({ method: 'PATCH', url: '/v2/pages/guide/mine/', headers: fx.bearer(fx.env.aDev.write), payload: { status, fields: { ...read.json().data.fields, headline: `H${query}` } } });
      expect(res.statusCode, res.body).toBe(expected);
      return (await stored('mine')).at(-1);
    };
    expect(await roundTrip('&levels=1')).toEqual({ ...fields, headline: 'H&levels=1' });
    // Refused where it would go live; a draft may still hold anything, as it did before
    await roundTrip('', 'published', 422);
    const damaged = await roundTrip('', 'draft');
    expect(damaged.coffees[0]).toMatchObject({ meta: { id: 11 } });
    expect((await repair({ apply: true })).status).toBe(200);
    expect((await stored('mine')).at(-1)).toEqual({ ...fields, headline: 'H' });
    expect((await contentReport(org)).summary.refused).toBe(0);
  });

  it('shows what it would do and changes nothing until told to; then mends every version, at every depth', async () => {
    const bad = { headline: 'H', coffees: [copy(11, 'daybreak'), 12], next: pageCopy('press'), rows: [{ coffees: [copy(12, 'ember')] }], sections: [{ type: 'grid', fields: { coffees: [copy(11, 'daybreak')] } }] };
    const good = { headline: 'H', coffees: [11, 12], next: '/v2/pages/guide/press/', rows: [{ coffees: [12] }], sections: [{ type: 'grid', fields: { coffees: [11] } }] };
    await page(org, typeId, 'mine', [{ fields: good }, { fields: bad }, { fields: { ...bad, headline: 'Draft' }, isDraft: true }]);
    const dry = await repair();
    expect(dry.body.data).toMatchObject({ applied: false, items: 1, versions: 2, references: 8, unresolved: 0 });
    // (The database keeps the keys of an object in an order of its own)
    for (const c of dry.body.data.changes) c.references.sort((a: { path: string }, b: { path: string }) => a.path.localeCompare(b.path));
    expect(dry.body.data.changes).toEqual([
      {
        type: 'page', id: expect.any(String), page_type: 'guide', slug: 'mine', status: 'published', versions: 2, unresolved: [],
        references: [
          { locale: 'en', path: 'coffees[0]', to: 11 },
          { locale: 'en', path: 'next', to: '/v2/pages/guide/press/' },
          { locale: 'en', path: 'rows[0].coffees[0]', to: 12 },
          { locale: 'en', path: 'sections[0].coffees[0]', to: 11 },
        ],
      },
    ]);
    expect(dry.text).not.toContain('secret text');
    expect((await stored('mine'))[1]).toEqual(bad);
    expect(events).toEqual([]);

    expect((await repair({ apply: true })).body.data).toMatchObject({ applied: true, items: 1, versions: 2 });
    // The live text and the draft over it are both mended, and stay apart
    expect(await stored('mine')).toEqual([good, good, { ...good, headline: 'Draft' }]);
    expect(events).toEqual(['page mine']);
    expect((await repair({ apply: true })).body.data).toMatchObject({ items: 0, versions: 0 });
  });

  it('content copied from another environment: finds the same item here, not the one with that number', async () => {
    // Item 11 here is daybreak; the copy came from an environment where 11 was ember
    await page(org, typeId, 'mine', [{ fields: { coffees: [copy(11, 'ember'), copy(77, 'daybreak'), copy(11, 'unknown'), copy(5000, 'nowhere')] } }]);
    const { body } = await repair({ apply: true });
    expect(body.data).toMatchObject({ references: 2, unresolved: 2 });
    expect(body.data.changes[0].unresolved).toEqual([{ locale: 'en', path: 'coffees[2]' }, { locale: 'en', path: 'coffees[3]' }]);
    expect((await stored('mine'))[0].coffees).toEqual([12, 11, copy(11, 'unknown'), copy(5000, 'nowhere')]);
  });

  it('knows an item renamed since by its earlier text, and leaves a page that is gone alone', async () => {
    const item = await prisma.collectionItem.findFirstOrThrow({ where: { organizationId: org, numericId: 11 } });
    await prisma.collectionItemVersion.create({ data: { collectionItemId: item.id, versionNumber: 2, isDraft: false, fields: { name: 'Sunrise', slug: 'sunrise' } } });
    await page(org, typeId, 'mine', [{ fields: { coffees: [copy(11, 'daybreak')], next: pageCopy('gone') } }]);
    expect((await repair({ apply: true })).body.data).toMatchObject({ references: 1, unresolved: 1 });
    expect((await stored('mine'))[0]).toEqual({ coffees: [11], next: pageCopy('gone') });
  });

  it('mends pages without a type, and collection items; touches nothing that only looks similar', async () => {
    await page(org, null, 'about', [{ fields: { link: pageCopy('press'), card: { slug: 'press', title: 'x' } } }]);
    const c = await prisma.collection.create({ data: { organizationId: org, key: 'boxes', name: 'Boxes', schema: { fields: [{ ...products, multiple: false }] } } });
    const box = await prisma.collectionItem.create({ data: { organizationId: org, collectionId: c.id, numericId: 50, status: 'DRAFT', versions: { create: { fields: { coffees: copy(12, 'ember') } } } } });
    expect((await repair({ apply: true })).body.data).toMatchObject({ items: 2, references: 2 });
    expect((await stored('about'))[0]).toEqual({ link: '/v2/pages/guide/press/', card: { slug: 'press', title: 'x' } });
    expect((await prisma.collectionItemVersion.findFirstOrThrow({ where: { collectionItemId: box.id } })).fields).toEqual({ coffees: 12 });
    // A draft is on no site
    expect(events).toEqual(['page about']);
  });

  it('stays in its own environment', async () => {
    const prodType = await model(fx.env.aProd.id, [21, 22]);
    await page(fx.env.aProd.id, prodType, 'theirs', [{ fields: { coffees: [copy(21, 'daybreak')] } }]);
    expect((await repair({ apply: true })).body.data.items).toBe(0);
    expect((await repair({}, fx.env.aProd.write)).body.data.items).toBe(1);
    expect((await repair({ aply: true })).status).toBe(400);
  });
});
