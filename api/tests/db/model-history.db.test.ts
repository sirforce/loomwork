/** Spec 079, 4.6: every change to the content model is a version, which can be compared and restored with its content. */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../../src/app.js';
import { prisma } from '../../src/shared/database/client.js';
import { createAccessFixture, type AccessFixture } from './fixtures.js';

type Any = any; // eslint-disable-line @typescript-eslint/no-explicit-any
const text = (key: string, more: object = {}) => ({ key, type: 'short_text', ...more });
const picker = (...components: string[]) => ({ key: 'sections', type: 'component_picker', components });
const HERO = [text('big'), text('small')];
const SCHEMA = { fields: [text('price'), text('place'), { key: 'days', type: 'repeater', fields: [text('spot'), text('note')] }, picker('hero')], components: { hero: { fields: HERO } }, seo: { url_pattern: '/tours/{slug}' } };
const ROME = { title: 'Rome', price: '10', place: 'Forum', days: [{ spot: 'Tiber', note: 'n' }], sections: [{ type: 'hero', fields: { big: 'B', small: 'S' } }] };

describe('the history of the content model (database)', () => {
  let app: FastifyInstance;
  let fx: AccessFixture;
  let id: string;
  beforeAll(async () => { app = await buildApp({ logger: false }); await app.ready(); });
  afterAll(async () => app.close());

  const call = async (method: 'GET' | 'POST' | 'PATCH' | 'DELETE', url: string, payload?: object, headers = fx.bearer(fx.env.aDev.write)) => {
    const res = await app.inject({ method, url, headers, ...(payload && { payload }) });
    return { status: res.statusCode, body: (res.body ? res.json() : {}) as Any };
  };
  const ok = async (...args: Parameters<typeof call>) => { const r = await call(...args); if (r.status >= 300) throw new Error(`${args[0]} ${args[1]} ${r.status} ${JSON.stringify(r.body).slice(0, 700)}`); return r.body; };
  const type = () => `/v2/admin/page-types/${id}`;
  const hero = '/v2/admin/components/hero/';
  const schemaNow = async () => (await ok('GET', type())).data.schema as Any;
  const edit = async (work: (s: Any) => void, renames?: object) => { const schema = await schemaNow(); work(schema); return ok('PATCH', type(), { schema, ...(renames && { renames }) }); };
  const versions = async (of = `${type()}/`) => (await ok('GET', `${of}versions/`)).data as Any[];
  const restore = async (number: number, of = `${type()}/`) => (await ok('POST', `${of}versions/${number}/restore/`, {})).data as Any;
  const page = async (slug = 'rome') => (await ok('GET', `/v2/pages/tour/${slug}/`)).data.fields as Any;

  beforeEach(async () => {
    fx = await createAccessFixture();
    id = (await ok('POST', '/v2/admin/page-types/', { name: 'Tour', slug: 'tour', schema: SCHEMA })).data.id;
    await ok('POST', '/v2/pages/', { page_type: 'tour', slug: 'rome', status: 'published', fields: ROME });
  });

  it('keeps a version of each change, with who made it and what it was', async () => {
    await ok('PATCH', type(), { name: 'Trip' }, fx.as('aAdmin', 'aDev')!);
    await edit((s) => { s.fields[0].key = 'cost'; s.fields.splice(1, 1); s.fields.push(text('extra')); }, { price: 'cost' });
    await edit(() => {}); // Nothing changed: no version
    const all = await versions();
    expect(all.map((v) => [v.number, v.name, v.source])).toEqual([[3, 'Trip', 'change'], [2, 'Trip', 'change'], [1, 'Tour', 'change']]);
    expect(all[2].summary).toBeNull();
    expect(all[1]).toMatchObject({ summary: { settings: ['name'] }, saved_by: { type: 'person' } });
    expect(all[0]).toMatchObject({ summary: { added: ['extra'], removed: ['place'], renamed: [{ from: 'price', to: 'cost' }], settings: [] }, saved_by: { type: 'api_key' } });
    expect((await ok('GET', `${type()}/versions/1/`)).data.definition).toEqual(SCHEMA);
    expect((await call('GET', `${type()}/versions/9/`)).status).toBe(404);
    expect((await ok('GET', `${type()}/versions/?page=2&page_size=2`))).toMatchObject({ data: [{ number: 1 }], meta: { count: 3, previous_page: 1, next_page: null } });
  });

  it('counts the items that fill in each field, at every depth, and per component over its page types', async () => {
    await ok('POST', '/v2/pages/', { page_type: 'tour', slug: 'oslo', status: 'draft', fields: { title: 'Oslo', price: '', days: [{ spot: 'Fjord' }, { spot: 'Hall' }] } });
    expect((await ok('GET', `${type()}/usage/`)).data).toEqual({ items: 2, fields: { price: 1, place: 1, days: 2, 'days.spot': 2, 'days.note': 1, sections: 1 } });
    expect((await ok('GET', `${hero}usage/`)).data).toEqual({ items: 1, fields: { big: 1, small: 1 } });
    expect((await call('GET', '/v2/admin/components/none/usage/')).status).toBe(404);
  });

  it('hides who saved a version from the demo visitor', async () => {
    await ok('PATCH', type(), { name: 'Trip' }, fx.as('aAdmin', 'aDev')!);
    const masked = { ...fx.bearer(fx.env.aDev.write), 'x-loomwork-mask-personal-data': 'true' };
    const plain = (await versions())[0].saved_by.name as string;
    for (const [url, at] of [['versions/', (b: Any) => b.data[0]], ['versions/2/', (b: Any) => b.data], ['versions/compare/?from=1&to=2', (b: Any) => b.data.to]] as Array<[string, (b: Any) => Any]>) {
      const shown = at(await ok('GET', `${type()}/${url}`, undefined, masked));
      expect(shown.name, url).toBe('Trip');
      expect(shown.saved_by.name, url).toContain('•••');
      expect(shown.saved_by.name, url).not.toBe(plain);
    }
  });

  it('compares any two versions, in both directions', async () => {
    await edit((s) => { s.fields[0].key = 'fee'; }, { price: 'fee' });
    await edit((s) => { s.fields[0].key = 'cost'; s.fields[1].required = true; }, { fee: 'cost' });
    const { data } = await ok('GET', `${type()}/versions/compare/?from=1&to=3`);
    expect(data.changes).toMatchObject({ renamed: [{ from: 'price', to: 'cost' }], changed: [{ path: 'place', settings: ['required'] }], added: [], removed: [] });
    expect(data.from.definition.fields[0].key).toBe('price');
    expect((await ok('GET', `${type()}/versions/compare/?from=3&to=1`)).data.changes.renamed).toEqual([{ from: 'cost', to: 'price' }]);
  });

  it('a change to a shared component is a version of the component, not of the types that show it', async () => {
    await ok('PATCH', hero, { fields: [text('title'), text('small')], renames: { big: 'title' } });
    expect((await versions()).map((v) => v.number)).toEqual([1]);
    expect((await versions(hero))[0]).toMatchObject({ number: 2, summary: { renamed: [{ from: 'big', to: 'title' }] } });
  });

  it('a restore gives fields their keys and removed ones their values back, and is a version too', async () => {
    await edit((s) => { s.fields[0].key = 'cost'; s.fields[2].key = 'legs'; s.fields[2].fields[0].key = 'stop'; }, { price: 'cost', days: 'legs', 'days.spot': 'stop' });
    await edit((s) => { s.fields.splice(1, 1); s.fields[1].fields.pop(); s.fields.push(text('extra')); s.seo.url_pattern = '/t/{slug}'; });
    await ok('PATCH', '/v2/pages/tour/rome/', { status: 'published', fields: { extra: 'E', cost: '12' } });

    const told = (await ok('POST', `${type()}/versions/1/preview/`, {})).data;
    expect(told.changes).toMatchObject({ renamed: expect.arrayContaining([expect.objectContaining({ path: 'cost', to: 'price', items: 1 })]), retired: [expect.objectContaining({ path: 'extra', items: 1 })], added: [], items: 1 });
    expect(told.changes.restored.map((r: Any) => r.path).sort()).toEqual(['days.note', 'place']);
    expect((await versions()).length).toBe(3);
    expect(await page()).toMatchObject({ cost: '12', extra: 'E' });

    const done = await restore(1);
    expect(done).toEqual(told.changes);
    expect(await schemaNow()).toEqual(SCHEMA);
    expect(await page()).toEqual({ ...ROME, price: '12' });
    expect((await versions())[0]).toMatchObject({ number: 4, source: 'restore', restored_from: 1 });
    // And forward again, with what was typed since
    await restore(3);
    expect(await page()).toEqual({ title: 'Rome', cost: '12', legs: [{ stop: 'Tiber' }], sections: ROME.sections, extra: 'E' });
    // Nothing left to do
    expect(await restore(3)).toMatchObject({ renamed: [], retired: [], restored: [], added: [], items: 0 });
    expect((await versions()).length).toBe(5);
  });

  it('swapped keys, a key taken over by another field, and a type that changed all come back', async () => {
    await edit((s) => { s.fields[0].key = 'place'; s.fields[1].key = 'price'; }, { price: 'place', place: 'price' });
    await restore(1);
    expect(await page()).toEqual(ROME);
    // `place` goes, `price` takes its key, and a new `price` comes
    await edit((s) => { s.fields.splice(1, 1); });
    await edit((s) => { s.fields[0].key = 'place'; }, { price: 'place' });
    await edit((s) => { s.fields.unshift(text('price', { type: 'number' })); });
    await ok('PATCH', '/v2/pages/tour/rome/', { status: 'published', fields: { price: 5 } });
    await restore(1);
    expect(await page()).toEqual(ROME);
    expect(await schemaNow()).toEqual(SCHEMA);
    await edit((s) => { s.fields[0].type = 'number'; });
    await ok('PATCH', '/v2/pages/tour/rome/', { status: 'published', fields: { price: 7 } });
    await restore(1);
    expect(await page()).toEqual(ROME);
  });

  it('a component goes back in every type that shares it', async () => {
    await ok('POST', '/v2/admin/page-types/', { name: 'Two', slug: 'two', schema: { fields: [picker('hero')] } });
    await ok('POST', '/v2/pages/', { page_type: 'two', slug: 'b', status: 'published', fields: { title: 'B', sections: [{ type: 'hero', fields: { big: '2', small: '3' } }] } });
    await ok('PATCH', hero, { name: 'Hero', fields: [text('title')], renames: { big: 'title' } });
    const told = (await ok('POST', `${hero}versions/1/preview/`, {})).data.changes;
    expect(told).toMatchObject({ renamed: [{ path: 'title', to: 'big', items: 2 }], restored: [{ path: 'small', items: 2 }], items: 2 });
    expect(await restore(1, hero)).toEqual(told);
    expect((await ok('GET', hero)).data).toMatchObject({ name: null, fields: HERO, used_by: ['tour', 'two'], differs_in: [] });
    expect((await ok('GET', '/v2/pages/two/b/')).data.fields.sections).toEqual([{ type: 'hero', fields: { big: '2', small: '3' } }]);
    expect(await page()).toEqual(ROME);
    expect((await versions(hero))[0]).toMatchObject({ number: 3, source: 'restore', restored_from: 1 });
  });

  it('an older version names a component by the key it has now, and does not undo changes to it', async () => {
    await edit((s) => { s.fields.push(text('extra')); });
    await ok('PATCH', hero, { fields: [text('big')] });
    await ok('PATCH', hero, { key: 'banner' });
    expect((await versions('/v2/admin/components/banner/'))[0].summary.component).toEqual({ from: 'hero', to: 'banner' });
    await restore(1);
    expect(await schemaNow()).toMatchObject({ fields: [{ key: 'price' }, { key: 'place' }, { key: 'days' }, { key: 'sections', components: ['banner'] }], components: { banner: { fields: [{ key: 'big' }] } } });
    expect((await page()).sections).toEqual([{ type: 'banner', fields: { big: 'B' } }]);
    expect((await ok('GET', '/v2/admin/components/')).data.map((c: Any) => c.key)).toEqual(['banner']);
  });

  it('the preview counts what could no longer be published; a missing reference refuses the restore', async () => {
    await edit((s) => { s.fields[1].required = true; });
    await edit((s) => { s.fields[1].required = false; });
    await ok('POST', '/v2/pages/', { page_type: 'tour', slug: 'pisa', status: 'published', fields: { title: 'Pisa' } });
    expect((await ok('POST', `${type()}/versions/2/preview/`, {})).data.refused_when_next_published).toMatchObject({ items: 1, by_problem: { required: 1 }, examples: [{ slug: 'pisa' }] });
    const faq = (await ok('POST', '/v2/admin/collections/', { key: 'faq', name: 'FAQ', schema: { fields: [text('q')] } })).data.id;
    await edit((s) => { s.fields.push({ key: 'faq', type: 'reference', reference_type: 'collection', collection_key: 'faq' }); });
    await edit((s) => { s.fields.pop(); });
    await call('DELETE', `/v2/admin/collections/${faq}`);
    expect((await call('POST', `${type()}/versions/4/restore/`, {})).status).toBe(422);
    expect(await prisma.modelVersion.count({ where: { collectionId: faq } })).toBe(0);
  });

  it('collections have a history too, and a save based on an older version is refused', async () => {
    const c = (await ok('POST', '/v2/admin/collections/', { key: 'faq', name: 'FAQ', schema: { fields: [text('q')] } })).data;
    const url = `/v2/admin/collections/${c.id}`;
    await ok('POST', '/v2/content/', { key: 'faq', status: 'published', fields: { q: 'Why?' } });
    await ok('PATCH', url, { schema: { fields: [text('ask')] }, renames: { q: 'ask' }, base_version: 1 });
    const late = await call('PATCH', url, { schema: { fields: [text('q'), text('a')] }, base_version: 1 });
    expect(late.status).toBe(409);
    expect(late.body).toMatchObject({ code: 'STALE_MODEL', details: { current_version: 2, saved_by: { type: 'api_key' } } });
    await restore(1, `${url}/`);
    expect((await prisma.collectionItemVersion.findFirstOrThrow({ where: { collectionItem: { collectionId: c.id } } })).fields).toEqual({ q: 'Why?' });
    expect((await ok('GET', url)).data.version).toBe(3);
    expect((await call('PATCH', hero, { name: 'x', base_version: 7 })).status).toBe(409);
    expect((await call('PATCH', type(), { name: 'x', base_version: 7 })).status).toBe(409);
  });

  it('imports and syncs are versions, a complete backup carries the history, and a plain export does not', async () => {
    await edit((s) => { s.fields.pop(); s.fields.push(text('extra')); });
    const { exportPackage } = await import('../../src/modules/transfer/export.service.js');
    const { importPackage } = await import('../../src/modules/transfer/import.service.js');
    expect(JSON.stringify(await exportPackage(fx.env.aDev.id, {}))).not.toContain('model_versions');
    const manifest = await ok('GET', '/v2/admin/sync/manifest/');
    const to = fx.bearer(fx.env.aProd.write);
    const compared = (await ok('POST', '/v2/admin/sync/compare/', { manifest: manifest.data }, to)).data.things as Any[];
    const built = (await ok('POST', '/v2/admin/sync/package/', { items: compared.filter((t) => t.kind === 'page_type').map((t) => t.key), have: [] })).data;
    await ok('POST', '/v2/admin/sync/run/', { ...built, manifest: manifest.data, confirm: 'a-prod', arrive: 'keep' }, to);
    const [there] = await prisma.modelVersion.findMany({ where: { pageType: { organizationId: fx.env.aProd.id, slug: 'tour' } } });
    expect(there).toMatchObject({ number: 1, source: 'sync' });

    const complete = await exportPackage(fx.env.aDev.id, { complete: true } as never);
    const stored = JSON.stringify((complete as Any).history.model_versions);
    expect(stored).toContain('"page_type":"tour"');
    expect(stored).not.toContain('saved_by');
    await importPackage(fx.env.aDev.id, structuredClone(complete), { mode: 'replace' });
    id = (await prisma.pageType.findFirstOrThrow({ where: { organizationId: fx.env.aDev.id, slug: 'tour' } })).id;
    expect((await versions()).map((v) => v.number)).toEqual([2, 1]);
    await restore(1);
    expect(await page()).toEqual(ROME);
  });

  it('what is there before the upgrade becomes version 1', async () => {
    const org = fx.env.aDev.id;
    await prisma.pageType.create({ data: { organizationId: org, name: 'Odd', slug: 'odd', schema: { fields: [picker('hero')], components: { hero: { fields: [text('mine')] } } } } });
    const dir = new URL('../../prisma/migrations/', import.meta.url);
    const file = readdirSync(dir).find((d) => d.endsWith('_model_history'))!;
    const fill = readFileSync(new URL(`${file}/migration.sql`, dir), 'utf8').split('-- Fill')[1]!;
    await prisma.modelVersion.deleteMany({ where: { organizationId: org } });
    for (const sql of fill.split(';\n').map((s) => s.replace(/^\s*--.*$/gm, '').trim()).filter((s) => /^INSERT/.test(s))) await prisma.$executeRawUnsafe(`${sql} ON CONFLICT DO NOTHING`);
    const rows = await prisma.modelVersion.findMany({ where: { organizationId: org }, include: { pageType: true, component: true } });
    expect(rows.map((r) => [r.pageType?.slug ?? r.component?.key, r.number, r.own]).sort()).toEqual([['hero', 1, []], ['odd', 1, ['hero']], ['tour', 1, []]]);
    // The first change after it adds one version, to what it changes
    await edit((s) => { s.fields.push(text('extra')); });
    expect(await prisma.modelVersion.count({ where: { organizationId: org } })).toBe(4);
  });
});
