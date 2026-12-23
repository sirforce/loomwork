/** Spec 079, 4.2 and 4.4: Copy and sync takes components and renamed keys to the other environment. */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../../src/app.js';
import { prisma } from '../../src/shared/database/client.js';
import { createAccessFixture, type AccessFixture } from './fixtures.js';

type Any = any; // eslint-disable-line @typescript-eslint/no-explicit-any
type Headers = Record<string, string>;
const text = (key: string, more: object = {}) => ({ key, type: 'short_text', ...more });
const picker = (...components: string[]) => ({ key: 'sections', type: 'component_picker', components });
const HERO = [text('big'), text('small')];
const TOUR = { fields: [text('price'), text('place'), { key: 'days', type: 'repeater', fields: [text('spot')] }, picker('hero')], components: { hero: { fields: HERO } } };

describe('copy and sync of the content model (database)', () => {
  let app: FastifyInstance;
  let fx: AccessFixture;
  let dev: Headers;
  let prod: Headers;
  beforeAll(async () => { app = await buildApp({ logger: false }); await app.ready(); });
  afterAll(async () => app.close());

  const call = async (method: 'GET' | 'POST' | 'PATCH' | 'DELETE', url: string, headers: Headers, payload?: object) => {
    const res = await app.inject({ method, url, headers, ...(payload && { payload }) });
    return { status: res.statusCode, body: (res.body ? res.json() : {}) as Any };
  };
  const ok = async (...args: Parameters<typeof call>) => { const r = await call(...args); if (r.status >= 300) throw new Error(`${args[0]} ${args[1]} ${r.status} ${JSON.stringify(r.body).slice(0, 600)}`); return r.body.data ?? r.body; };
  const things = async (from: Headers, to: Headers) => (await ok('POST', '/v2/admin/sync/compare/', to, { manifest: await ok('GET', '/v2/admin/sync/manifest/', from) })).things as Any[];
  const states = async (kinds = ['page_type', 'component', 'collection']) => Object.fromEntries((await things(dev, prod)).filter((t) => kinds.includes(t.kind)).map((t) => [t.key, t.state]));
  const sync = async (options: { items?: (key: string) => boolean } & Record<string, unknown> = {}, from = dev, to = prod, slug = 'a-prod') => {
    const { items = () => true, ...run } = options;
    const manifest = await ok('GET', '/v2/admin/sync/manifest/', from);
    const all = (await ok('POST', '/v2/admin/sync/compare/', to, { manifest })).things as Any[];
    const wanted = all.filter((t) => t.state !== 'only_target' && t.state !== 'same' && items(t.key)).map((t) => t.key);
    const built = await ok('POST', '/v2/admin/sync/package/', from, { items: wanted, have: all.filter((t) => t.state !== 'only_source').map((t) => t.key) });
    const report = await ok('POST', '/v2/admin/sync/run/', to, { ...built, manifest, confirm: slug, arrive: 'keep', ...run });
    if (!run.dry_run && report.record) await ok('POST', '/v2/admin/sync/record/', from, report.record);
    return report;
  };
  const model = (key: string) => key.startsWith('page_type:') || key.startsWith('component:') || key.startsWith('collection:');
  const typeId = async (headers: Headers, slug = 'tour') => ((await ok('GET', '/v2/admin/page-types/', headers)) as Any[]).find((t) => t.slug === slug)!.id as string;
  const schemaOf = async (headers: Headers, slug = 'tour') => (await ok('GET', `/v2/admin/page-types/${await typeId(headers, slug)}`, headers)).schema as Any;
  const change = async (headers: Headers, edit: (s: Any) => void, renames?: object) => { const schema = await schemaOf(headers); edit(schema); return ok('PATCH', `/v2/admin/page-types/${await typeId(headers)}`, headers, { schema, ...(renames && { renames }) }); };
  const page = async (headers: Headers, slug = 'rome') => (await ok('GET', `/v2/pages/tour/${slug}/`, headers)).fields as Any;
  const versionsIn = async (env: 'aDev' | 'aProd', slug = 'rome') => (await prisma.pageVersion.findMany({ where: { page: { organizationId: fx.env[env].id, slug } }, orderBy: { versionNumber: 'asc' } })).map((v) => v.fields as Any);

  beforeEach(async () => {
    fx = await createAccessFixture();
    dev = fx.bearer(fx.env.aDev.write);
    prod = fx.bearer(fx.env.aProd.write);
    await ok('POST', '/v2/admin/page-types/', dev, { name: 'Tour', slug: 'tour', schema: TOUR });
    await ok('POST', '/v2/pages/', dev, { page_type: 'tour', slug: 'rome', status: 'published', fields: { title: 'Rome', price: '10', place: 'Forum', days: [{ spot: 'Tiber' }], sections: [{ type: 'hero', fields: { big: 'B', small: 'S' } }] } });
    await sync();
    await ok('PATCH', '/v2/pages/tour/rome/', prod, { status: 'published', fields: { title: 'Rome' } });
    // Only here, so that nothing arrives over it
    await ok('POST', '/v2/pages/', prod, { page_type: 'tour', slug: 'pisa', status: 'published', fields: { title: 'Pisa', price: '7', place: 'Tower', days: [{ spot: 'Arno' }], sections: [{ type: 'hero', fields: { big: 'P', small: 'Q' } }] } });
  });

  it('a component is a thing of its own, and its change is not a change of the types that show it', async () => {
    expect(await states()).toMatchObject({ 'page_type:tour': 'same', 'component:hero': 'same' });
    await ok('PATCH', '/v2/admin/components/hero/', dev, { fields: [...HERO, text('more')] });
    expect(await states()).toMatchObject({ 'page_type:tour': 'same', 'component:hero': 'source_changed' });
    await sync({ items: (k) => k === 'component:hero' });
    expect((await schemaOf(prod)).components.hero.fields).toHaveLength(3);
    expect(await states()).toMatchObject({ 'page_type:tour': 'same', 'component:hero': 'same' });
  });

  it('renamed keys take the content of the target with them, live pages that are only there included', async () => {
    await change(dev, (s) => { s.fields[0].key = 'fee'; }, { price: 'fee' });
    await change(dev, (s) => { s.fields[0].key = 'cost'; s.fields[2].key = 'legs'; }, { fee: 'cost', days: 'legs' });
    await change(dev, (s) => { s.fields[2].fields[0].key = 'stop'; }, { 'legs.spot': 'stop' });
    await ok('PATCH', '/v2/admin/components/hero/', dev, { fields: [text('small'), text('big')], renames: { big: 'small', small: 'big' } });

    const preview = await sync({ items: model, dry_run: true });
    expect(preview.content_model).toMatchObject([
      { key: 'component:hero', items: 2, renamed: expect.arrayContaining([expect.objectContaining({ path: 'big', to: 'small' })]) },
      { key: 'page_type:tour', items: 2, retired: [], renamed: expect.arrayContaining([expect.objectContaining({ path: 'price', to: 'cost' })]) },
    ]);
    expect((await page(prod, 'pisa')).price).toBe('7');

    await sync({ items: model });
    const want = { title: 'Pisa', cost: '7', place: 'Tower', legs: [{ stop: 'Arno' }], sections: [{ type: 'hero', fields: { small: 'P', big: 'Q' } }] };
    expect(await page(prod, 'pisa')).toEqual(want);
    for (const v of await versionsIn('aProd')) expect(v).toMatchObject({ cost: '10', legs: [{ stop: 'Tiber' }] });
    expect(await prisma.retiredField.count()).toBe(0);
    // Again, with something else changed: the swap is not made twice
    await ok('PATCH', '/v2/admin/components/hero/', dev, { name: 'Hero' });
    await sync({ items: model });
    expect(await page(prod, 'pisa')).toEqual(want);
    // And back, from the target
    await sync({ items: model }, prod, dev, 'a-dev');
    expect((await page(dev)).sections[0].fields).toEqual({ small: 'B', big: 'S' });
  });

  it('a rename made by hand in both environments is made once', async () => {
    const swap = async (h: Headers) => change(h, (s) => { s.fields[0].key = 'place'; s.fields[1].key = 'price'; }, { price: 'place', place: 'price' });
    await swap(dev);
    await swap(prod);
    await change(dev, (s) => { s.fields.push(text('extra')); });
    await sync({ items: model, resolutions: { 'page_type:tour': 'source' } });
    expect(await page(prod, 'pisa')).toMatchObject({ place: '7', price: 'Tower' });
  });

  it('a removed field is retired in the target too, and can be restored there', async () => {
    await change(dev, (s) => { s.fields.splice(1, 1); });
    const report = await sync({ items: model });
    expect(report.warnings.join(' ')).toContain('"place"');
    expect('place' in (await page(prod, 'pisa'))).toBe(false);
    const [r] = await ok('GET', `/v2/admin/page-types/${await typeId(prod)}/retired-fields/`, prod);
    await ok('POST', `/v2/admin/page-types/${await typeId(prod)}/retired-fields/${r.id}/restore/`, prod, {});
    expect((await page(prod, 'pisa')).place).toBe('Tower');
  });

  it('a renamed component is renamed in the target, and one separated for a type is separated there', async () => {
    await ok('PATCH', '/v2/admin/components/hero/', dev, { key: 'banner' });
    await sync({ items: model });
    expect((await page(prod, 'pisa')).sections).toEqual([{ type: 'banner', fields: { big: 'P', small: 'Q' } }]);
    expect((await ok('GET', '/v2/admin/components/', prod)).map((c: Any) => c.key)).toEqual(['banner']);

    await ok('POST', `/v2/admin/page-types/${await typeId(dev)}/components/banner/separate/`, dev, { key: 'tour_banner' });
    await ok('PATCH', '/v2/admin/components/tour_banner/', dev, { fields: [text('title'), text('small')], renames: { big: 'title' } });
    await sync({ items: model });
    expect((await page(prod, 'pisa')).sections).toEqual([{ type: 'tour_banner', fields: { title: 'P', small: 'Q' } }]);
    expect(await states()).toMatchObject({ 'page_type:tour': 'same', 'component:tour_banner': 'same', 'component:banner': 'same' });
  });

  it('a component that was not chosen stays as it is here; a new one a type needs comes along', async () => {
    await ok('PATCH', '/v2/admin/components/hero/', dev, { fields: [text('big')] });
    await change(dev, (s) => { s.fields[3].components.push('quote'); s.components.quote = { fields: [text('said')] }; });
    const report = await sync({ items: (k) => k === 'page_type:tour' });
    expect(report.warnings.join(' ')).toContain('"hero"');
    expect(Object.keys((await schemaOf(prod)).components).sort()).toEqual(['hero', 'quote']);
    expect((await page(prod, 'pisa')).sections[0].fields).toEqual({ big: 'P', small: 'Q' });
    const list = (await ok('GET', '/v2/admin/components/', prod)) as Any[];
    expect(list.map((c) => [c.key, c.differs_in])).toEqual([['hero', []], ['quote', []]]);
  });

  it('a type changed on both sides stays as it is in the target when that was chosen', async () => {
    await change(dev, (s) => { s.fields.splice(0, 1); });
    await change(prod, (s) => { s.fields.push(text('mine')); });
    const report = await sync({ items: model, resolutions: { 'page_type:tour': 'target' } });
    expect(report.left).toEqual(['page_type:tour']);
    expect((await schemaOf(prod)).fields.map((f: Any) => f.key)).toEqual(['price', 'place', 'days', 'sections', 'mine']);
  });

  it('collections follow in the same way', async () => {
    const id = (await ok('POST', '/v2/admin/collections/', dev, { key: 'faq', name: 'FAQ', schema: { fields: [text('question')] } })).id;
    await ok('POST', '/v2/content/', dev, { key: 'faq', status: 'published', fields: { question: 'Why?' } });
    await sync();
    await ok('PATCH', `/v2/admin/collections/${id}`, dev, { schema: { fields: [text('ask')] }, renames: { question: 'ask' } });
    await sync({ items: model });
    expect((await prisma.collectionItemVersion.findMany({ where: { collectionItem: { organizationId: fx.env.aProd.id, collection: { key: 'faq' } } } })).map((v) => v.fields)).toEqual([{ ask: 'Why?' }]);
  });
});
