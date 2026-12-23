/** Spec 079, 4.2: one component library per environment, shared by its page types. */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../../src/app.js';
import { prisma } from '../../src/shared/database/client.js';
import { getAuditWriter } from '../../src/shared/audit/writer.js';
import { exportPackage } from '../../src/modules/transfer/export.service.js';
import { importPackage } from '../../src/modules/transfer/import.service.js';
import type { LoomworkPackage } from '../../src/modules/transfer/package.types.js';
import { createAccessFixture, type AccessFixture } from './fixtures.js';

type Any = any; // eslint-disable-line @typescript-eslint/no-explicit-any
const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const text = (key: string, more: object = {}) => ({ key, type: 'short_text', ...more });
const picker = (...components: string[]) => ({ key: 'sections', type: 'component_picker', components });
const HERO = { name: 'Hero', fields: [text('big'), text('small'), { key: 'slides', type: 'repeater', fields: [text('label'), text('note')] }] };
const QUOTE = { fields: [text('said')] };
const block = (n: string) => ({ type: 'hero', fields: { big: `B${n}`, small: `S${n}`, slides: [{ label: `L${n}`, note: `N${n}` }] } });

describe('the component library (database)', () => {
  let app: FastifyInstance;
  let fx: AccessFixture;
  let org: string;
  let landing: string;
  let article: string;
  beforeAll(async () => { app = await buildApp({ logger: false }); await app.ready(); });
  afterAll(async () => app.close());

  const call = async (method: 'POST' | 'PATCH' | 'GET' | 'DELETE', url: string, payload?: object) => {
    const res = await app.inject({ method, url, headers: fx.bearer(fx.env.aDev.write), ...(payload && { payload }) });
    return { status: res.statusCode, body: (res.body ? res.json() : null) as Any, text: res.body };
  };
  const ok = async (...args: Parameters<typeof call>) => { const r = await call(...args); if (r.status >= 300) throw new Error(`${args[0]} ${args[1]} ${r.status} ${r.text.slice(0, 500)}`); return r.body; };
  const component = async (key: string) => (await ok('GET', `/v2/admin/components/${key}/`)).data as Any;
  const schemaOf = async (id: string) => (await ok('GET', `/v2/admin/page-types/${id}`)).data.schema as Any;
  const delivered = async (type: string, slug: string) => (await app.inject({ method: 'GET', url: `/v2/pages/${type}/${slug}/?auth_token=${fx.env.aDev.read}` })).json().data.fields as Any;
  const versions = async (slug: string) => (await prisma.pageVersion.findMany({ where: { page: { organizationId: org, slug } }, orderBy: { versionNumber: 'asc' } })).map((v) => v.fields as Any);
  const makeType = async (slug: string, schema: object) => (await ok('POST', '/v2/admin/page-types/', { name: slug, slug, schema })).data.id as string;
  const without = (key: string) => HERO.fields.filter((f) => f.key !== key);
  const own = async (id: string, fields: object[]) => { const s = await schemaOf(id); await prisma.pageType.update({ where: { id }, data: { schema: { ...s, components: { ...s.components, hero: { fields } } } } }); };

  beforeEach(async () => {
    fx = await createAccessFixture();
    org = fx.env.aDev.id;
    landing = await makeType('landing', { fields: [text('headline'), picker('hero', 'quote')], components: { hero: HERO, quote: QUOTE } });
    article = await makeType('article', { fields: [picker('hero')] });
    await ok('POST', '/v2/pages/', { page_type: 'landing', slug: 'home', status: 'published', fields: { title: 'Home', sections: [block('1'), { type: 'quote', fields: { said: 'Hi' } }] } });
    await ok('POST', '/v2/pages/', { page_type: 'article', slug: 'news', status: 'published', fields: { title: 'News', sections: [block('2')] } });
    await ok('PATCH', '/v2/pages/article/news/', { status: 'draft', fields: { title: 'Newer' } });
  });

  describe('page types and the library', () => {
    it('a type puts what it defines into the library, and another only has to name it', async () => {
      const { data } = await ok('GET', '/v2/admin/components/');
      expect(data.map((c: Any) => [c.key, c.name, c.used_by, c.differs_in])).toEqual([['hero', 'Hero', ['article', 'landing'], []], ['quote', null, ['landing'], []]]);
      expect((await schemaOf(article)).components).toEqual({ hero: HERO });
    });

    it('a read key reads it and cannot change it', async () => {
      const get = await app.inject({ method: 'GET', url: `/v2/admin/components/?auth_token=${fx.env.aDev.read}` });
      expect(get.statusCode).toBe(200);
      const post = await app.inject({ method: 'POST', url: '/v2/admin/components/', headers: fx.bearer(fx.env.aDev.read), payload: { key: 'x', fields: [] } });
      expect([401, 403]).toContain(post.statusCode);
    });

    it('refuses to change a shared component from one type, and changes one that only this type has', async () => {
      const s = await schemaOf(landing);
      const res = await call('PATCH', `/v2/admin/page-types/${landing}`, { schema: { ...s, components: { ...s.components, hero: { ...HERO, fields: without('small') } } } });
      expect(res.status).toBe(409);
      expect(res.body).toMatchObject({ code: 'COMPONENT_SHARED', details: { components: [{ key: 'hero', used_by: ['article'] }] } });
      expect((await versions('home'))[0].sections[0].fields.small).toBe('S1');

      // A component of the library is changed from a page type only by who says which version the copy is
      const edit = { schema: { ...s, components: { ...s.components, quote: { fields: [text('words')] } } }, renames: { 'components.quote.said': 'words' } };
      expect((await call('PATCH', `/v2/admin/page-types/${landing}`, edit)).body.code).toBe('STALE_MODEL');
      const read = (await call('GET', `/v2/admin/page-types/${landing}`)).body.data;
      expect(read.component_versions).toMatchObject({ quote: 1, hero: 1 });
      await ok('PATCH', `/v2/admin/page-types/${landing}`, { ...edit, component_versions: read.component_versions });
      expect((await component('quote')).fields).toEqual([text('words')]);
      expect((await delivered('landing', 'home')).sections[1].fields).toEqual({ words: 'Hi' });
    });

    it('refuses a new type with another definition of a component the library has', async () => {
      const res = await call('POST', '/v2/admin/page-types/', { name: 'X', slug: 'x', schema: { fields: [picker('hero')], components: { hero: { fields: [text('other')] } } } });
      expect([res.status, res.body.code]).toEqual([409, 'COMPONENT_DIFFERS']);
      expect((await call('POST', '/v2/admin/page-types/', { name: 'X', slug: 'x', schema: { fields: [picker('nothing')] } })).status).toBe(422);
    });
  });

  describe('changing a component', () => {
    it('previews over every type that shares it and changes nothing', async () => {
      const state = async () => JSON.stringify([await versions('home'), await versions('news'), await component('hero'), await prisma.retiredField.count()]);
      const before = await state();
      const { data } = await ok('POST', '/v2/admin/components/hero/preview/', { fields: [text('headline'), text('extra', { required: true }), HERO.fields[2]], renames: { big: 'headline' } });
      expect(data.changes).toMatchObject({
        renamed: [{ path: 'big', to: 'headline', items: 2, versions: 3 }], retired: [{ path: 'small', reason: 'removed', items: 2, versions: 3 }], added: ['extra'], items: 2, versions: 3,
        page_types: [{ slug: 'article', items: 1, versions: 2 }, { slug: 'landing', items: 1, versions: 1 }],
      });
      expect(data.refused_when_next_published).toMatchObject({ items: 2, by_problem: { required: 2 } });
      expect(data.warnings.join(' ')).toContain('"big"');
      expect(await state()).toBe(before);
    });

    it('renames and retires in the content of every type, and restores for all of them', async () => {
      const fields = [text('headline'), { ...HERO.fields[2], fields: [text('label')] }];
      const { changes } = await ok('PATCH', '/v2/admin/components/hero/', { fields, renames: { big: 'headline' } });
      expect(changes).toMatchObject({ items: 2, retired: [{ path: 'small' }, { path: 'slides.note' }] });
      for (const id of [landing, article]) expect((await schemaOf(id)).components.hero).toEqual({ name: 'Hero', fields });
      expect((await delivered('article', 'news')).sections[0].fields).toEqual({ headline: 'B2', slides: [{ label: 'L2' }] });
      expect((await versions('home'))[0].sections[0].fields).toEqual({ headline: 'B1', slides: [{ label: 'L1' }] });

      // A third type that shares it and has no values of its own
      const third = await makeType('third', { fields: [picker('hero')] });
      const { data: retired } = await ok('GET', '/v2/admin/components/hero/retired-fields/');
      expect(retired.map((r: Any) => [r.path, r.items, r.versions]).sort()).toEqual([['slides.note', 2, 3], ['small', 2, 3]]);
      const note = retired.find((r: Any) => r.key === 'note');
      expect((await ok('POST', `/v2/admin/components/hero/retired-fields/${note.id}/restore/`, {})).data).toEqual({ path: 'slides.note', items: 2, versions: 3 });
      expect((await delivered('article', 'news')).sections[0].fields.slides).toEqual([{ label: 'L2', note: 'N2' }]);
      const now = (await component('hero')).fields;
      expect(now[1].fields.map((f: Any) => f.key)).toEqual(['label', 'note']);
      for (const id of [landing, article, third]) expect((await schemaOf(id)).components.hero.fields).toEqual(now);

      const small = retired.find((r: Any) => r.key === 'small');
      expect((await call('DELETE', `/v2/admin/components/hero/retired-fields/${small.id}/?confirm=no`)).status).toBe(422);
      await ok('DELETE', `/v2/admin/components/hero/retired-fields/${small.id}/?confirm=small`);
      expect(await prisma.retiredField.count()).toBe(0);
    });

    it('a component field restored through one page type comes back in all of them', async () => {
      await ok('PATCH', '/v2/admin/components/hero/', { fields: without('small') });
      const [r] = (await ok('GET', `/v2/admin/page-types/${landing}/retired-fields/`)).data;
      expect((await ok('POST', `/v2/admin/page-types/${landing}/retired-fields/${r.id}/restore/`, {})).data).toMatchObject({ path: 'components.hero.small', items: 2 });
      expect((await delivered('article', 'news')).sections[0].fields.small).toBe('S2');
      expect((await component('hero')).differs_in).toEqual([]);
    });

    it('refuses unknown properties, fields that point nowhere and renames that do not fit, by their paths', async () => {
      expect((await call('PATCH', '/v2/admin/components/hero/', { fields: [{ ...text('a'), colour: 'red' }] })).text).toContain('fields[0].colour');
      const res = await call('PATCH', '/v2/admin/components/hero/', { fields: [{ key: 'r', type: 'reference', reference_type: 'collection', collection_key: 'none' }] });
      expect([res.status, res.text.includes('"fields[0].collection_key"')]).toEqual([422, true]);
      expect((await call('PATCH', '/v2/admin/components/hero/', { fields: HERO.fields, renames: { nope: 'x' } })).text).toContain('renames.nope');
      expect((await call('PATCH', '/v2/admin/components/hero/', { key: 'x', name: 'X' })).status).toBe(422);
    });

    it('records names in the audit log, never values', async () => {
      await ok('PATCH', '/v2/admin/components/hero/', { fields: without('small') });
      await getAuditWriter().flush();
      const row = await prisma.auditEvent.findFirstOrThrow({ where: { organizationId: org, action: 'schema.component.updated', outcome: 'success' } });
      expect(row.metadata).toMatchObject({ retired: ['small'], page_types: ['article', 'landing'] });
      expect(JSON.stringify(row)).not.toContain('S1');
    });
  });

  describe('its key', () => {
    it('is renamed in types, other components, blocks at any depth and retired fields', async () => {
      await ok('POST', '/v2/admin/components/', { key: 'group', fields: [{ key: 'parts', type: 'component_picker', components: ['hero'] }] });
      const s = await schemaOf(landing);
      await ok('PATCH', `/v2/admin/page-types/${landing}`, { schema: { ...s, fields: [s.fields[0], picker('hero', 'quote', 'group')] } });
      await ok('PATCH', '/v2/pages/landing/home/', { status: 'published', fields: { sections: [{ type: 'group', fields: { parts: [block('3')] } }, block('1')] } });
      await ok('PATCH', '/v2/admin/components/hero/', { fields: without('small') });

      const { data, renamed } = await ok('PATCH', '/v2/admin/components/hero/', { key: 'banner' });
      expect(renamed).toEqual({ from: 'hero', key: 'banner', items: 2, versions: 4, page_types: ['article', 'landing'] });
      expect(data).toMatchObject({ key: 'banner', used_by: ['article', 'landing'] });
      const sections = (await delivered('landing', 'home')).sections;
      expect([sections[0].fields.parts[0].type, sections[1].type]).toEqual(['banner', 'banner']);
      expect((await component('group')).fields[0].components).toEqual(['banner']);
      expect((await component('group')).differs_in).toEqual([]);
      expect((await call('GET', '/v2/admin/components/hero/')).status).toBe(404);
      const [r] = (await ok('GET', '/v2/admin/components/banner/retired-fields/')).data;
      await ok('POST', `/v2/admin/components/banner/retired-fields/${r.id}/restore/`, {});
      expect((await delivered('landing', 'home')).sections[1].fields.small).toBe('S1');
    });

    it('cannot be one that is taken', async () => {
      expect((await call('PATCH', '/v2/admin/components/hero/', { key: 'quote' })).body.code).toBe('COMPONENT_KEY_TAKEN');
    });
  });

  describe('a type with a definition of its own', () => {
    it('is listed, stays as it is when the library changes, and gets a key of its own', async () => {
      await own(landing, [text('big'), text('mine')]);
      expect((await component('hero')).differs_in).toEqual(['landing']);
      await ok('PATCH', '/v2/admin/components/hero/', { fields: without('small') });
      expect((await versions('home'))[0].sections[0].fields.small).toBe('S1');
      expect((await call('PATCH', '/v2/admin/components/hero/', { key: 'banner' })).body.code).toBe('COMPONENT_DIFFERS');

      const res = await ok('POST', `/v2/admin/page-types/${landing}/components/hero/separate/`, { key: 'hero_2' });
      expect(res.data).toEqual({ page_type: 'landing', from: 'hero', key: 'hero_2', items: 1, versions: 1 });
      expect((await delivered('landing', 'home')).sections[0].type).toBe('hero_2');
      expect((await delivered('article', 'news')).sections[0].type).toBe('hero');
      expect(await component('hero_2')).toMatchObject({ used_by: ['landing'], differs_in: [], fields: [text('big'), text('mine')] });
      expect((await component('hero')).used_by).toEqual(['article']);
    });

    it('or takes the library\'s, with its content', async () => {
      await own(landing, [...HERO.fields, text('mine')]);
      const { hero: _own, ...components } = (await schemaOf(landing)).components;
      await ok('PATCH', `/v2/admin/page-types/${landing}`, { schema: { ...(await schemaOf(landing)), components } });
      expect((await component('hero')).differs_in).toEqual([]);
    });
  });

  describe('deleting', () => {
    it('is refused while something offers it, and asks for its key while pages hold it', async () => {
      const used = await call('DELETE', '/v2/admin/components/quote/');
      expect(used.body).toMatchObject({ code: 'COMPONENT_IN_USE', details: { page_types: ['landing'], components: [] } });
      const s = await schemaOf(landing);
      await ok('PATCH', `/v2/admin/page-types/${landing}`, { schema: { ...s, fields: [s.fields[0], picker('hero')] } });
      const held = await call('DELETE', '/v2/admin/components/quote/');
      expect(held.body).toMatchObject({ code: 'COMPONENT_HAS_CONTENT', details: { items: 1, examples: [{ slug: 'home', page_type: 'landing' }] } });
      expect((await ok('DELETE', '/v2/admin/components/quote/?confirm=quote')).data).toEqual({ key: 'quote', items: 1 });
      expect(Object.keys((await schemaOf(landing)).components)).toEqual(['hero']);
      expect((await versions('home'))[0].sections[1]).toEqual({ type: 'quote', fields: { said: 'Hi' } });
    });
  });

  describe('packages', () => {
    const empty = async () => { await prisma.page.deleteMany({}); await prisma.pageType.deleteMany({}); await prisma.component.deleteMany({}); };
    const keys = async () => (await prisma.component.findMany({ where: { organizationId: org }, orderBy: { key: 'asc' } })).map((c) => c.key);

    it('carry the library, also a component no type uses', async () => {
      await ok('POST', '/v2/admin/components/', { key: 'spare', fields: [text('x')] });
      const pkg = await exportPackage(org);
      expect(pkg.components!.map((c) => c.key)).toEqual(['hero', 'quote', 'spare']);
      expect(pkg.manifest!.sections.components!.items).toBe(3);
      await empty();
      const report = await importPackage(org, pkg);
      expect(report.components).toEqual({ created: 3, updated: 0, skipped: 0 });
      expect(await keys()).toEqual(['hero', 'quote', 'spare']);
      expect((await exportPackage(org, { items: ['page:article/news'] })).components!.map((c) => c.key)).toEqual(['hero']);
      expect((await exportPackage(org, { items: ['component:spare'] })).components!.map((c) => c.key)).toEqual(['spare']);
    });

    it('from before there was a library still import, and fill it', async () => {
      const { components: _none, ...old } = structuredClone(await exportPackage(org)) as LoomworkPackage;
      delete old.manifest!.sections.components;
      await empty();
      await importPackage(org, { ...old, version: 1 } as LoomworkPackage);
      expect(await keys()).toEqual(['hero', 'quote']);
      expect((await delivered('article', 'news')).sections[0].fields.small).toBe('S2');
    });

    it('never change a page type they do not hold: a definition that differs stays the arriving type\'s own', async () => {
      const pkg = structuredClone(await exportPackage(org, { items: ['page:landing/home'] })) as Any;
      pkg.version = 1; delete pkg.manifest;
      pkg.components[0].fields = pkg.page_types[0].schema.components.hero.fields = [...HERO.fields, text('new')];
      const report = await importPackage(org, pkg);
      expect(report.warnings.join(' ')).toContain('hero');
      expect(await component('hero')).toMatchObject({ differs_in: ['landing'], fields: HERO.fields });
      expect((await schemaOf(article)).components.hero).toEqual(HERO);
      // With every type that has it in the package, the library follows
      const all = structuredClone(await exportPackage(org, { items: ['page_types'] })) as Any;
      all.version = 1; delete all.manifest;
      for (const c of [all.components.find((x: Any) => x.key === 'hero'), ...all.page_types.map((t: Any) => t.schema.components.hero)]) c.fields = [text('big')];
      expect((await importPackage(org, all)).components).toMatchObject({ updated: 1 });
      expect(await component('hero')).toMatchObject({ differs_in: [], fields: [text('big')] });
    });

    it('Replace puts the library back as it was', async () => {
      const pkg = await exportPackage(org, { complete: true });
      await ok('POST', '/v2/admin/components/', { key: 'later', fields: [] });
      await ok('PATCH', '/v2/admin/components/hero/', { fields: without('small') });
      await importPackage(org, pkg, { mode: 'replace' });
      expect(await keys()).toEqual(['hero', 'quote']);
      expect((await component('hero')).fields).toEqual(HERO.fields);
      expect((await delivered('article', 'news')).sections[0].fields.small).toBe('S2');
    });
  });

  describe('moving to the library', () => {
    const migration = fs.readFileSync(path.join(REPO, 'api/prisma/migrations/20270109000000_component_library/migration.sql'), 'utf8');
    const fill = migration.slice(migration.indexOf('INSERT INTO "Component"'));

    it('takes the definition most types have, and changes no type', async () => {
      const type = (slug: string, fields: object[] | null) => prisma.pageType.create({ data: { organizationId: org, slug, name: slug, schema: { fields: [], ...(fields && { components: { hero: { fields } } }) } as Any } });
      await type('a', [text('odd')]); await type('b', null);
      const before = await prisma.pageType.findMany({ orderBy: { id: 'asc' } });
      await prisma.component.deleteMany({});
      await prisma.$executeRawUnsafe(fill);
      expect(await component('hero')).toMatchObject({ name: 'Hero', fields: HERO.fields, differs_in: ['a'], used_by: ['article', 'landing'] });
      expect(await prisma.pageType.findMany({ orderBy: { id: 'asc' } })).toEqual(before);
    });

    it.each(fs.readdirSync(path.join(REPO, 'samples/dist')).filter((f) => f.endsWith('.loomwork.json')))('no answer changes for %s', async (file) => {
      const pkg = JSON.parse(fs.readFileSync(path.join(REPO, 'samples/dist', file), 'utf8')) as LoomworkPackage;
      await prisma.page.deleteMany({}); await prisma.pageType.deleteMany({}); await prisma.component.deleteMany({});
      await importPackage(org, { ...pkg, media: [] });
      const answers = async () => {
        const urls = ['/v2/admin/page-types/', ...pkg.pages.filter((p) => p.page_type).slice(0, 25).map((p) => `/v2/pages/${p.page_type}/${p.slug}/?levels=2`)];
        return Promise.all(urls.map(async (url) => (await app.inject({ method: 'GET', url, headers: fx.bearer(fx.env.aDev.write) })).body));
      };
      await prisma.component.deleteMany({});
      const before = await answers();
      await prisma.$executeRawUnsafe(fill);
      const library = (await ok('GET', '/v2/admin/components/')).data as Any[];
      expect(library.length).toBeGreaterThan(5);
      expect(library.flatMap((c) => c.differs_in)).toEqual([]);
      expect(await answers()).toEqual(before);
    });
  });
});
