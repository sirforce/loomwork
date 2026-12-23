/** Spec 079, 4.4: a change to a page type or collection takes its content along, in every version. */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../../src/app.js';
import { prisma } from '../../src/shared/database/client.js';
import { getAuditWriter } from '../../src/shared/audit/writer.js';
import { exportPackage } from '../../src/modules/transfer/export.service.js';
import { importPackage } from '../../src/modules/transfer/import.service.js';
import { createAccessFixture, type AccessFixture } from './fixtures.js';

const text = (key: string, more: object = {}) => ({ key, type: 'short_text', ...more });
const SCHEMA = {
  fields: [
    text('headline', { name: 'Headline' }), text('price'), text('photo', { type: 'media' }),
    { key: 'days', type: 'repeater', fields: [text('place'), text('note')] },
    { key: 'sections', type: 'component_picker', components: ['hero'] },
  ],
  components: { hero: { fields: [text('big'), text('small')] } },
  seo: { url_pattern: '/tours/{slug}', title_template: '{item.price} {title}', json_ld_map: { price: 'fields.price' } },
};
type Any = any; // eslint-disable-line @typescript-eslint/no-explicit-any

describe('changing a type that has content (database)', () => {
  let app: FastifyInstance;
  let fx: AccessFixture;
  let org: string;
  let typeId: string;
  beforeAll(async () => { app = await buildApp({ logger: false }); await app.ready(); });
  afterAll(async () => app.close());

  const call = async (method: 'POST' | 'PATCH' | 'GET' | 'DELETE', url: string, payload?: object) => {
    const res = await app.inject({ method, url, headers: fx.bearer(fx.env.aDev.write), ...(payload && { payload }) });
    return { status: res.statusCode, body: (res.body ? res.json() : null) as Any, text: res.body };
  };
  const ok = async (...args: Parameters<typeof call>) => { const r = await call(...args); if (r.status >= 300) throw new Error(`${args[0]} ${args[1]} ${r.status} ${r.text.slice(0, 500)}`); return r.body; };
  const schemaNow = async () => (await ok('GET', `/v2/admin/page-types/${typeId}`)).data.schema as Any;
  const edited = async (edit: (s: Any) => void) => { const s = await schemaNow(); edit(s); return s; };
  /** As a client that read the type first: with the versions of the components its copies are */
  const patch = async (edit: (s: Any) => void, renames?: object) => ok('PATCH', `/v2/admin/page-types/${typeId}`, { schema: await edited(edit), ...(renames && { renames }), component_versions: (await ok('GET', `/v2/admin/page-types/${typeId}`)).data.component_versions });
  const versions = async (slug = 'rome') => (await prisma.pageVersion.findMany({ where: { page: { organizationId: org, slug } }, orderBy: { versionNumber: 'asc' } })).map((v) => v.fields as Any);
  const delivered = async (slug = 'rome') => (await app.inject({ method: 'GET', url: `/v2/pages/tour/${slug}/?auth_token=${fx.env.aDev.read}` })).json().data.fields as Any;
  const retired = async () => (await ok('GET', `/v2/admin/page-types/${typeId}/retired-fields/`)).data as Any[];
  const drop = (key: string) => (s: Any) => { s.fields = s.fields.filter((f: Any) => f.key !== key); };
  const save = (fields: object, status = 'published', slug = 'rome') => ok('PATCH', `/v2/pages/tour/${slug}/`, { status, fields });

  beforeEach(async () => {
    fx = await createAccessFixture();
    org = fx.env.aDev.id;
    typeId = (await ok('POST', '/v2/admin/page-types/', { name: 'Tour', slug: 'tour', schema: SCHEMA })).data.id;
    await ok('POST', '/v2/pages/', { page_type: 'tour', slug: 'rome', status: 'published', fields: { title: 'Rome', headline: 'Old', price: '10', photo: '/a.jpg', days: [{ place: 'Forum', note: 'n1' }, { place: 'Tiber' }], sections: [{ type: 'hero', fields: { big: 'B', small: 'S' } }] } });
    await save({ headline: 'New' });
    await save({ price: '12' }, 'draft');
    await ok('POST', '/v2/pages/', { page_type: 'tour', slug: 'empty', status: 'draft', fields: { title: 'Empty' } });
  });

  it('previews a change with counts and changes nothing', async () => {
    const before = JSON.stringify([await schemaNow(), await versions()]);
    const schema = await edited((s) => { s.fields[1].key = 'cost'; s.fields[0].required = true; drop('photo')(s); s.fields.push(text('extra')); });
    const { data } = await ok('POST', `/v2/admin/page-types/${typeId}/preview/`, { schema, renames: { price: 'cost' } });
    expect(data.changes).toMatchObject({
      renamed: [{ path: 'price', to: 'cost', items: 1, versions: 3 }], retired: [{ path: 'photo', reason: 'removed', items: 1, versions: 3 }], added: ['extra'], items: 1, versions: 3,
    });
    expect(data.refused_when_next_published).toMatchObject({ items: 1, by_problem: { required: 1 }, examples: [{ slug: 'empty', problems: [{ path: 'headline', code: 'required' }] }] });
    expect(data.warnings.join(' ')).toContain('"price"');
    expect(JSON.stringify([await schemaNow(), await versions()])).toBe(before);
    expect(await prisma.retiredField.count()).toBe(0);
  });

  it('a rename moves the values in every version, and SEO and review notes with them', async () => {
    const page = await prisma.page.findFirstOrThrow({ where: { slug: 'rome' } });
    await ok('PATCH', '/v2/pages/tour/rome/', { status: 'draft', seo: { description: 'From {item.price}' } });
    await prisma.contentNote.create({ data: { organizationId: org, contentType: 'PAGE', contentId: page.id, anchorField: 'fields.price', type: 'question', body: 'ok?', author: { type: 'api_key', name: 'Key' } } as never });
    const { data, changes } = await patch((s) => { s.fields[1].key = 'cost'; }, { price: 'cost' });
    expect(changes).toMatchObject({ renamed: [{ path: 'price', to: 'cost', items: 1 }], retired: [] });
    expect((await versions()).map((f) => [f.cost, 'price' in f])).toEqual([['10', false], ['10', false], ['12', false], ['12', false]]);
    expect((await delivered()).cost).toBe('10');
    expect(data.schema.seo).toMatchObject({ title_template: '{item.cost} {title}', json_ld_map: { price: 'fields.cost' } });
    expect((await prisma.pageVersion.findFirstOrThrow({ where: { pageId: page.id }, orderBy: { versionNumber: 'desc' } })).seo).toMatchObject({ description: 'From {item.cost}' });
    expect(await prisma.contentNote.findFirst()).toMatchObject({ anchorField: 'fields.cost' });
    // An editor that was open meanwhile sends the old key: refused, not lost in a field nobody sees
    expect((await call('PATCH', '/v2/pages/tour/rome/', { status: 'draft', fields: { price: '13' } })).status).toBe(422);
  });

  it('renames inside repeaters and blocks, and two fields into each other', async () => {
    await patch((s) => { s.fields[3].key = 'legs'; s.fields[3].fields[0].key = 'town'; s.components.hero.fields.forEach((f: Any) => { f.key = f.key === 'big' ? 'small' : 'big'; }); }, { days: 'legs', 'days.place': 'town', 'components.hero.big': 'small', 'components.hero.small': 'big' });
    for (const f of await versions()) {
      expect(f.legs).toEqual([{ town: 'Forum', note: 'n1' }, { town: 'Tiber' }]);
      expect(f.sections).toEqual([{ type: 'hero', fields: { small: 'B', big: 'S' } }]);
    }
  });

  it('a removed field leaves the content and comes back with its values, also to what was saved since', async () => {
    const { changes } = await patch(drop('photo'));
    expect(changes.retired).toMatchObject([{ path: 'photo', items: 1, versions: 3 }]);
    expect('photo' in (await delivered())).toBe(false);
    expect(await retired()).toMatchObject([{ path: 'photo', key: 'photo', reason: 'removed', items: 1, versions: 3, definition: { type: 'media' } }]);
    await save({ headline: 'Since' });
    expect((await call('PATCH', '/v2/pages/tour/rome/', { status: 'draft', fields: { photo: '/b.jpg' } })).status).toBe(422);

    const res = await ok('POST', `/v2/admin/page-types/${typeId}/retired-fields/${(await retired())[0].id}/restore/`, {});
    expect(res.data).toEqual({ path: 'photo', items: 1, versions: 4 });
    expect((await versions()).map((f) => f.photo)).toEqual(['/a.jpg', '/a.jpg', '/a.jpg', '/a.jpg']);
    expect((await schemaNow()).fields.at(-1)).toEqual({ key: 'photo', type: 'media' });
    expect(await retired()).toEqual([]);
    expect((await versions('empty')).map((f) => 'photo' in f)).toEqual([false]);
  });

  it('a value cleared before the field was removed stays cleared', async () => {
    await save({ photo: '' });
    await patch(drop('photo'));
    await save({ headline: 'Since' });
    await ok('POST', `/v2/admin/page-types/${typeId}/retired-fields/${(await retired())[0].id}/restore/`, {});
    expect((await versions()).slice(-2).map((f) => f.photo ?? '')).toEqual(['', '']);
  });

  it('inside a repeater, values go back to the entry they were in, also when entries moved or their list was renamed', async () => {
    await patch((s) => { s.fields[3].fields = [text('place')]; });
    await patch((s) => { s.fields[3].key = 'legs'; }, { days: 'legs' });
    expect(await retired()).toMatchObject([{ path: 'legs.note' }]);
    await save({ legs: [{ place: 'Tiber' }, { place: 'Forum' }, { place: 'New' }] });
    await ok('POST', `/v2/admin/page-types/${typeId}/retired-fields/${(await retired())[0].id}/restore/`, {});
    const all = await versions();
    expect(all[0].legs).toEqual([{ place: 'Forum', note: 'n1' }, { place: 'Tiber' }]);
    expect(all.at(-1).legs).toEqual([{ place: 'Tiber' }, { place: 'Forum', note: 'n1' }, { place: 'New' }]);
  });

  it('what a type change does: text becomes markup, one reference a list, and what does not fit is retired', async () => {
    await save({ headline: 'a < b' });
    const { changes } = await patch((s) => { s.fields[0].type = 'wysiwyg'; s.fields[1].type = 'number'; s.fields[2].multiple = true; });
    expect(changes).toMatchObject({ converted: [{ path: 'headline', to: 'wysiwyg' }, { path: 'photo' }], retired: [{ path: 'price', reason: 'type_changed' }] });
    expect(await delivered()).toMatchObject({ headline: '<p>a &lt; b</p>', photo: ['/a.jpg'] });
    const [field] = await retired();
    expect((await call('POST', `/v2/admin/page-types/${typeId}/retired-fields/${field.id}/restore/`, {})).body.code).toBe('FIELD_KEY_TAKEN');
    await ok('POST', `/v2/admin/page-types/${typeId}/retired-fields/${field.id}/restore/`, { key: 'price_text' });
    expect((await versions())[0].price_text).toBe('10');
  });

  it('purging needs the key typed, and deletes the values', async () => {
    await patch(drop('photo'));
    const url = `/v2/admin/page-types/${typeId}/retired-fields/${(await retired())[0].id}/`;
    expect((await call('DELETE', url)).status).toBe(422);
    expect((await ok('DELETE', `${url}?confirm=photo`)).data).toEqual({ path: 'photo', items: 1, versions: 3 });
    expect([await prisma.retiredField.count(), await prisma.retiredValue.count()]).toEqual([0, 0]);
  });

  it('keeps retired values whole: a list with some inside it is not removed under them', async () => {
    await patch((s) => { s.fields[3].fields = [text('place')]; });
    const res = await call('PATCH', `/v2/admin/page-types/${typeId}`, { schema: await edited(drop('days')) });
    expect([res.status, res.body.code]).toEqual([409, 'RETIRED_FIELDS_INSIDE']);
    expect((await versions())[0].days).toHaveLength(2);
  });

  it('a refused change changes nothing; a label or a new field touches no content', async () => {
    const before = JSON.stringify(await versions());
    for (const [edit, renames] of [[() => undefined, { price: 'cost' }], [(s: Any) => { s.fields[1].key = 'cost'; }, { nope: 'cost' }]] as const) {
      expect((await call('PATCH', `/v2/admin/page-types/${typeId}`, { schema: await edited(edit), renames })).status).toBe(422);
    }
    expect((await call('PATCH', `/v2/admin/page-types/${typeId}`, { renames: { price: 'cost' } })).status).toBe(422);
    expect((await patch((s) => { s.fields[1].name = 'Cost'; s.fields.push(text('extra')); })).changes).toMatchObject({ items: 0, versions: 0, added: ['extra'] });
    expect(JSON.stringify(await versions())).toBe(before);
  });

  it('a backup holds retired fields with their values, and brings them back', async () => {
    await patch((s) => { drop('photo')(s); s.fields.find((f: Any) => f.key === 'days').fields = [text('place')]; });
    const pkg = await exportPackage(org, { includeMedia: 'reference', complete: true });
    const list = (await retired()).map(({ id: _id, ...r }) => r);
    for (const f of await retired()) await ok('DELETE', `/v2/admin/page-types/${typeId}/retired-fields/${f.id}/?confirm=${f.key}`);
    await importPackage(org, pkg, { mode: 'replace' });
    typeId = (await prisma.pageType.findFirstOrThrow({ where: { organizationId: org, slug: 'tour' } })).id;
    const back = await retired();
    expect(back.map(({ id: _id, ...r }) => r)).toEqual(list);
    for (const f of back) await ok('POST', `/v2/admin/page-types/${typeId}/retired-fields/${f.id}/restore/`, {});
    expect((await versions())[0]).toMatchObject({ photo: '/a.jpg', days: [{ place: 'Forum', note: 'n1' }, { place: 'Tiber' }] });
  });

  it('works the same for collections, and the audit log names fields, never values', async () => {
    const { data } = await ok('POST', '/v2/admin/collections/', { name: 'FAQ', key: 'faq', schema: { fields: [text('question'), text('answer')] } });
    await ok('POST', '/v2/content/', { key: 'faq', status: 'published', fields: { question: 'Why?', answer: 'vermilion' } });
    const { changes } = await ok('PATCH', `/v2/admin/collections/${data.id}`, { schema: { fields: [text('ask')] }, renames: { question: 'ask' } });
    expect(changes).toMatchObject({ renamed: [{ path: 'question', to: 'ask', items: 1 }], retired: [{ path: 'answer', items: 1 }] });
    expect((await prisma.collectionItemVersion.findFirstOrThrow()).fields).toEqual({ ask: 'Why?' });
    const list = (await ok('GET', `/v2/admin/collections/${data.id}/retired-fields/`)).data;
    expect(JSON.stringify(list)).not.toContain('vermilion');
    await ok('POST', `/v2/admin/collections/${data.id}/retired-fields/${list[0].id}/restore/`, {});
    expect((await prisma.collectionItemVersion.findFirstOrThrow()).fields).toEqual({ ask: 'Why?', answer: 'vermilion' });
    await getAuditWriter().flush();
    const events = await prisma.auditEvent.findMany({ where: { action: { startsWith: 'schema.collection' } } });
    expect(events.map((e) => e.action).sort()).toEqual(['schema.collection.created', 'schema.collection.field_restored', 'schema.collection.updated']);
    expect(events.find((e) => e.action === 'schema.collection.updated')!.metadata).toMatchObject({ renamed: ['question -> ask'], retired: ['answer'], items: 1 });
    expect(JSON.stringify(events)).not.toContain('vermilion');
  });
});
