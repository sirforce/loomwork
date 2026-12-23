/**
 * Spec 079, security: who can reach the content model routes, across organizations,
 * environments, keys and roles, and what odd input does. Each test says what it expects of a sound system.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../../src/app.js';
import { prisma } from '../../src/shared/database/client.js';
import { createAccessFixture, type AccessFixture } from './fixtures.js';

type Any = any; // eslint-disable-line @typescript-eslint/no-explicit-any
type Headers = Record<string, string>;
type Method = 'GET' | 'POST' | 'PATCH' | 'DELETE';
const text = (key: string, more: object = {}) => ({ key, type: 'short_text', ...more });
const picker = (...components: string[]) => ({ key: 'sections', type: 'component_picker', components });
const TOUR = { fields: [text('price'), text('place'), picker('hero')], components: { hero: { fields: [text('big'), text('small')] } } };
const FAQ = { fields: [text('question'), text('answer')] };
const SECRET = 'S3CRET-VALUE-7731';

describe('the content model routes and who may use them (database)', () => {
  let app: FastifyInstance;
  let fx: AccessFixture;
  let dev: Headers;
  let other: Headers;
  let typeId: string;
  let collectionId: string;
  let retiredId: string;
  beforeAll(async () => { app = await buildApp({ logger: false }); await app.ready(); });
  afterAll(async () => app.close());

  const call = async (method: Method, url: string, headers: Headers, payload?: unknown) => {
    const res = await app.inject({ method, url, headers, ...(payload !== undefined && { payload: payload as object }) });
    let body: Any = {};
    try { body = res.body ? res.json() : {}; } catch { body = { raw: res.body.slice(0, 300) }; }
    return { status: res.statusCode, body, raw: res.body };
  };
  const ok = async (...args: Parameters<typeof call>) => { const r = await call(...args); if (r.status >= 300) throw new Error(`${args[0]} ${args[1]} ${r.status} ${JSON.stringify(r.body).slice(0, 600)}`); return r.body.data ?? r.body; };
  const snapshot = async (organizationId: string) => JSON.stringify([
    await prisma.pageType.findMany({ where: { organizationId }, orderBy: { slug: 'asc' }, select: { slug: true, name: true, schema: true } }),
    await prisma.collection.findMany({ where: { organizationId }, orderBy: { key: 'asc' }, select: { key: true, name: true, schema: true } }),
    await prisma.component.findMany({ where: { organizationId }, orderBy: { key: 'asc' }, select: { key: true, name: true, fields: true } }),
    await prisma.retiredField.count({ where: { organizationId } }),
    await prisma.modelVersion.count({ where: { organizationId } }),
    await prisma.pageVersion.findMany({ where: { page: { organizationId } }, orderBy: { id: 'asc' }, select: { fields: true } }),
  ]);

  beforeEach(async () => {
    fx = await createAccessFixture();
    dev = fx.bearer(fx.env.aDev.write);
    other = fx.bearer(fx.env.bDev.write);
    typeId = (await ok('POST', '/v2/admin/page-types/', dev, { name: 'Tour', slug: 'tour', schema: TOUR })).id;
    collectionId = (await ok('POST', '/v2/admin/collections/', dev, { name: 'FAQ', key: 'faq', schema: FAQ })).id;
    await ok('POST', '/v2/pages/', dev, { page_type: 'tour', slug: 'rome', status: 'published', fields: { title: 'Rome', price: SECRET, place: 'Forum', sections: [{ type: 'hero', fields: { big: SECRET, small: 'S' } }] } });
    // Version 2 of the type: `place` is retired, with a value
    await ok('PATCH', `/v2/admin/page-types/${typeId}`, dev, { schema: { fields: [text('price'), picker('hero')] } });
    retiredId = (await ok('GET', `/v2/admin/page-types/${typeId}/retired-fields/`, dev))[0].id;
  });

  /** Every route of spec 079 that names a thing of A-Dev, with whether it changes something */
  const routes = (): Array<[Method, string, unknown?]> => [
    ['GET', `/v2/admin/page-types/${typeId}`],
    ['GET', `/v2/admin/page-types/${typeId}/usage/`],
    ['GET', `/v2/admin/page-types/${typeId}/versions/`],
    ['GET', `/v2/admin/page-types/${typeId}/versions/1/`],
    ['GET', `/v2/admin/page-types/${typeId}/versions/compare/?from=1&to=2`],
    ['GET', `/v2/admin/page-types/${typeId}/retired-fields/`],
    ['POST', `/v2/admin/page-types/${typeId}/preview/`, { schema: { fields: [] } }],
    ['POST', `/v2/admin/page-types/${typeId}/versions/1/preview/`, {}],
    ['POST', `/v2/admin/page-types/${typeId}/versions/1/restore/`, {}],
    ['POST', `/v2/admin/page-types/${typeId}/retired-fields/${retiredId}/restore/`, {}],
    ['DELETE', `/v2/admin/page-types/${typeId}/retired-fields/${retiredId}/?confirm=place`],
    ['POST', `/v2/admin/page-types/${typeId}/components/hero/separate/`, { key: 'mine' }],
    ['PATCH', `/v2/admin/page-types/${typeId}`, { schema: { fields: [] } }],
    ['DELETE', `/v2/admin/page-types/${typeId}`],
    ['GET', `/v2/admin/collections/${collectionId}`],
    ['GET', `/v2/admin/collections/${collectionId}/usage/`],
    ['GET', `/v2/admin/collections/${collectionId}/versions/`],
    ['GET', `/v2/admin/collections/${collectionId}/versions/1/`],
    ['GET', `/v2/admin/collections/${collectionId}/retired-fields/`],
    ['POST', `/v2/admin/collections/${collectionId}/preview/`, { schema: { fields: [] } }],
    ['POST', `/v2/admin/collections/${collectionId}/versions/1/preview/`, {}],
    ['POST', `/v2/admin/collections/${collectionId}/versions/1/restore/`, {}],
    ['PATCH', `/v2/admin/collections/${collectionId}`, { schema: { fields: [] } }],
    ['DELETE', `/v2/admin/collections/${collectionId}`],
    ['GET', '/v2/admin/components/hero/'],
    ['GET', '/v2/admin/components/hero/usage/'],
    ['GET', '/v2/admin/components/hero/versions/'],
    ['GET', '/v2/admin/components/hero/versions/1/'],
    ['GET', '/v2/admin/components/hero/retired-fields/'],
    ['POST', '/v2/admin/components/hero/preview/', { fields: [] }],
    ['POST', '/v2/admin/components/hero/versions/1/preview/', {}],
    ['POST', '/v2/admin/components/hero/versions/1/restore/', {}],
    ['PATCH', '/v2/admin/components/hero/', { fields: [] }],
    ['PATCH', '/v2/admin/components/hero/', { key: 'banner' }],
    ['DELETE', '/v2/admin/components/hero/?confirm=hero'],
  ];

  it('1: a write key of another organization, or of another environment of the same tenant, reaches nothing by id or key', async () => {
    const before = await snapshot(fx.env.aDev.id);
    for (const headers of [other, fx.bearer(fx.env.aProd.write), fx.as('bOwner', 'bDev')!, fx.as('aOwner', 'aProd')!]) {
      for (const [method, url, body] of routes()) {
        const r = await call(method, url, headers, body);
        expect([method, url, r.status]).toEqual([method, url, 404]);
        expect(r.raw).not.toContain(SECRET);
        expect(r.raw).not.toContain('place');
      }
    }
    expect(await snapshot(fx.env.aDev.id)).toBe(before);
  });

  it("2: an organization's own type with another's retired field or version is not found", async () => {
    const mine = (await ok('POST', '/v2/admin/page-types/', other, { name: 'Tour', slug: 'tour', schema: { fields: [text('price'), text('place')] } })).id;
    const before = await snapshot(fx.env.aDev.id);
    expect((await call('POST', `/v2/admin/page-types/${mine}/retired-fields/${retiredId}/restore/`, other, {})).status).toBe(404);
    expect((await call('DELETE', `/v2/admin/page-types/${mine}/retired-fields/${retiredId}/?confirm=place`, other)).status).toBe(404);
    // Version 2 exists only for A's type of the same slug
    expect((await call('GET', `/v2/admin/page-types/${mine}/versions/2/`, other)).status).toBe(404);
    expect((await call('POST', `/v2/admin/page-types/${mine}/versions/2/restore/`, other, {})).status).toBe(404);
    // A collection's id on the page type routes, and the other way round
    expect((await call('GET', `/v2/admin/page-types/${collectionId}/versions/`, dev)).status).toBe(404);
    expect((await call('POST', `/v2/admin/collections/${collectionId}/retired-fields/${retiredId}/restore/`, dev, {})).status).toBe(404);
    expect(await snapshot(fx.env.aDev.id)).toBe(before);
    // base_version says nothing of another organization's versions
    const stale = await call('PATCH', `/v2/admin/page-types/${mine}`, other, { schema: { fields: [text('price')] }, base_version: 2 });
    expect(stale.status).toBe(409);
    expect(stale.body.details?.current_version ?? stale.body.error?.details?.current_version).toBe(1);
  });

  it('3: a read key reads the definitions and nothing else of the content model', async () => {
    const read = { ...fx.bearer(fx.env.aDev.read) };
    const query = (url: string) => `${url}${url.includes('?') ? '&' : '?'}auth_token=${fx.env.aDev.read}`;
    const open = new Set([`/v2/admin/page-types/${typeId}`, `/v2/admin/collections/${collectionId}`, '/v2/admin/components/hero/']);
    const before = await snapshot(fx.env.aDev.id);
    for (const [method, url, body] of routes()) {
      for (const r of [await call(method, url, read, body), await call(method, query(url), {}, body)]) {
        if (method === 'GET' && open.has(url)) expect([url, r.status]).toEqual([url, 200]);
        else expect([method, url, r.status === 401 || r.status === 403]).toEqual([method, url, true]);
        expect(r.raw).not.toContain(SECRET);
      }
    }
    expect(await snapshot(fx.env.aDev.id)).toBe(before);
    const listed = await call('GET', '/v2/admin/components/', read);
    expect(listed.status).toBe(200);
    expect(Object.keys(listed.body.data[0]).sort()).toEqual(['created_at', 'description', 'differs_in', 'fields', 'key', 'name', 'updated_at', 'used_by', 'version']);
  });

  it('4: a Viewer and an Editor, as the Admin UI signs them, read the model and change nothing (the new routes)', async () => {
    const before = await snapshot(fx.env.aDev.id);
    const legacy = (method: Method, url: string) => method !== 'GET' && /^\/v2\/admin\/(page-types|collections)\/[^/]+$/.test(url);
    for (const who of [fx.as('aViewer', 'aDev')!, fx.as('aEditor', 'aDev')!, fx.as('demoVisitor', 'aDev')!]) {
      for (const [method, url, body] of routes().filter(([m, u]) => !legacy(m, u))) {
        const r = await call(method, url, who, body);
        if (method === 'GET') expect([url, r.status]).toEqual([url, 200]);
        else expect([method, url, r.status]).toEqual([method, url, 403]);
      }
      expect((await call('POST', '/v2/admin/components/', who, { key: 'extra', fields: [] })).status).toBe(403);
    }
    expect(await snapshot(fx.env.aDev.id)).toBe(before);
  });

  it('5: a signed Viewer or Editor is refused by the API itself on create, update and delete of page types and collections', async () => {
    const refused: string[] = [];
    for (const person of ['aViewer', 'aEditor'] as const) {
      const who = fx.as(person, 'aDev')!;
      const own = (await ok('POST', '/v2/admin/collections/', dev, { name: 'Own', key: `own-${person.toLowerCase()}`, schema: FAQ })).id as string;
      const tries: Array<[Method, string, unknown?]> = [
        ['POST', '/v2/admin/page-types/', { name: `By ${person}`, slug: `by-${person.toLowerCase()}`, schema: { fields: [] } }],
        ['POST', '/v2/admin/collections/', { name: `By ${person}`, key: `by-${person.toLowerCase()}`, schema: { fields: [text('title')] } }],
        ['PATCH', `/v2/admin/page-types/${typeId}`, { schema: { fields: [] } }],
        ['PATCH', `/v2/admin/collections/${own}`, { schema: { fields: [text('question')] } }],
        ['DELETE', `/v2/admin/collections/${own}`],
      ];
      for (const [method, url, body] of tries) {
        const r = await call(method, url, who, body);
        if (r.status !== 403) refused.push(`${person} ${method} ${url.replace(typeId, ':id').replace(own, ':id')} -> ${r.status}`);
      }
    }
    expect(refused).toEqual([]);
  });

  it('6: the demo visitor (masked) sees no address of who saved a version, in any answer', async () => {
    await ok('PATCH', `/v2/admin/page-types/${typeId}`, fx.as('aAdmin', 'aDev')!, { name: 'Tours' });
    const masked = { ...fx.as('demoVisitor', 'aDev')!, 'x-loomwork-mask-personal-data': 'true' };
    for (const [method, url] of routes().filter(([m]) => m === 'GET')) {
      const r = await call(method, url, masked);
      expect([url, r.raw.includes('admin@a.test')]).toEqual([url, false]);
    }
    const versions = await call('GET', `/v2/admin/page-types/${typeId}/versions/`, masked);
    expect(JSON.stringify(versions.body)).toContain('"type":"person"');
  });

  it('6b: a stale save that asks for masked personal data is not told the address of who saved', async () => {
    await ok('PATCH', `/v2/admin/page-types/${typeId}`, fx.as('aAdmin', 'aDev')!, { name: 'Tours' });
    const stale = await call('PATCH', `/v2/admin/page-types/${typeId}`, { ...dev, 'x-loomwork-mask-personal-data': 'true' }, { schema: { fields: [text('price')] }, base_version: 1 });
    expect(stale.status).toBe(409);
    expect([stale.raw.includes('admin@a.test')]).toEqual([false]);
  });

  it('7: answers, audit entries and webhooks about a change carry names of fields, never a value', async () => {
    const admin = fx.as('aAdmin', 'aDev')!;
    const seen: string[] = [];
    const keep = (r: { raw: string }) => { seen.push(r.raw); return r; };
    keep(await call('POST', `/v2/admin/page-types/${typeId}/preview/`, admin, { schema: { fields: [{ key: 'price', type: 'number' }, picker('hero')] } }));
    keep(await call('PATCH', `/v2/admin/page-types/${typeId}`, admin, { schema: { fields: [{ key: 'price', type: 'number' }, picker('hero')] } }));
    keep(await call('GET', `/v2/admin/page-types/${typeId}/retired-fields/`, admin));
    keep(await call('POST', '/v2/admin/components/hero/preview/', admin, { fields: [text('small')] }));
    keep(await call('PATCH', '/v2/admin/components/hero/', admin, { fields: [text('small')] }));
    keep(await call('GET', '/v2/admin/components/hero/retired-fields/', admin));
    keep(await call('GET', '/v2/admin/components/hero/usage/', admin));
    keep(await call('POST', `/v2/admin/page-types/${typeId}/versions/1/preview/`, admin, {}));
    keep(await call('POST', `/v2/admin/page-types/${typeId}/versions/1/restore/`, admin, {}));
    keep(await call('GET', `/v2/admin/page-types/${typeId}/versions/compare/?from=1&to=3`, admin));
    keep(await call('DELETE', '/v2/admin/components/hero/', admin));
    expect(seen.some((s) => s.includes('price'))).toBe(true);
    for (const s of seen) expect(s).not.toContain(SECRET);
    await new Promise((resolve) => setTimeout(resolve, 300));
    const audit = JSON.stringify(await prisma.auditEvent.findMany({ where: { organizationId: fx.env.aDev.id } }));
    expect(audit).toContain('schema.page_type.version_restored');
    expect(audit).toContain('schema.component.updated');
    expect(audit).not.toContain(SECRET);
    expect(JSON.stringify(await prisma.modelVersion.findMany({ where: { organizationId: fx.env.aDev.id } }))).not.toContain(SECRET);
  });

  it('8: keys that are names of what every object has do no harm', async () => {
    // `__proto__` and friends as keys of renames and components: refused, or without effect
    const raw = (body: string, url: string, method: Method = 'PATCH') => app.inject({ method, url, headers: { ...dev, 'content-type': 'application/json' }, payload: body });
    const a = await raw(`{"schema":{"fields":[{"key":"price","type":"short_text"}]},"renames":{"__proto__":"price","constructor":"price"}}`, `/v2/admin/page-types/${typeId}`);
    expect(a.statusCode).toBeGreaterThanOrEqual(400);
    expect(a.statusCode).toBeLessThan(500);
    const b = await raw(`{"schema":{"fields":[],"components":{"__proto__":{"fields":[]}}}}`, `/v2/admin/page-types/${typeId}`);
    expect(b.statusCode).toBeLessThan(500);
    expect(({} as Any).fields).toBeUndefined();
    expect(({} as Any).price).toBeUndefined();
    const c = await raw(`{"key":"__proto__","fields":[]}`, '/v2/admin/components/', 'POST');
    expect(c.statusCode).toBe(400);
  });

  it('9: "constructor" as a component key is held to the rules of any other key', async () => {
    // The library gets a component "constructor" through one type
    const first = await call('POST', '/v2/admin/page-types/', dev, { name: 'One', slug: 'one', schema: { fields: [{ key: 'sections', type: 'component_picker', components: ['constructor'] }], components: { constructor: { fields: [text('a')] } } } });
    expect(first.status).toBe(201);
    // A second type that never had it sends another definition under the key: any other key is refused (409 COMPONENT_DIFFERS)
    const control = await call('POST', '/v2/admin/page-types/', dev, { name: 'Two', slug: 'two', schema: { fields: [picker('hero')], components: { hero: { fields: [text('other')] } } } });
    expect(control.status).toBe(409);
    const made = await ok('POST', '/v2/admin/page-types/', dev, { name: 'Three', slug: 'three', schema: { fields: [text('x')] } });
    const second = await call('PATCH', `/v2/admin/page-types/${made.id}`, dev, { schema: { fields: [text('x'), { key: 'sections', type: 'component_picker', components: ['constructor'] }], components: { constructor: { fields: [text('b')] } } } });
    expect([second.status, second.body.code ?? second.body.error?.code]).toEqual([409, 'COMPONENT_DIFFERS']);
  });

  it('10: a field with the key "constructor" is required like any other', async () => {
    const made = await call('POST', '/v2/admin/collections/', dev, { name: 'Odd', key: 'odd', schema: { fields: [text('constructor', { required: true }), text('other', { required: true })] } });
    expect(made.status).toBe(201);
    const control = await call('POST', '/v2/content/odd/', dev, { status: 'published', fields: { title: 'T', constructor: 'c' } });
    const without = await call('POST', '/v2/content/odd/', dev, { status: 'published', fields: { title: 'T', other: 'o' } });
    // Both leave out one required field: they are answered alike
    expect(without.status).toBe(control.status);
  });

  it('11: a very deep schema is refused as a bad request, not answered with a server error', async () => {
    const depth = 6000;
    const body = `{"key":"deep","fields":[${'{"key":"a","type":"repeater","fields":['.repeat(depth)}${']}'.repeat(depth)}]}`;
    expect(body.length).toBeLessThan(1_000_000);
    const r = await app.inject({ method: 'POST', url: '/v2/admin/components/', headers: { ...dev, 'content-type': 'application/json' }, payload: body });
    expect(await prisma.component.count({ where: { organizationId: fx.env.aDev.id, key: 'deep' } })).toBe(0);
    expect([r.statusCode, r.body.slice(0, 200)]).toEqual([400, expect.any(String)]);
  });

  const nest = (n: number): Any => (n === 0 ? [text('leaf')] : [{ key: 'a', type: 'repeater', fields: nest(n - 1) }]);
  it('12a: a schema deeper than the database stores is refused as a bad request', async () => {
    const made = await call('POST', '/v2/admin/components/', dev, { key: 'deep', fields: nest(300) });
    expect([made.status, JSON.stringify(made.body).slice(0, 200)]).toEqual([400, expect.any(String)]);
  });

  it('12: a deep schema that is accepted does not break the routes that read it', async () => {
    const made = await call('POST', '/v2/admin/components/', dev, { key: 'deep', fields: nest(9) });
    expect(made.status).toBe(201);
    for (const url of ['/v2/admin/components/', '/v2/admin/components/deep/usage/', '/v2/admin/components/deep/versions/', `/v2/admin/page-types/${typeId}`]) {
      expect([url, (await call('GET', url, dev)).status]).toEqual([url, 200]);
    }
    expect((await call('POST', '/v2/admin/components/deep/preview/', dev, { fields: [] })).status).toBe(200);
  });

  it('13: a sync package whose model section, components or renames were changed after it was made is refused', async () => {
    const prod = fx.bearer(fx.env.aProd.write);
    const build = async () => {
      const manifest = await ok('GET', '/v2/admin/sync/manifest/', dev);
      const all = (await ok('POST', '/v2/admin/sync/compare/', prod, { manifest })).things as Any[];
      const wanted = all.filter((t) => t.state !== 'only_target' && t.state !== 'same').map((t) => t.key);
      const built = await ok('POST', '/v2/admin/sync/package/', dev, { items: wanted, have: all.filter((t) => t.state !== 'only_source').map((t) => t.key) });
      return { ...built, manifest, confirm: 'a-prod', arrive: 'keep' };
    };
    // The target has the type as it was, with a value in `price`
    await ok('POST', '/v2/admin/page-types/', prod, { name: 'Tour', slug: 'tour', schema: { fields: [text('price'), picker('hero')], components: { hero: { fields: [text('big'), text('small')] } } } });
    await ok('POST', '/v2/pages/', prod, { page_type: 'tour', slug: 'paris', status: 'published', fields: { title: 'Paris', price: '99', sections: [] } });
    await ok('PATCH', `/v2/admin/page-types/${typeId}`, dev, { schema: { fields: [text('cost'), picker('hero')] }, renames: { price: 'cost' } });
    const before = await snapshot(fx.env.aProd.id);

    const good = await build();
    expect(good.sync.model).toBeDefined();
    const tampered: Array<[string, (run: Any) => void]> = [
      ['no model section', (run) => { delete run.sync.model; }],
      ['a rename taken out', (run) => { run.sync.model.renames = []; }],
      ['a rename changed', (run) => { run.sync.model.renames.push({ origin_key: 'x'.repeat(24), kind: 'component', key: 'hero', renamed_from: null, renames: { big: '' }, created_at: new Date().toISOString() }); }],
      ['a component changed', (run) => { (run.package.components ??= []).push({ key: 'hero', name: null, description: null, fields: [] }); }],
      ['a page type changed', (run) => { run.package.page_types[0].schema.fields = []; }],
      ['no signature', (run) => { run.sync.signature = ''; }],
    ];
    for (const [what, change] of tampered) {
      const run = structuredClone(good);
      change(run);
      const r = await call('POST', '/v2/admin/sync/run/', prod, run);
      expect([what, r.status]).toEqual([what, 422]);
    }
    // Made for another environment's eyes: A's package sent to B
    const foreign = await call('POST', '/v2/admin/sync/run/', other, { ...structuredClone(good), confirm: 'b-dev' });
    expect(foreign.status).toBeGreaterThanOrEqual(400);
    expect(await snapshot(fx.env.aProd.id)).toBe(before);
    expect(await snapshot(fx.env.bDev.id)).toBe(await snapshot(fx.env.bDev.id));
    // And as it was made, it runs: the rename is carried
    const done = await call('POST', '/v2/admin/sync/run/', prod, good);
    expect(done.status).toBe(200);
    expect((await ok('GET', '/v2/pages/tour/paris/', prod)).fields.cost).toBe('99');
  });

  it("14: an Editor's copy of one page to another environment does not change the model there", async () => {
    const prod = fx.bearer(fx.env.aProd.write);
    await ok('POST', '/v2/admin/page-types/', prod, { name: 'Tour', slug: 'tour', schema: { fields: [text('price'), picker('hero')], components: { hero: { fields: [text('big'), text('small')] } } } });
    await ok('POST', '/v2/pages/', prod, { page_type: 'tour', slug: 'paris', status: 'published', fields: { title: 'Paris', price: '99', sections: [{ type: 'hero', fields: { big: 'B', small: 'S' } }] } });
    // In the source the field and a component field are renamed
    await ok('PATCH', `/v2/admin/page-types/${typeId}`, dev, { schema: { fields: [text('cost'), picker('hero')] }, renames: { price: 'cost' } });
    await ok('PATCH', '/v2/admin/components/hero/', dev, { fields: [text('title'), text('small')], renames: { big: 'title' } });
    const model = async () => JSON.stringify([
      await prisma.pageType.findMany({ where: { organizationId: fx.env.aProd.id }, select: { schema: true } }),
      await prisma.component.findMany({ where: { organizationId: fx.env.aProd.id }, select: { key: true, fields: true } }),
      await prisma.retiredField.count({ where: { organizationId: fx.env.aProd.id } }),
      (await prisma.pageVersion.findFirst({ where: { page: { organizationId: fx.env.aProd.id, slug: 'paris' } }, orderBy: { versionNumber: 'desc' } }))?.fields,
    ]);
    const before = await model();
    const manifest = await ok('GET', '/v2/admin/sync/manifest/', dev);
    const all = (await ok('POST', '/v2/admin/sync/compare/', prod, { manifest })).things as Any[];
    const rome = all.find((t) => t.kind === 'page' && String(t.title ?? t.key).toLowerCase().includes('rome')) ?? all.find((t) => t.kind === 'page' && t.state === 'only_source');
    expect(rome).toBeDefined();
    const built = await ok('POST', '/v2/admin/sync/package/', dev, { items: [rome.key], have: all.filter((t) => t.state !== 'only_source').map((t) => t.key) });
    // The Editor is an Editor in the target for this test
    const editor = fx.asRole('aEditor', 'aProd', 'EDITOR');
    const r = await call('POST', '/v2/admin/sync/run/', editor, { ...built, manifest, confirm: 'a-prod', arrive: 'draft' });
    expect(r.status).toBeLessThan(500);
    expect(await model()).toBe(before);
  });
});
