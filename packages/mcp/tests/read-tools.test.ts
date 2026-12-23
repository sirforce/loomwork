import { describe, expect, it } from 'vitest';
import { API, MODEL, READ, WRITE, connect, json, meta, type Recorded } from './helpers.js';

const READ_TOOLS = ['describe_content_model', 'get_content', 'get_form', 'get_seo', 'list_components', 'list_content', 'list_forms', 'search_content'];
const WRITE_TOOLS = [
  'content_report',
  'list_retired_fields',
  'restore_retired_field',
  'update_collection',
  'add_content_note',
  'content_notes',
  'create_collection',
  'create_component',
  'update_component',
  'create_draft',
  'create_page_type',
  'export_content',
  'form_report',
  'form_submissions',
  'publish',
  'seo_audit',
  'set_visitor_access',
  'share_cards_list',
  'share_cards_redraw',
  'update_draft',
  'update_page_type',
  'upload_media',
];

describe('tool registration and the write-key gate', () => {
  it('registers only the read tools with a read key', async () => {
    const { client } = await connect({});
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name).sort()).toEqual(READ_TOOLS);
  });

  it('registers the write tools when a write key is configured', async () => {
    const { client } = await connect({}, { writeToken: WRITE });
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name).sort()).toEqual([...READ_TOOLS, ...WRITE_TOOLS].sort());
  });

  it('marks read tools read-only and publish/update tools destructive', async () => {
    const { client } = await connect({}, { writeToken: WRITE });
    const { tools } = await client.listTools();
    const by = Object.fromEntries(tools.map((t) => [t.name, t]));
    for (const n of READ_TOOLS) expect(by[n]!.annotations).toMatchObject({ readOnlyHint: true, destructiveHint: false });
    for (const n of ['publish', 'update_draft', 'update_page_type', 'update_component']) {
      expect(by[n]!.annotations).toMatchObject({ readOnlyHint: false, destructiveHint: true });
    }
    for (const n of ['create_draft', 'create_page_type', 'create_component', 'create_collection', 'upload_media']) {
      expect(by[n]!.annotations).toMatchObject({ readOnlyHint: false, destructiveHint: false });
    }
    expect(by.publish!.description).toMatch(/ask the user first/i);
    expect(by.form_submissions!.description).toMatch(/personal data/i);
  });

  it('uses the write key for reads when it is the only key', async () => {
    const { call, calls } = await connect(MODEL, { readToken: undefined, writeToken: WRITE });
    await call('describe_content_model');
    expect(calls[0]!.headers.get('authorization')).toBe(`Bearer ${WRITE}`);
  });
});

describe('describe_content_model', () => {
  it('reads page types and collections with the read key and the mcp actor', async () => {
    const { call, calls } = await connect(MODEL);
    const r = await call('describe_content_model');
    expect(r.isError).toBe(false);
    expect(r.data.page_types[0]).toMatchObject({ slug: 'service', page_count: 3 });
    expect(r.data.page_types[0].fields.map((f: { key: string }) => f.key)).toEqual(['title', 'body']);
    expect(r.data.collections[0]).toMatchObject({ key: 'team', item_count: 2 });
    expect(r.data.posts.fields).toContain('title');
    expect(calls.map((c) => c.path).sort()).toEqual(['/v2/admin/collections/', '/v2/admin/page-types/']);
    expect(calls[0]!.headers.get('authorization')).toBe(`Bearer ${READ}`);
    expect(calls[0]!.headers.get('x-loomwork-actor')).toBe('mcp');
  });

  it('can return only page types', async () => {
    const { call, calls } = await connect(MODEL);
    const r = await call('describe_content_model', { include: 'page_types' });
    expect(r.data.collections).toBeUndefined();
    expect(calls).toHaveLength(1);
  });

  it('reports API errors as tool errors', async () => {
    const { call } = await connect({ 'GET /v2/admin/page-types/': json(401, { code: 'INVALID_TOKEN', message: 'Invalid or expired token' }) });
    const r = await call('describe_content_model', { include: 'page_types' });
    expect(r.isError).toBe(true);
    expect(r.text).toMatch(/401 INVALID_TOKEN: Invalid or expired token/);
    expect(r.text).toMatch(/LOOMWORK_READ_TOKEN/);
  });
});

describe('list_content', () => {
  const page = { slug: 'a', page_type: 'service', status: 'published', published: null, updated: '', fields: {} };

  it('lists pages of a type with paging, locale and levels', async () => {
    const { call, calls } = await connect({ 'GET /v2/pages/service/': { meta: meta(1), data: [page] } });
    const r = await call('list_content', { type: 'page', page_type: 'service', page: 2, page_size: 5, locale: 'fr', levels: 1 });
    expect(r.data.data[0].slug).toBe('a');
    expect(calls[0]!.query).toEqual({ page: '2', page_size: '5', locale: 'fr', levels: '1' });
  });

  it('defaults to single pages ("*") and page_size 10', async () => {
    const { call, calls } = await connect({ 'GET /v2/pages/*/': { meta: meta(0), data: [] } });
    await call('list_content', { type: 'page' });
    expect(calls[0]!.path).toBe('/v2/pages/*/');
    expect(calls[0]!.query.page_size).toBe('10');
  });

  it('lists posts without bodies, with filters', async () => {
    const { call, calls } = await connect({ 'GET /v2/posts/': { meta: meta(0), data: [] } });
    await call('list_content', { type: 'post', author: 'ada', tag: 'news' });
    expect(calls[0]!.query).toMatchObject({ exclude_body: 'true', author_slug: 'ada', tag_slug: 'news' });
  });

  it('lists collection items and requires the collection key', async () => {
    const { call, calls } = await connect({ 'GET /v2/content/team/': { meta: meta(1), data: { team: [{ meta: { id: 1 }, name: 'Ada' }] } } });
    const r = await call('list_content', { type: 'collection_item', collection: 'team' });
    expect(r.data.data[0].name).toBe('Ada');
    const missing = await call('list_content', { type: 'collection_item' });
    expect(missing.isError).toBe(true);
    expect(missing.text).toMatch(/collection/);
    expect(calls).toHaveLength(1);
  });

  it('rejects a page_size above 50', async () => {
    const { call, calls } = await connect({});
    const r = await call('list_content', { type: 'post', page_size: 500 });
    expect(r.isError).toBe(true);
    expect(calls).toHaveLength(0);
  });

  it('refuses preview without a write key, and uses the write key for preview', async () => {
    const routes = { 'GET /v2/posts/': { meta: meta(0), data: [] } };
    const ro = await connect(routes);
    const r = await ro.call('list_content', { type: 'post', preview: true });
    expect(r.isError).toBe(true);
    expect(r.text).toMatch(/write key/);
    expect(ro.calls).toHaveLength(0);

    const rw = await connect(routes, { writeToken: WRITE });
    await rw.call('list_content', { type: 'post', preview: true });
    expect(rw.calls[0]!.query.preview).toBe('1');
    expect(rw.calls[0]!.headers.get('authorization')).toBe(`Bearer ${WRITE}`);
  });

  it('caps large results and says how to get the rest', async () => {
    const big = Array.from({ length: 40 }, (_, i) => ({ ...page, slug: `p${i}`, fields: { body: 'x'.repeat(500) } }));
    const { call } = await connect({ 'GET /v2/pages/service/': { meta: meta(40), data: big } }, { maxResultChars: 5000 });
    const r = await call('list_content', { type: 'page', page_type: 'service', page_size: 40 });
    expect(r.text.length).toBeLessThanOrEqual(5000);
    expect(r.data.truncated.on_this_page).toBe(40);
    expect(r.data.data.length).toBe(r.data.truncated.shown);
    expect(r.data.meta.count).toBe(40);
  });
});

describe('get_content and get_seo', () => {
  const seo = { title: 'About', meta_tags: [] };

  it('gets a page by type and slug', async () => {
    const { call, calls } = await connect({ 'GET /v2/pages/service/about/': { data: { slug: 'about', status: 'published', seo } } });
    const r = await call('get_content', { type: 'page', page_type: 'service', slug: 'about', levels: 3 });
    expect(r.data.slug).toBe('about');
    expect(calls[0]!.query).toEqual({ levels: '3' });
  });

  it('gets a post, and a collection item by paging through its collection', async () => {
    const { call, calls } = await connect({
      'GET /v2/posts/hello/': { data: { slug: 'hello', title: 'Hello' } },
      'GET /v2/content/team/': (r: Recorded) =>
        r.query.page === '1'
          ? { meta: meta(2, 2), data: { team: [{ meta: { id: 1 }, name: 'A' }] } }
          : { meta: meta(2), data: { team: [{ meta: { id: 7 }, name: 'B' }] } },
    });
    expect((await call('get_content', { type: 'post', slug: 'hello' })).data.title).toBe('Hello');
    expect((await call('get_content', { type: 'collection_item', collection: 'team', id: 7 })).data.name).toBe('B');
    expect(calls.filter((c) => c.path === '/v2/content/team/').map((c) => c.query.page)).toEqual(['1', '2']);
    const none = await call('get_content', { type: 'collection_item', collection: 'team', id: 99 });
    expect(none.isError).toBe(true);
  });

  it('needs a slug for pages and posts', async () => {
    const { call, calls } = await connect({});
    const r = await call('get_content', { type: 'post' });
    expect(r.isError).toBe(true);
    expect(r.text).toMatch(/slug/);
    expect(calls).toHaveLength(0);
  });

  it('turns a 404 into a tool error', async () => {
    const { call } = await connect({});
    const r = await call('get_content', { type: 'page', page_type: 'service', slug: 'nope' });
    expect(r.isError).toBe(true);
    expect(r.text).toMatch(/404 NOT_FOUND/);
  });

  it('get_seo returns only the seo block and the raw values', async () => {
    const { call } = await connect({
      'GET /v2/pages/*/home/': { data: { slug: 'home', fields: { big: 'x' }, seo, seo_fields: { title: 'Home' } } },
      'GET /v2/content/team/': { meta: meta(1), data: { team: [{ meta: { id: 1, seo, seo_fields: { title: 'A' } }, name: 'A' }] } },
    });
    expect((await call('get_seo', { type: 'page', slug: 'home' })).data).toEqual({ seo, seo_fields: { title: 'Home' } });
    expect((await call('get_seo', { type: 'collection_item', collection: 'team', id: 1 })).data).toEqual({ seo, seo_fields: { title: 'A' } });
  });
});

describe('search_content', () => {
  it('searches pages of one type and posts', async () => {
    const { call, calls } = await connect({
      'GET /v2/pages/search/': { meta: meta(0), data: [] },
      'GET /v2/posts/search/': { meta: meta(0), data: [] },
    });
    await call('search_content', { query: 'coffee', type: 'page', page_type: 'service' });
    await call('search_content', { query: 'coffee', type: 'post', page_size: 3 });
    expect(calls[0]!.query).toMatchObject({ query: 'coffee', page_type: 'service' });
    expect(calls[1]!.query).toMatchObject({ query: 'coffee', page_size: '3' });
  });
});

describe('forms (read)', () => {
  const form = { key: 'contact', name: 'Contact', definition: { fields: [] }, settings: { turnstile: true, closed: false }, started_token: 'tok' };

  it('get_form returns the published definition without the started token', async () => {
    const { call, calls } = await connect({ 'GET /v2/forms/contact/': { data: form } });
    const r = await call('get_form', { key: 'contact' });
    expect(r.data).toEqual({ key: 'contact', name: 'Contact', definition: { fields: [] }, settings: { turnstile: true, closed: false } });
    expect(calls[0]!.headers.get('authorization')).toBe(`Bearer ${READ}`);
  });

  it('list_forms explains that listing needs a write key', async () => {
    const { call, calls } = await connect({});
    const r = await call('list_forms');
    expect(r.isError).toBe(true);
    expect(r.text).toMatch(/write key/);
    expect(calls).toHaveLength(0);
  });

  it('list_forms lists published forms with a write key', async () => {
    const { call, calls } = await connect(
      {
        'GET /v2/admin/forms/': {
          data: [
            { id: 'f1', key: 'contact', name: 'Contact', status: 'published', secret: 'x' },
            { id: 'f2', key: 'draft', name: 'Draft', status: 'draft' },
          ],
        },
      },
      { writeToken: WRITE }
    );
    expect((await call('list_forms')).data.data).toEqual([{ id: 'f1', key: 'contact', name: 'Contact', status: 'published' }]);
    expect((await call('list_forms', { status: 'all' })).data.data).toHaveLength(2);
    expect(calls[0]!.headers.get('authorization')).toBe(`Bearer ${WRITE}`);
    expect(calls[0]!.path).toBe('/v2/admin/forms/');
    expect(API).toBe('http://cms.test');
  });
});
