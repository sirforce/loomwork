/**
 * Spec 079, step 1: the API keeps a page type or collection whole, or refuses it. Nothing is dropped.
 *
 * Every sample's types and collections go through the routes, and through the MCP tools, and are read back
 * unchanged.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { FastifyInstance } from 'fastify';

vi.hoisted(() => {
  process.env.MCP_ENABLED = 'true';
});

import { resetConfigCache } from '../../src/config/index.js';
import { resetEnvCache } from '../../src/config/env.js';
import { buildApp } from '../../src/app.js';
import { prisma } from '../../src/shared/database/client.js';
import { CATALOG_COLLECTIONS } from '../../src/modules/commerce/catalog-template.js';
import { createAccessFixture, type AccessFixture } from './fixtures.js';

type Schema = { fields: Array<Record<string, unknown>>; components?: Record<string, unknown>; seo?: unknown };
type PageType = { slug: string; name: string; schema: Schema };
type Collection = { key: string; name: string; schema: Schema };

const SAMPLES = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../samples');
const samples = fs
  .readdirSync(SAMPLES)
  .map((name) => ({ name, file: path.join(SAMPLES, name, 'content/schema.json') }))
  .filter(({ file }) => fs.existsSync(file))
  .map(({ name, file }) => {
    const model = JSON.parse(fs.readFileSync(file, 'utf8')) as { page_types?: PageType[]; collections?: Collection[] };
    return { name, pageTypes: model.page_types ?? [], collections: model.collections ?? [] };
  });

describe('the content model through the API (database)', () => {
  let app: FastifyInstance;
  let fx: AccessFixture;
  let auth: Record<string, string>;
  let origin: string;

  // Every type of every sample, several requests each (the MCP tools read the model before they write)
  const limit = process.env.RATE_LIMIT_MAX;
  beforeAll(async () => {
    process.env.RATE_LIMIT_MAX = '10000';
    resetEnvCache();
    resetConfigCache();
    app = await buildApp({ logger: false });
    origin = await app.listen({ port: 0, host: '127.0.0.1' });
  });
  afterAll(async () => {
    await app.close();
    if (limit === undefined) delete process.env.RATE_LIMIT_MAX;
    else process.env.RATE_LIMIT_MAX = limit;
    resetEnvCache();
    resetConfigCache();
  });
  beforeEach(async () => {
    fx = await createAccessFixture();
    auth = fx.bearer(fx.env.aDev.write);
    // Only what a test makes: the fixture's own types would collide with the samples'
    await prisma.page.deleteMany({});
    await prisma.collectionItem.deleteMany({});
    await prisma.pageType.deleteMany({});
    await prisma.collection.deleteMany({});
  });

  const call = async (method: 'GET' | 'POST' | 'PATCH', url: string, payload?: object) => {
    const res = await app.inject({ method, url, headers: auth, ...(payload && { payload }) });
    return { status: res.statusCode, body: res.json(), text: res.body };
  };
  const make = async (url: string, payload: object) => {
    const res = await call('POST', url, payload);
    expect(res.status, res.text).toBe(201);
    return res.body.data as { id: string; schema: Schema };
  };
  const pageType = (schema: object, slug = 'thing') => call('POST', '/v2/admin/page-types/', { name: 'Thing', slug, schema });
  const collection = (schema: object, key = 'things') => call('POST', '/v2/admin/collections/', { name: 'Things', key, schema });
  const mcp = async (name: string, args: object) => {
    // Over a socket: the transport writes to the raw response, which `inject` does not fully stand in for
    const res = await fetch(`${origin}/mcp`, {
      method: 'POST',
      headers: { ...auth, 'content-type': 'application/json', accept: 'application/json, text/event-stream', 'mcp-protocol-version': '2025-06-18' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }),
    });
    const result = ((await res.json()) as { result: unknown }).result as { isError?: boolean; content: Array<{ text: string }> };
    return { ok: !result.isError, text: result.content[0]!.text };
  };

  /** Types refer to each other both ways, so each exists (empty) before any names another */
  async function shells(sample: (typeof samples)[number]) {
    const ids = new Map<string, string>();
    for (const c of sample.collections) ids.set(`c:${c.key}`, (await make('/v2/admin/collections/', { name: c.name, key: c.key, schema: { fields: [] } })).id);
    for (const t of sample.pageTypes) ids.set(`p:${t.slug}`, (await make('/v2/admin/page-types/', { name: t.name, slug: t.slug, schema: { fields: [] } })).id);
    return ids;
  }

  it('has samples to test with', () => {
    expect(samples.length).toBeGreaterThanOrEqual(8);
  });

  for (const sample of samples) {
    it(`keeps every type of ${sample.name} on create and on update`, async () => {
      const ids = await shells(sample);
      for (const c of sample.collections) {
        const patched = await call('PATCH', `/v2/admin/collections/${ids.get(`c:${c.key}`)}`, { schema: c.schema });
        expect(patched.status, `${c.key}: ${patched.text}`).toBe(200);
        expect((await call('GET', `/v2/admin/collections/${ids.get(`c:${c.key}`)}`)).body.data.schema).toEqual(c.schema);
        const made = await make('/v2/admin/collections/', { name: c.name, key: `${c.key}-copy`, schema: c.schema });
        expect((await call('GET', `/v2/admin/collections/${made.id}`)).body.data.schema).toEqual(c.schema);
      }
      for (const t of sample.pageTypes) {
        const patched = await call('PATCH', `/v2/admin/page-types/${ids.get(`p:${t.slug}`)}`, { schema: t.schema });
        expect(patched.status, `${t.slug}: ${patched.text}`).toBe(200);
        expect((await call('GET', `/v2/admin/page-types/${ids.get(`p:${t.slug}`)}`)).body.data.schema).toEqual(t.schema);
        const made = await make('/v2/admin/page-types/', { name: t.name, slug: `${t.slug}-copy`, schema: t.schema });
        expect((await call('GET', `/v2/admin/page-types/${made.id}`)).body.data.schema).toEqual(t.schema);
      }
    });

    it(`keeps every type of ${sample.name} through the MCP tools`, async () => {
      await shells(sample);
      for (const c of sample.collections) {
        const made = await mcp('create_collection', { name: c.name, key: `${c.key}-copy`, ...c.schema });
        expect(made.ok, `${c.key}: ${made.text}`).toBe(true);
        expect((await prisma.collection.findFirstOrThrow({ where: { key: `${c.key}-copy` } })).schema).toEqual(c.schema);
      }
      for (const t of sample.pageTypes) {
        const made = await mcp('create_page_type', { name: t.name, slug: `${t.slug}-copy`, ...t.schema });
        expect(made.ok, `${t.slug}: ${made.text}`).toBe(true);
        expect((await prisma.pageType.findFirstOrThrow({ where: { slug: `${t.slug}-copy` } })).schema).toEqual(t.schema);
        const updated = await mcp('update_page_type', { slug: t.slug, ...t.schema });
        expect(updated.ok, `${t.slug}: ${updated.text}`).toBe(true);
        expect((await prisma.pageType.findFirstOrThrow({ where: { slug: t.slug } })).schema).toEqual(t.schema);
      }
    });
  }

  it('keeps the commerce catalog', async () => {
    for (const c of CATALOG_COLLECTIONS) await make('/v2/admin/collections/', { name: c.name, key: c.key, schema: { fields: [] } });
    for (const c of CATALOG_COLLECTIONS) {
      const made = await make('/v2/admin/collections/', { name: c.name, key: `${c.key}-copy`, schema: c.schema });
      expect(made.schema).toEqual(c.schema);
    }
  });

  it('refuses an unknown property of a field, naming it, wherever the field is', async () => {
    const field = { key: 'title', type: 'short_text' };
    const top = await pageType({ fields: [field, field, { ...field, colour: 'red' }] });
    expect(top.status).toBe(400);
    expect(Object.keys(top.body.details.errors)).toEqual(['schema.fields[2].colour']);

    const nested = await pageType({ fields: [{ key: 'rows', type: 'repeater', fields: [{ ...field, colour: 'red' }] }] });
    expect(nested.status).toBe(400);
    expect(Object.keys(nested.body.details.errors)).toEqual(['schema.fields[0].fields[0].colour']);

    const inComponent = await pageType({ fields: [], components: { hero: { name: 'Hero', fields: [{ ...field, colour: 'red' }] } } });
    expect(inComponent.status).toBe(400);
    expect(Object.keys(inComponent.body.details.errors)).toEqual(['schema.components.hero.fields[0].colour']);

    const ofSchema = await pageType({ fields: [], component: {} });
    expect(ofSchema.status).toBe(400);
    expect(Object.keys(ofSchema.body.details.errors)).toEqual(['schema.component']);

    const inCollection = await collection({ fields: [{ ...field, colour: 'red' }] });
    expect(inCollection.status).toBe(400);
    expect(Object.keys(inCollection.body.details.errors)).toEqual(['schema.fields[0].colour']);

    expect(await prisma.pageType.count()).toBe(0);
    expect(await prisma.collection.count()).toBe(0);
  });

  it('refuses an unknown SEO property of a type, naming it, and leaves the stored type as it was', async () => {
    const seo = { url_pattern: '/{slug}/', sitemap: { include: true } };
    const made = await pageType({ fields: [], seo });
    expect(made.status, made.text).toBe(201);
    const typo = await call('PATCH', `/v2/admin/page-types/${made.body.data.id}`, { schema: { fields: [], seo: { ...seo, titel_template: 'x' } } });
    expect(typo.status).toBe(400);
    expect(Object.keys(typo.body.details.errors)).toEqual(['schema.seo.titel_template']);
    expect((await prisma.pageType.findFirstOrThrow({ where: { slug: 'thing' } })).schema).toEqual({ fields: [], seo });

    const inCollection = await collection({ fields: [], seo: { sitemap: { frequency: 'daily' } } });
    expect(inCollection.status).toBe(400);
    expect(Object.keys(inCollection.body.details.errors)).toEqual(['schema.seo.sitemap.frequency']);

    const viaMcp = await mcp('update_page_type', { slug: 'thing', seo: { titel_template: 'x' } });
    expect(viaMcp.ok).toBe(false);
    expect(viaMcp.text).toContain('schema.seo.titel_template');
  });

  it('refuses component fields in a collection, nested ones and definitions included', async () => {
    expect((await collection({ fields: [{ key: 'a', type: 'component' }] })).status).toBe(400);
    expect((await collection({ fields: [{ key: 'a', type: 'repeater', fields: [{ key: 'b', type: 'component_picker' }] }] })).status).toBe(400);
    expect((await collection({ fields: [], components: { hero: { fields: [] } } })).status).toBe(400);
  });

  it('refuses a reference to a component, collection or page type that does not exist', async () => {
    const res = await pageType({
      fields: [
        { key: 'sections', type: 'component_picker', components: ['hero', 'gone'] },
        { key: 'top', type: 'component', component: 'missing' },
        { key: 'rows', type: 'repeater', fields: [{ key: 'faq', type: 'reference', reference_type: 'collection', collection_key: 'nowhere' }] },
      ],
      components: { hero: { fields: [{ key: 'link', type: 'reference', reference_type: 'page', page_type: 'nothing' }] } },
    });
    expect(res.status).toBe(422);
    expect(Object.keys(res.body.details.errors).sort()).toEqual([
      'schema.components.hero.fields[0].page_type',
      'schema.fields[0].components[1]',
      'schema.fields[1].component',
      'schema.fields[2].fields[0].collection_key',
    ]);
    expect((await collection({ fields: [{ key: 'a', type: 'reference', reference_type: 'page', page_type: 'nothing' }] })).status).toBe(422);
  });

  it('does not count a type of another environment as existing', async () => {
    await prisma.collection.create({ data: { organizationId: fx.env.aProd.id, key: 'faq', name: 'FAQ', schema: { fields: [] } } });
    expect((await pageType({ fields: [{ key: 'a', type: 'reference', reference_type: 'collection', collection_key: 'faq' }] })).status).toBe(422);
  });

  it('allows a reference to the type itself, to any page type, and an open one', async () => {
    const fields = [
      { key: 'parent', type: 'reference', reference_type: 'page', page_type: 'thing' },
      { key: 'any', type: 'reference', reference_type: 'page', page_type: '*' },
      { key: 'open', type: 'reference' },
    ];
    expect((await pageType({ fields })).status).toBe(201);
    expect((await collection({ fields: [{ key: 'parent', type: 'reference', reference_type: 'collection', collection_key: 'things' }] })).status).toBe(201);
  });

  it('lets a type be saved again after something it refers to was deleted, but takes no new broken reference', async () => {
    const broken = { key: 'faq', type: 'reference', reference_type: 'collection', collection_key: 'deleted' };
    const { id } = await prisma.pageType.create({
      data: { organizationId: fx.env.aDev.id, slug: 'old', name: 'Old', schema: { fields: [broken] } },
    });
    expect((await call('PATCH', `/v2/admin/page-types/${id}`, { schema: { fields: [{ ...broken, name: 'Questions' }] } })).status).toBe(200);
    expect((await call('PATCH', `/v2/admin/page-types/${id}`, { schema: { fields: [broken, { ...broken, key: 'other', collection_key: 'also_gone' }] } })).status).toBe(422);
  });

  it('stores what was sent, without adding properties', async () => {
    const schema = { fields: [{ key: 'size', type: 'dropdown', options: [{ label: 'Small', value: 's' }, 'Large'] }] };
    const made = await pageType(schema);
    expect(made.status, made.text).toBe(201);
    expect(made.body.data.schema).toEqual(schema);
  });

  it('an MCP change of the SEO settings alone keeps the components', async () => {
    const schema = { fields: [{ key: 'sections', type: 'component_picker', components: ['hero'] }], components: { hero: { name: 'Hero', fields: [{ key: 'title', type: 'short_text' }] } } };
    expect((await pageType(schema)).status).toBe(201);
    const res = await mcp('update_page_type', { slug: 'thing', seo: { url_pattern: '/{slug}/' } });
    expect(res.ok, res.text).toBe(true);
    expect((await prisma.pageType.findFirstOrThrow({ where: { slug: 'thing' } })).schema).toEqual({ ...schema, seo: { url_pattern: '/{slug}/' } });
  });
});
