/** Spec 079: what the independent review of steps 4 and 5 found, each as it was shown to go wrong. */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../../src/app.js';
import { prisma } from '../../src/shared/database/client.js';
import { lockModel } from '../../src/modules/content-model/library-store.js';
import { importPackage } from '../../src/modules/transfer/import.service.js';
import { createAccessFixture, type AccessFixture } from './fixtures.js';

type Any = any; // eslint-disable-line @typescript-eslint/no-explicit-any
type Headers = Record<string, string>;
const text = (key: string, more: object = {}) => ({ key, type: 'short_text', ...more });
const picker = (...components: string[]) => ({ key: 'sections', type: 'component_picker', components });
const HERO = [text('big'), text('small')];
const TOUR = { fields: [text('price'), text('place'), { key: 'days', type: 'repeater', fields: [text('spot')] }, picker('hero')], components: { hero: { fields: HERO } } };
const BLOCKS = [{ type: 'hero', fields: { big: 'B', small: 'S' } }];

describe('the content model, where changes meet (database)', () => {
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


  const at = '/v2/admin/page-types/';
  const put = (url: string, body: object, headers = dev) => ok('POST', url, headers, body);
  const hero = '/v2/admin/components/hero/';
  const restore = async (number: number, headers = dev) => put(`${at}${await typeId(headers)}/versions/${number}/restore/`, {}, headers);
  /** As the Admin screen saves: without the library's components */
  const screen = (edit: (s: Any) => void) => change(dev, (s) => { edit(s); delete s.components; });

  beforeEach(async () => {
    fx = await createAccessFixture();
    dev = fx.bearer(fx.env.aDev.write);
    prod = fx.bearer(fx.env.aProd.write);
    await put(at, { name: 'Tour', slug: 'tour', schema: TOUR });
    await put('/v2/pages/', { page_type: 'tour', slug: 'rome', status: 'published', fields: { title: 'Rome', price: '10', place: 'Forum', days: [{ spot: 'Tiber' }], sections: BLOCKS } });
  });

  it('1: a sync leaves the library alone where a page type has a definition of its own', async () => {
    const about = await put(at, { name: 'About', slug: 'about', schema: { fields: [picker('hero')] } });
    const own = { fields: [picker('hero')], components: { hero: { fields: [text('mine')] } } };
    await prisma.pageType.update({ where: { id: about.id }, data: { schema: own } });
    await put('/v2/pages/', { page_type: 'about', slug: 'us', status: 'published', fields: { title: 'Us', sections: [{ type: 'hero', fields: { mine: 'M' } }] } });
    await sync();
    expect((await ok('GET', hero, prod)).differs_in).toEqual(['about']);
    await ok('PATCH', hero, dev, { fields: [text('title'), text('small')], renames: { big: 'title' } });
    await sync({ items: model });
    expect((await page(prod)).sections[0].fields).toEqual({ title: 'B', small: 'S' });
    expect((await ok('GET', '/v2/pages/about/us/', prod)).fields.sections[0].fields).toEqual({ mine: 'M' });
  });

  it('2: a page type sent back with a copy of a component from before it changed is refused', async () => {
    const id = await typeId(dev);
    const read = await ok('GET', `${at}${id}`, dev);
    await ok('PATCH', hero, dev, { fields: [text('title'), text('small')], renames: { big: 'title' } });
    const stale = structuredClone(read.schema);
    stale.fields[0].name = 'Price';
    for (const base of [{}, { base_version: read.version }]) expect(await call('PATCH', `${at}${id}`, dev, { schema: stale, ...base })).toMatchObject({ status: 409, body: { code: 'STALE_MODEL' } });
    // Also when something else in it was edited
    stale.components.hero.fields.push(text('more'));
    expect((await call('PATCH', `${at}${id}`, dev, { schema: stale })).body.code).toBe('STALE_MODEL');
    expect((await page(dev)).sections[0].fields).toEqual({ title: 'B', small: 'S' });
    // Read again, it can still be changed from here
    const fresh = await ok('GET', `${at}${id}`, dev);
    fresh.schema.components.hero.fields.push(text('more'));
    await ok('PATCH', `${at}${id}`, dev, { schema: fresh.schema, component_versions: fresh.component_versions });
    expect((await ok('GET', hero, dev)).fields).toHaveLength(3);
  });

  it('3: a restore finds values that were retired under a later key, inside a removed list too', async () => {
    await change(dev, (s) => { s.fields[0].key = 'cost'; s.fields[2].fields[0].key = 'stop'; }, { price: 'cost', 'days.spot': 'stop' });
    await change(dev, (s) => { s.fields = s.fields.filter((f: Any) => !['cost', 'days'].includes(f.key)); });
    const done = await restore(1);
    expect(done.added).toEqual([]);
    expect(done.restored.map((r: Any) => r.path).sort()).toEqual(['days', 'price']);
    expect(await page(dev)).toMatchObject({ price: '10', days: [{ spot: 'Tiber' }] });
    expect(await schemaOf(dev)).toEqual(TOUR);
    expect(await prisma.retiredField.count()).toBe(0);
  });

  it('4: a restore never puts the values of another field of the same name in', async () => {
    await change(dev, (s) => { s.fields[1].key = 'spot'; s.fields.push(text('place')); }, { place: 'spot' });
    await ok('PATCH', '/v2/pages/tour/rome/', dev, { status: 'published', fields: { place: 'Other' } });
    await change(dev, (s) => { s.fields = s.fields.filter((f: Any) => !['spot', 'place'].includes(f.key)); });
    await restore(1);
    expect((await page(dev)).place).toBe('Forum');
  });
  it('4: also when the other one is there now', async () => {
    await change(dev, (s) => { s.fields.splice(1, 1); });
    await change(dev, (s) => { s.fields.push(text('place')); });
    await ok('PATCH', '/v2/pages/tour/rome/', dev, { status: 'published', fields: { place: 'Other' } });
    const done = await restore(1);
    expect(done.retired.map((r: Any) => r.path)).toEqual(['place']);
    expect((await page(dev)).place).toBe('Forum');
    // One that was put back is the same field: a restore leaves it where it is
    await change(dev, (s) => { s.fields.splice(1, 1); });
    const [kept] = (await ok('GET', `${at}${await typeId(dev)}/retired-fields/`, dev)) as Any[];
    await put(`${at}${await typeId(dev)}/retired-fields/${kept.id}/restore/`, {});
    await restore(1);
    expect((await page(dev)).place).toBe('Forum');
  });

  it('4: a field that was put back is the same field, also under another key', async () => {
    await change(dev, (s) => { s.fields.splice(1, 1); });
    const id = await typeId(dev);
    const [gone] = (await ok('GET', `${at}${id}/retired-fields/`, dev)) as Any[];
    await put(`${at}${id}/retired-fields/${gone.id}/restore/`, { key: 'spot' });
    await change(dev, (s) => { s.fields.at(-1).key = 'where'; }, { spot: 'where' });
    expect((await restore(1)).renamed).toMatchObject([{ path: 'where', to: 'place' }]);
    expect((await page(dev)).place).toBe('Forum');
  });

  it('5: blocks of a component that is not offered just now change with it', async () => {
    await put('/v2/admin/components/', { key: 'quote', fields: [text('words')] });
    await screen((s) => { s.fields[3].components = ['quote']; });
    await ok('PATCH', hero, dev, { fields: [text('title'), text('small')], renames: { big: 'title' } });
    await screen((s) => { s.fields[3].components = ['quote', 'hero']; });
    expect((await page(dev)).sections[0].fields).toEqual({ title: 'B', small: 'S' });
  });

  it('6: a component gets its new key in fields that were taken out, and in old versions, of types that no longer have it', async () => {
    await screen((s) => { s.fields.splice(3, 1); });
    await screen((s) => { s.fields[0].name = 'Price'; });
    await ok('PATCH', hero, dev, { key: 'banner' });
    const id = await typeId(dev);
    const [gone] = (await ok('GET', `${at}${id}/retired-fields/`, dev)) as Any[];
    await put(`${at}${id}/retired-fields/${gone.id}/restore/`, {});
    expect((await page(dev)).sections[0].type).toBe('banner');
    await restore(1);
    expect((await page(dev)).sections[0].type).toBe('banner');
    expect(((await ok('GET', '/v2/admin/components/', dev)) as Any[]).map((c) => c.key)).toEqual(['banner']);
  });

  it('7: a sync goes through when a renamed field then became another type', async () => {
    await sync();
    await change(dev, (s) => { s.fields[0].key = 'cost'; }, { price: 'cost' });
    await change(dev, (s) => { s.fields[0].type = 'number'; });
    await sync({ items: (k) => k.startsWith('page_type:') });
    expect(await page(prod)).not.toHaveProperty('price');
    expect((await schemaOf(prod)).fields[0]).toMatchObject({ key: 'cost', type: 'number' });
    expect(await prisma.retiredField.findMany({ where: { organizationId: fx.env.aProd.id }, select: { key: true } })).toEqual([{ key: 'price' }]);
  });

  it('8: a sync does not give a new field the values of a renamed one that was removed; putting that one back undoes it', async () => {
    await sync();
    await change(dev, (s) => { s.fields[0].key = 'cost'; }, { price: 'cost' });
    await change(dev, (s) => { s.fields.splice(0, 1); });
    await change(dev, (s) => { s.fields.unshift(text('cost')); });
    await sync({ items: (k) => k.startsWith('page_type:') });
    expect(await page(prod)).not.toHaveProperty('cost');
    expect(await prisma.retiredField.count({ where: { organizationId: fx.env.aProd.id, key: 'price' } })).toBe(1);
  });
  it('8: a field that was renamed, removed and put back still arrives with its values', async () => {
    await sync();
    await change(dev, (s) => { s.fields[0].key = 'cost'; }, { price: 'cost' });
    await change(dev, (s) => { s.fields.splice(0, 1); });
    const id = await typeId(dev);
    const [gone] = (await ok('GET', `${at}${id}/retired-fields/`, dev)) as Any[];
    await put(`${at}${id}/retired-fields/${gone.id}/restore/`, { key: 'fee' });
    await sync({ items: (k) => k.startsWith('page_type:') });
    expect(await page(prod)).toMatchObject({ fee: '10' });
  });

  it('9: a page type goes back although a component it shares holds another one since', async () => {
    await change(dev, (s) => { s.fields[0].name = 'Price'; });
    await put('/v2/admin/components/', { key: 'quote', fields: [text('words')] });
    await ok('PATCH', hero, dev, { fields: [...HERO, { key: 'inner', type: 'component_picker', components: ['quote'] }] });
    await restore(1);
    const now = await schemaOf(dev);
    expect(now.fields).toEqual(TOUR.fields);
    expect(Object.keys(now.components).sort()).toEqual(['hero', 'quote']);
  });

  it('10 and 11: writes wait for one another, imports from their first write', async () => {
    const waited: string[] = [];
    let release = () => {};
    const held = prisma.$transaction(async (tx) => { await lockModel(tx, fx.env.aDev.id); await new Promise<void>((done) => { release = done; }); }, { timeout: 60_000 });
    await new Promise((done) => setTimeout(done, 200));
    const pkg = await call('POST', '/v2/admin/export/', dev, {});
    const writes = [
      call('POST', '/v2/admin/components/', dev, { key: 'late', fields: [] }).then((r) => { waited.push('component'); return r.status; }),
      call('POST', at, dev, { name: 'Late', slug: 'late', schema: { fields: [] } }).then((r) => { waited.push('type'); return r.status; }),
      importPackage(fx.env.aDev.id, pkg.body, { mode: 'replace', dryRun: false }).then(() => { waited.push('import'); return 200; }),
    ];
    await new Promise((done) => setTimeout(done, 6_500));
    expect(waited).toEqual([]);
    // The import has deleted nothing yet: it would hold pages that a model change is waiting for
    expect(await prisma.$queryRaw<unknown[]>`SELECT 1 FROM "Page" WHERE "organizationId" = ${fx.env.aDev.id} FOR UPDATE NOWAIT`).toHaveLength(1);
    release();
    await held;
    expect((await Promise.all(writes)).every((s) => s < 300)).toBe(true);
  }, 40_000);
});
