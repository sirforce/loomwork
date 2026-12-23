/** Spec 079: edges of changing the model that a second review found, and random histories restored to any version. */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { appendFileSync } from 'node:fs';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../../src/app.js';
import { prisma } from '../../src/shared/database/client.js';
import { resetStorageDriver } from '../../src/shared/storage/index.js';
import { exportPackage } from '../../src/modules/transfer/export.service.js';
import { importPackage } from '../../src/modules/transfer/import.service.js';
import { createBackup, restoreBackup } from '../../src/modules/transfer/backup.service.js';
import { memoryStorage } from './fixtures.js';
import { createAccessFixture, type AccessFixture } from './fixtures.js';

type Any = any; // eslint-disable-line @typescript-eslint/no-explicit-any
type Headers = Record<string, string>;
const text = (key: string, more: object = {}) => ({ key, type: 'short_text', ...more });
const picker = (...components: string[]) => ({ key: 'sections', type: 'component_picker', components });
const HERO = [text('big'), text('small')];
const TOUR = { fields: [text('price'), text('place'), { key: 'days', type: 'repeater', fields: [text('spot')] }, picker('hero')], components: { hero: { fields: HERO } } };
const BLOCKS = [{ type: 'hero', fields: { big: 'B', small: 'S' } }];
const ONLY = process.env.REVIEW_ONLY;

describe('edges of the content model (database)', () => {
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
  const change = async (headers: Headers, edit: (s: Any) => void, renames?: object, slug = 'tour') => { const schema = await schemaOf(headers, slug); edit(schema); return ok('PATCH', `/v2/admin/page-types/${await typeId(headers, slug)}`, headers, { schema, ...(renames && { renames }) }); };
  const page = async (headers: Headers, slug = 'rome', type = 'tour') => (await ok('GET', `/v2/pages/${type}/${slug}/`, headers)).fields as Any;
  const at = '/v2/admin/page-types/';
  const put = (url: string, body: object, headers = dev) => ok('POST', url, headers, body);
  const hero = '/v2/admin/components/hero/';
  const restore = async (number: number, headers = dev) => put(`${at}${await typeId(headers)}/versions/${number}/restore/`, {}, headers);
  const screen = (edit: (s: Any) => void, slug = 'tour') => change(dev, (s) => { edit(s); delete s.components; }, undefined, slug);
  /** Every version of every page and item of an environment, by id */
  const content = async (organizationId: string) => {
    const pages = await prisma.pageVersion.findMany({ where: { page: { organizationId } }, select: { id: true, fields: true }, orderBy: { id: 'asc' } });
    const items = await prisma.collectionItemVersion.findMany({ where: { collectionItem: { organizationId } }, select: { id: true, fields: true }, orderBy: { id: 'asc' } });
    return Object.fromEntries([...pages, ...items].map((v) => [v.id, v.fields]));
  };
  /** More versions of a page: another language, a draft on top, and a copy of the page in the trash */
  const spread = async (organizationId: string, slug: string, edit: (fields: Any, which: string) => Any) => {
    const p = await prisma.page.findFirstOrThrow({ where: { organizationId, slug }, include: { versions: { orderBy: { versionNumber: 'desc' } } } });
    const { id: _id, ...v } = p.versions[0]!;
    await prisma.pageVersion.create({ data: { ...(v as Any), locale: 'de', fields: edit(structuredClone(v.fields), 'de') } });
    await prisma.pageVersion.create({ data: { ...(v as Any), versionNumber: v.versionNumber + 1, status: 'DRAFT', isDraft: true, fields: edit(structuredClone(v.fields), 'draft') } });
  };

  beforeEach(async () => {
    fx = await createAccessFixture();
    dev = fx.bearer(fx.env.aDev.write);
    prod = fx.bearer(fx.env.aProd.write);
    await put(at, { name: 'Tour', slug: 'tour', schema: TOUR });
    await put('/v2/pages/', { page_type: 'tour', slug: 'rome', status: 'published', fields: { title: 'Rome', price: '10', place: 'Forum', days: [{ spot: 'Tiber' }], sections: BLOCKS } });
  });

  const test = (name: string, fn: () => Promise<void>, timeout?: number) => (ONLY && !name.startsWith(ONLY) ? it.skip : it)(name, fn, timeout);

  test('A1: blocks in a field that was taken out follow a rename in their component', async () => {
    await screen((s) => { s.fields.splice(3, 1); });
    await ok('PATCH', hero, dev, { fields: [text('title'), text('small')], renames: { big: 'title' } });
    const id = await typeId(dev);
    const [gone] = (await ok('GET', `${at}${id}/retired-fields/`, dev)) as Any[];
    await put(`${at}${id}/retired-fields/${gone.id}/restore/`, {});
    expect((await page(dev)).sections[0].fields).toEqual({ title: 'B', small: 'S' });
  });

  test('A2: a sync does not give a new field the values of a removed one of the same key', async () => {
    await sync();
    await change(dev, (s) => { s.fields.splice(0, 1); });
    // (With nothing else different the type is the same in both, and there is nothing for a sync to bring)
    await change(dev, (s) => { s.fields.unshift(text('price', { name: 'Price' })); });
    expect(await page(dev)).not.toHaveProperty('price');
    await sync({ items: (k) => k.startsWith('page_type:') });
    expect(await page(prod)).not.toHaveProperty('price');
  });

  test('A3: a fresh copy of a component can be changed through its only page type, with base_version', async () => {
    await ok('PATCH', hero, dev, { fields: [...HERO, text('more')] });
    const id = await typeId(dev);
    const read = await ok('GET', `${at}${id}`, dev);
    read.schema.components.hero.fields.push(text('again'));
    expect((await call('PATCH', `${at}${id}`, dev, { schema: read.schema, base_version: read.version, component_versions: read.component_versions })).status).toBe(200);
  });
  test('A3b: taking a field out of a component through its only page type is not "stale"', async () => {
    await ok('PATCH', hero, dev, { fields: [...HERO, text('more')] });
    const id = await typeId(dev);
    const read = await ok('GET', `${at}${id}`, dev);
    read.schema.components.hero.fields.pop();
    expect((await call('PATCH', `${at}${id}`, dev, { schema: read.schema, component_versions: read.component_versions })).status).toBe(200);
  });
  test('A3c: a key that the component had once can be used again through its only page type', async () => {
    await ok('PATCH', hero, dev, { fields: [text('big')] });
    const id = await typeId(dev);
    const read = await ok('GET', `${at}${id}`, dev);
    read.schema.components.hero.fields.push(text('small'));
    expect((await call('PATCH', `${at}${id}`, dev, { schema: read.schema, component_versions: read.component_versions })).status).toBe(200);
  });
  test('A3d: a stale copy with an edit, sent without base_version, is refused', async () => {
    const id = await typeId(dev);
    const read = await ok('GET', `${at}${id}`, dev);
    await ok('PATCH', hero, dev, { fields: [...HERO, text('more')] });
    await ok('PATCH', '/v2/pages/tour/rome/', dev, { status: 'published', fields: { sections: [{ type: 'hero', fields: { big: 'B', small: 'S', more: 'M' } }] } });
    read.schema.components.hero.fields.push(text('other'));
    // Without saying which version the copy is, and with the version it was: both are refused
    for (const said of [{}, { component_versions: read.component_versions }]) expect(await call('PATCH', `${at}${id}`, dev, { schema: read.schema, ...said })).toMatchObject({ status: 409, body: { code: 'STALE_MODEL', details: { component: 'hero', current_version: 2 } } });
    expect(await call('POST', `${at}${id}/preview/`, dev, { schema: read.schema })).toMatchObject({ status: 409, body: { code: 'STALE_MODEL' } });
    const r = await call('PATCH', `${at}${id}`, dev, { schema: read.schema });
    expect(r.status).toBe(409);
    expect((await page(dev)).sections[0].fields).toMatchObject({ more: 'M' });
  });
  test('A4: the title of a page, which every page has, is not taken out with a field of that key', async () => {
    await change(dev, (s) => { s.fields.push(text('title')); });
    expect((await page(dev)).title).toBe('Rome');
    const done = await restore(1);
    expect((await page(dev)).title, JSON.stringify(done.retired)).toBe('Rome');
    expect(done.retired.filter((r: Any) => r.items)).toEqual([]);
    // Nor can another field's values be moved over it
    const moved = await call('PATCH', `${at}${await typeId(dev)}`, dev, { schema: { ...(await schemaOf(dev)), fields: [text('title'), ...(await schemaOf(dev)).fields.slice(1)] }, renames: { price: 'title' } });
    expect(moved.status).toBe(422);
    expect(await page(dev)).toMatchObject({ title: 'Rome', price: '10' });
  });

  test('B1: a field put back inside a list that was renamed since still arrives with its values', async () => {
    await sync();
    await change(dev, (s) => { s.fields[2].fields = []; });
    await change(dev, (s) => { s.fields[2].key = 'legs'; }, { days: 'legs' });
    const id = await typeId(dev);
    const [gone] = (await ok('GET', `${at}${id}/retired-fields/`, dev)) as Any[];
    await put(`${at}${id}/retired-fields/${gone.id}/restore/`, {});
    expect((await page(dev)).legs).toEqual([{ spot: 'Tiber' }]);
    await sync({ items: (k) => k.startsWith('page_type:') });
    expect((await page(prod)).legs).toEqual([{ spot: 'Tiber' }]);
  });

  test('B5: a restore that puts a field back over a newer one of its key does not tell a sync the field was removed', async () => {
    await sync();
    await change(dev, (s) => { s.fields[0].key = 'cost'; }, { price: 'cost' });
    await change(dev, (s) => { s.fields.splice(0, 1); });
    await change(dev, (s) => { s.fields.unshift(text('cost')); });
    await restore(2);
    expect(await page(dev)).toMatchObject({ cost: '10' });
    await sync({ items: (k) => k.startsWith('page_type:') });
    expect(await page(prod)).toMatchObject({ cost: '10' });
  });

  test('C1: a backup restored in place still lets the model go back, pages in the trash included', async () => {
    resetStorageDriver(memoryStorage().driver);
    const org = fx.env.aDev.id;
    await put('/v2/pages/', { page_type: 'tour', slug: 'gone', status: 'published', fields: { title: 'Gone', price: '99', place: 'Trash', days: [{ spot: 'Bin' }], sections: BLOCKS } });
    await prisma.page.updateMany({ where: { organizationId: org, slug: 'gone' }, data: { deletedAt: new Date() } });
    const original = await prisma.pageVersion.findMany({ where: { page: { organizationId: org } }, select: { fields: true, page: { select: { slug: true } } }, orderBy: { page: { slug: 'asc' } } });
    await change(dev, (s) => { s.fields[0].key = 'cost'; s.fields[2].fields[0].key = 'stop'; }, { price: 'cost', 'days.spot': 'stop' });
    await change(dev, (s) => { s.fields = s.fields.filter((f: Any) => f.key !== 'cost'); s.fields[1].fields = []; });
    await ok('PATCH', hero, dev, { fields: [text('small')] });
    const backup = await createBackup(org, { includeMedia: false });
    await restoreBackup(org, backup.id, {});
    // A backup does not hold the trash: the page in it is gone after this
    const kept = (rows: typeof original) => rows.filter((r) => r.page.slug !== 'gone');
    await restore(1);
    await ok('POST', '/v2/admin/components/hero/versions/1/restore/', dev, {});
    const now = await prisma.pageVersion.findMany({ where: { page: { organizationId: org } }, select: { fields: true, page: { select: { slug: true } } }, orderBy: { page: { slug: 'asc' } } });
    expect(kept(now)).toEqual(kept(original));
  });

  test('A1b: the same through a restore of the page type', async () => {
    await screen((s) => { s.fields.splice(3, 1); });
    await ok('PATCH', hero, dev, { fields: [text('title'), text('small')], renames: { big: 'title' } });
    await restore(1);
    expect((await page(dev)).sections[0].fields).toEqual({ title: 'B', small: 'S' });
  });

  test('A5: the field that holds a component\'s blocks cannot go while the component has retired fields, nor the other way round', async () => {
    await ok('PATCH', hero, dev, { fields: [text('big')] });
    const id = await typeId(dev);
    const schema = await schemaOf(dev);
    schema.fields.splice(3, 1);
    delete schema.components;
    expect(await call('PATCH', `${at}${id}`, dev, { schema })).toMatchObject({ status: 409, body: { code: 'RETIRED_FIELDS_INSIDE' } });
    // Settled, it goes; and then the component's fields stay while its blocks are kept there
    const [small] = (await ok('GET', `${hero}retired-fields/`, dev)) as Any[];
    await put(`${hero}retired-fields/${small.id}/restore/`, {});
    await ok('PATCH', `${at}${id}`, dev, { schema });
    expect(await call('PATCH', hero, dev, { fields: [text('big')] })).toMatchObject({ status: 409, body: { code: 'RETIRED_FIELDS_INSIDE' } });
    const [sections] = (await ok('GET', `${at}${id}/retired-fields/`, dev)) as Any[];
    await put(`${at}${id}/retired-fields/${sections.id}/restore/`, {});
    expect((await page(dev)).sections[0].fields).toEqual({ big: 'B', small: 'S' });
    expect(await prisma.retiredValue.count()).toBe(0);
  });

  test('A7: values taken out of a list go back to the rows they were in, also in a draft that was edited since', async () => {
    await change(dev, (s) => { s.fields[2].fields.push(text('note')); });
    await put('/v2/pages/', { page_type: 'tour', slug: 'paris', status: 'draft', fields: { title: 'Paris', days: [{ spot: 'A', note: 'n-a' }, { spot: 'B', note: 'n-b' }] } });
    await change(dev, (s) => { s.fields[2].fields.pop(); });
    const before = await prisma.pageVersion.count();
    await ok('PATCH', '/v2/pages/tour/paris/', dev, { status: 'draft', fields: { days: [{ spot: 'B' }, { spot: 'A' }] } });
    const inPlace = (await prisma.pageVersion.count()) === before;
    const id = await typeId(dev);
    const [note] = (await ok('GET', `${at}${id}/retired-fields/`, dev)) as Any[];
    await put(`${at}${id}/retired-fields/${note.id}/restore/`, {});
    const newest = await prisma.pageVersion.findFirstOrThrow({ where: { page: { slug: 'paris', organizationId: fx.env.aDev.id } }, orderBy: { versionNumber: 'desc' } });
    expect((newest.fields as Any).days, `draft saved in place: ${inPlace}`).toEqual([{ spot: 'B', note: 'n-b' }, { spot: 'A', note: 'n-a' }]);
  });

  test('A8: rows that look the same without the field get their own values back in a version saved since', async () => {
    await ok('PATCH', '/v2/pages/tour/rome/', dev, { status: 'published', fields: { days: [{ spot: 'Tiber' }, { spot: 'Appia' }] } });
    await change(dev, (s) => { s.fields[2].fields = [text('other')]; });
    await ok('PATCH', '/v2/pages/tour/rome/', dev, { status: 'published', fields: { price: '11' } });
    const id = await typeId(dev);
    const [spot] = (await ok('GET', `${at}${id}/retired-fields/`, dev)) as Any[];
    await put(`${at}${id}/retired-fields/${spot.id}/restore/`, {});
    expect((await page(dev)).days).toEqual([{ spot: 'Tiber' }, { spot: 'Appia' }]);
  });

  // ---------------------------------------------------------------- random histories, restored to any version

  // The whole file has to stay under the API's 1000 requests a minute: more runs of one group with REVIEW_ONLY=R1 REVIEW_RUNS=11 REVIEW_SEED=<n>
  const RUNS = Number(process.env.REVIEW_RUNS ?? 2);
  const SEED = Number(process.env.REVIEW_SEED ?? 1);
  // Not `title`: see A4
  const KEYS = ['big', 'small', 'head', 'sub', 'extra'];
  interface Thing { /** Where its fields are in what `save` takes renames for */ prefix?: string; retired?: string; base: string; fields: () => Promise<Any[]>; save: (fields: Any[], renames: Record<string, string>) => Promise<{ status: number; body: Any }>; organizationId: () => string }
  /** Random changes to a list of fields, then back to a random version: the content has to be what it was then */
  const history = async (thing: Thing, run: number, salt: number) => {
    let state = SEED * 7919 + run * 104729 + salt;
    const random = (n: number) => { state = (state * 48271) % 2147483647; return state % n; };
    const log: string[] = [];
    const newest = async () => ((await ok('GET', `${thing.base}/versions/`, dev)) as Any[])[0].number as number;
    const snaps = new Map<number, { content: Any; fields: Any[] }>();
    const snap = async () => { snaps.set(await newest(), { content: await content(thing.organizationId()), fields: await thing.fields() }); };
    await snap();
    const first = await newest();
    const length = 3 + random(7);
    for (let i = 0; i < length; i++) {
      const what = random(11);
      if (what === 0) {
        const gone = (await ok('GET', `${thing.retired ?? thing.base}/retired-fields/`, dev)) as Any[];
        if (!gone.length) continue;
        const one = gone[random(gone.length)];
        const key = random(2) ? one.key : KEYS[random(KEYS.length)];
        const r = await call('POST', `${thing.retired ?? thing.base}/retired-fields/${one.id}/restore/`, dev, { key });
        log.push(`put back ${one.path} as ${key}: ${r.status} ${r.status >= 300 ? r.body.code : ''}`);
        if (r.status >= 500) throw new Error(`${log.join('\n')}\n${JSON.stringify(r.body)}`);
        await snap();
        continue;
      }
      if (what === 1) {
        const number = first + random((await newest()) - first + 1);
        const r = await call('POST', `${thing.base}/versions/${number}/restore/`, dev, {});
        log.push(`restore ${number}: ${r.status} ${r.status >= 300 ? r.body.code : ''}`);
        if (r.status >= 500) throw new Error(`${log.join('\n')}\n${JSON.stringify(r.body)}`);
        await snap();
        continue;
      }
      const fields = await thing.fields();
      const lists = fields.filter((f: Any) => f.type === 'repeater');
      const rep = lists.length && random(3) === 0 ? lists[random(lists.length)] : null;
      const list = (rep ? rep.fields : fields) as Any[];
      const container = `${thing.prefix ?? ''}${rep ? `${rep.key}.` : ''}`;
      const renames: Record<string, string> = {};
      const f = list[random(list.length || 1)];
      const fixed = f && !['short_text', 'number', 'repeater'].includes(f.type);
      if (what < 5 && f && !fixed) {
        const to = f.type === 'repeater' ? ['days', 'legs', 'links'][random(3)]! : KEYS[random(KEYS.length)]!;
        if (list.some((x) => x.key === to)) continue;
        renames[`${container}${f.key}`] = to;
        log.push(`rename ${container}${f.key} to ${to}`);
        f.key = to;
      } else if (what < 8 && f && !fixed) { list.splice(list.indexOf(f), 1); log.push(`remove ${container}${f.key}`); }
      else if (what === 8 && f && f.type !== 'repeater' && !fixed) { f.type = f.type === 'number' ? 'short_text' : 'number'; log.push(`retype ${container}${f.key} to ${f.type}`); }
      else {
        const key = KEYS[random(KEYS.length)]!;
        if (list.some((x) => x.key === key)) continue;
        list.push(text(key));
        log.push(`add ${container}${key}`);
      }
      const r = await thing.save(fields, renames);
      if (r.status >= 500) throw new Error(`${log.join('\n')}\n${JSON.stringify(r.body)}`);
      if (r.status >= 300) log.push(`  refused: ${r.body.code}`);
      await snap();
    }
    const number = first + random((await newest()) - first + 1);
    const story = `seed ${SEED}, run ${run}, back to ${number} (first ${first}):\n${log.join('\n')}`;
    const preview = await call('POST', `${thing.base}/versions/${number}/preview/`, dev, {});
    const back = await call('POST', `${thing.base}/versions/${number}/restore/`, dev, {});
    if (process.env.REVIEW_LOG) appendFileSync(process.env.REVIEW_LOG, `${story}\n=> ${back.status} ${JSON.stringify(back.body).slice(0, 400)}\n\n`);
    expect(back.status, `${story}\n${JSON.stringify(back.body)}`).toBe(preview.status);
    if (back.status === 409) { expect(back.body.code, story).toBe('RETIRED_FIELDS_INSIDE'); return; }
    expect(back.status, `${story}\n${JSON.stringify(back.body)}`).toBe(200);
    expect(back.body.data, story).toEqual(preview.body.data.changes);
    expect(await thing.fields(), story).toEqual(snaps.get(number)!.fields);
    expect(await content(thing.organizationId()), story).toEqual(snaps.get(number)!.content);
  };
  const runs = Array.from({ length: RUNS }, (_, run) => run);
  /** Half of the runs put fields back through the page type's list of retired fields */
  const random5 = (run: number) => run % 2 === 1;

  describe('R1: a component that two page types share goes back to any version with its content', () => {
    (ONLY && ONLY !== 'R1' ? it.skip : it).each(runs)('run %i', async (run) => {
      await put(at, { name: 'About', slug: 'about', schema: { fields: [text('headline'), picker('hero'), { key: 'lead', type: 'component', component: 'hero' }] } });
      await put(at, { name: 'Bare', slug: 'bare', schema: { fields: [picker('hero')] } });
      await ok('PATCH', hero, dev, { fields: [...HERO, { key: 'links', type: 'repeater', fields: [text('label'), text('big')] }] });
      const block = (n: string) => ({ type: 'hero', fields: { big: `B${n}`, small: `S${n}`, links: [{ label: `L${n}`, big: `LB${n}` }, { label: `M${n}` }] } });
      await ok('PATCH', '/v2/pages/tour/rome/', dev, { status: 'published', fields: { sections: [block('1'), block('2')] } });
      await put('/v2/pages/', { page_type: 'about', slug: 'us', status: 'published', fields: { title: 'Us', headline: 'H', sections: [block('3')], lead: block('4').fields } });
      await put('/v2/pages/', { page_type: 'about', slug: 'old', status: 'published', fields: { title: 'Old', sections: [block('5')] } });
      await prisma.page.updateMany({ where: { organizationId: fx.env.aDev.id, slug: 'old' }, data: { deletedAt: new Date() } });
      await spread(fx.env.aDev.id, 'us', (f, which) => ({ ...f, sections: [block(which), block(`${which}2`)], lead: which === 'de' ? block('de-lead').fields : f.lead }));
      await history({
        base: '/v2/admin/components/hero', organizationId: () => fx.env.aDev.id,
        fields: async () => (await ok('GET', hero, dev)).fields as Any[],
        save: (fields, renames) => call('PATCH', hero, dev, { fields, renames }),
      }, run, 11);
    }, 60_000);
  });

  describe('R2: a collection goes back to any version with its content', () => {
    (ONLY && ONLY !== 'R2' ? it.skip : it).each(runs)('run %i', async (run) => {
      const c = await put('/v2/admin/collections/', { name: 'FAQ', key: 'faq', schema: { fields: [text('big'), text('small'), text('sub')] } });
      for (const n of ['1', '2', '3']) await put('/v2/content/', { key: 'faq', status: 'published', fields: { big: `B${n}`, small: `S${n}`, ...(n !== '2' && { sub: `U${n}` }) } });
      const items = await prisma.collectionItem.findMany({ where: { organizationId: fx.env.aDev.id }, include: { versions: true }, orderBy: { numericId: 'asc' } });
      const { id: _id, ...v } = items[0]!.versions[0]!;
      await prisma.collectionItemVersion.create({ data: { ...(v as Any), locale: 'de', fields: { big: 'Bde', sub: 'Ude' } } });
      await prisma.collectionItemVersion.create({ data: { ...(v as Any), versionNumber: v.versionNumber + 1, status: 'DRAFT', isDraft: true, fields: { big: 'Bdraft', small: 'Sdraft' } } });
      await prisma.collectionItem.update({ where: { id: items[2]!.id }, data: { deletedAt: new Date() } });
      const url = `/v2/admin/collections/${c.id}`;
      await history({
        base: url, organizationId: () => fx.env.aDev.id,
        fields: async () => (await ok('GET', url, dev)).schema.fields as Any[],
        save: (fields, renames) => call('PATCH', url, dev, { schema: { fields }, renames }),
      }, run, 23);
    }, 60_000);
  });

  describe('R3: a page type with languages, a draft and trash goes back to any version with its content', () => {
    (ONLY && ONLY !== 'R3' ? it.skip : it).each(runs)('run %i', async (run) => {
      await ok('PATCH', '/v2/pages/tour/rome/', dev, { status: 'published', fields: { days: [{ spot: 'Tiber' }, { spot: 'Appia' }] } });
      await put('/v2/pages/', { page_type: 'tour', slug: 'gone', status: 'published', fields: { title: 'Gone', price: '99', place: 'Trash', days: [{ spot: 'Bin' }] } });
      await prisma.page.updateMany({ where: { organizationId: fx.env.aDev.id, slug: 'gone' }, data: { deletedAt: new Date() } });
      await spread(fx.env.aDev.id, 'rome', (f, which) => ({ ...f, price: `p-${which}`, ...(which === 'de' ? { place: 'Platz' } : {}), days: [{ spot: `${which}1` }, { spot: `${which}2` }, {}] }));
      const id = await typeId(dev);
      await history({
        base: `${at}${id}`, organizationId: () => fx.env.aDev.id,
        fields: async () => (await schemaOf(dev)).fields as Any[],
        save: async (fields, renames) => call('PATCH', `${at}${id}`, dev, { schema: { ...(await schemaOf(dev)), fields, components: undefined }, renames }),
      }, run, 37);
    }, 60_000);
  });
  describe('R4: a page type goes back to any version with the content of a component of its own', () => {
    (ONLY && ONLY !== 'R4' ? it.skip : it).each(runs)('run %i', async (run) => {
      // Another type has the library's; this one gets its own, as an import leaves it
      await put(at, { name: 'About', slug: 'about', schema: { fields: [picker('hero')] } });
      const id = await typeId(dev);
      const own = { ...TOUR, components: { hero: { fields: [text('big'), text('small'), text('sub'), { key: 'links', type: 'repeater', fields: [text('label')] }] } } };
      await prisma.pageType.update({ where: { id }, data: { schema: own } });
      await change(dev, (s) => { s.fields[0].name = 'Price'; });
      expect((await ok('GET', hero, dev)).differs_in).toEqual(['tour']);
      const block = (n: string) => ({ type: 'hero', fields: { big: `B${n}`, small: `S${n}`, sub: `U${n}`, links: [{ label: `L${n}` }, { label: `M${n}` }] } });
      await ok('PATCH', '/v2/pages/tour/rome/', dev, { status: 'published', fields: { sections: [block('1'), block('2')] } });
      await spread(fx.env.aDev.id, 'rome', (f, which) => ({ ...f, sections: [block(which)] }));
      await history({
        base: `${at}${id}`, prefix: 'components.hero.', organizationId: () => fx.env.aDev.id,
        fields: async () => (await schemaOf(dev)).components.hero.fields as Any[],
        save: async (fields, renames) => { const read = await ok('GET', `${at}${id}`, dev); read.schema.components.hero.fields = fields; return call('PATCH', `${at}${id}`, dev, { schema: read.schema, renames, component_versions: read.component_versions }); },
      }, run, 41);
    }, 60_000);
  });

  describe('R5: a component changed through the only page type that has it goes back to any version with its content', () => {
    (ONLY && ONLY !== 'R5' ? it.skip : it).each(runs)('run %i', async (run) => {
      const id = await typeId(dev);
      await ok('PATCH', hero, dev, { fields: [...HERO, text('sub'), { key: 'links', type: 'repeater', fields: [text('label')] }] });
      const block = (n: string) => ({ type: 'hero', fields: { big: `B${n}`, small: `S${n}`, sub: `U${n}`, links: [{ label: `L${n}` }, { label: `M${n}` }] } });
      await ok('PATCH', '/v2/pages/tour/rome/', dev, { status: 'published', fields: { sections: [block('1'), block('2')] } });
      await spread(fx.env.aDev.id, 'rome', (f, which) => ({ ...f, sections: [block(which)] }));
      await history({
        base: '/v2/admin/components/hero', retired: random5(run) ? `${at}${id}` : '/v2/admin/components/hero', prefix: 'components.hero.', organizationId: () => fx.env.aDev.id,
        fields: async () => (await ok('GET', hero, dev)).fields as Any[],
        save: async (fields, renames) => { const read = await ok('GET', `${at}${id}`, dev); read.schema.components.hero.fields = fields; return call('PATCH', `${at}${id}`, dev, { schema: read.schema, renames, component_versions: read.component_versions }); },
      }, run, 43);
    }, 60_000);
  });
});
