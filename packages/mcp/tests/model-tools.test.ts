/** Changing the content model through MCP: nothing that touches content is saved before the user saw what it does. */
import { describe, expect, it } from 'vitest';
import { collection, connect, json, MODEL, pageType, WRITE, type Recorded } from './helpers.js';

const w = { writeToken: WRITE };
const nothing = { changes: { renamed: [], retired: [], converted: [], added: [], items: 0, versions: 0 }, refused_when_next_published: { items: 0, by_problem: {}, examples: [] }, warnings: [] };
const preview = (changes: object = {}, refused = 0) => ({ data: { ...nothing, changes: { ...nothing.changes, ...changes }, refused_when_next_published: { ...nothing.refused_when_next_published, items: refused } } });
const patched = (calls: Recorded[]) => calls.filter((c) => c.method === 'PATCH').map((c) => c.body as { schema?: { fields: unknown[]; components?: object }; renames?: object; base_version?: number });
const text = (key: string) => ({ key, type: 'short_text' });

describe('update_page_type', () => {
  const hero = { fields: [text('headline')] };
  const own = { fields: [text('mine')] };
  const trip = pageType('trip', [text('title'), { key: 'days', type: 'repeater', fields: [text('place'), text('note')] }, { key: 'sections', type: 'component_picker', components: ['hero', 'card'] }], { components: { hero, card: own } });
  const routes = (would: object) => ({
    ...MODEL,
    'GET /v2/admin/page-types/': { data: [trip] },
    'GET /v2/admin/components/': { data: [{ key: 'hero', fields: hero.fields, used_by: ['trip'], differs_in: [] }, { key: 'card', fields: [], used_by: [], differs_in: ['trip'] }, { key: 'quote', fields: [], used_by: [], differs_in: [] }] },
    'POST /v2/admin/page-types/pt_trip/preview/': would,
    'PATCH /v2/admin/page-types/pt_trip': (r: Recorded) => ({ data: r.body, changes: { items: 2 } }),
  });
  const fields = trip.schema.fields as Array<Record<string, unknown>>;

  it('asks the API what a change does, and saves nothing while content is touched and the user has not agreed', async () => {
    // A field removed inside a list: only the API can tell
    const retired = [{ path: 'days.note', name: null, reason: 'removed', items: 2, versions: 5 }];
    const { call, calls } = await connect(routes(preview({ retired, items: 2, versions: 5 })), w);
    const inner = [fields[0], { ...fields[1], fields: [text('place')] }, fields[2]];
    const asked = await call('update_page_type', { slug: 'trip', fields: inner });
    expect(asked.isError).toBe(false);
    expect(asked.data).toMatchObject({ changed: false, would: { changes: { retired } } });
    expect(asked.data.next).toMatch(/confirm: true/);
    expect(patched(calls)).toHaveLength(0);
    const done = await call('update_page_type', { slug: 'trip', fields: inner, confirm: true });
    expect(done.data.changes).toEqual({ items: 2 });
    expect(patched(calls)).toHaveLength(1);
  });

  it('asks too when items could no longer be published, or values are converted or renamed', async () => {
    for (const would of [preview({}, 3), preview({ converted: [{ path: 'title' }] }), preview({ renamed: [{ path: 'title', to: 'heading' }] })]) {
      const { call, calls } = await connect(routes(would), w);
      expect((await call('update_page_type', { slug: 'trip', fields })).data.changed).toBe(false);
      expect(patched(calls)).toHaveLength(0);
    }
  });

  it('saves at once what touches no content', async () => {
    const { call, calls } = await connect(routes(preview({ added: ['extra'] })), w);
    const r = await call('update_page_type', { slug: 'trip', fields: [...fields, text('extra')], base_version: 4 });
    expect(r.isError, r.text).toBe(false);
    expect(patched(calls)[0]!.base_version).toBe(4);
  });

  it('never sends the library\'s components back: only the type\'s own, and new ones', async () => {
    const { call, calls } = await connect(routes(preview()), w);
    await call('update_page_type', { slug: 'trip', fields });
    expect(patched(calls)[0]!.schema).toEqual({ fields, components: { card: own } });
    const quote = { fields: [text('words')] };
    await call('update_page_type', { slug: 'trip', components: { pull: quote } });
    expect(patched(calls)[1]!.schema).toEqual({ fields, components: { card: own, pull: quote } });
    // One of the library needs naming only
    const offered = [fields[0], fields[1], { ...fields[2], components: ['hero', 'card', 'quote'] }];
    expect((await call('update_page_type', { slug: 'trip', fields: offered })).isError).toBe(false);
    expect((await call('update_page_type', { slug: 'trip', fields: [{ ...fields[2], components: ['nope'] }] })).text).toMatch(/component "nope" is not defined/);
  });

  it('tells its version and id when the model is described', async () => {
    const { call } = await connect({ ...routes(preview()), 'GET /v2/admin/page-types/': { data: [{ ...trip, version: 7 }] } }, w);
    expect((await call('describe_content_model')).data.page_types[0]).toMatchObject({ slug: 'trip', version: 7 });
  });
});

describe('update_collection', () => {
  const routes = (would: object) => ({
    ...MODEL,
    'GET /v2/admin/collections/': { data: [collection('team', [{ key: 'name', type: 'short_text', required: true }, text('role')])] },
    'POST /v2/admin/collections/col_team/preview/': would,
    'PATCH /v2/admin/collections/col_team': (r: Recorded) => ({ data: r.body }),
  });

  it('changes fields the same way: told first, saved after the user agreed', async () => {
    const { call, calls } = await connect(routes(preview({ renamed: [{ path: 'role', to: 'job', items: 2, versions: 2 }] })), w);
    const args = { key: 'team', fields: [{ key: 'name', type: 'short_text', required: true }, text('job')], renames: { role: 'job' } };
    expect((await call('update_collection', args)).data.changed).toBe(false);
    expect(patched(calls)).toHaveLength(0);
    await call('update_collection', { ...args, confirm: true });
    expect(patched(calls)[0]).toEqual({ schema: { fields: args.fields }, renames: { role: 'job' } });
  });

  it('refuses page-only field types, an unknown collection and renames without fields', async () => {
    const { call } = await connect(routes(preview()), w);
    expect((await call('update_collection', { key: 'team', fields: [{ key: 'hero', type: 'component' }] })).isError).toBe(true);
    expect((await call('update_collection', { key: 'nope', name: 'X' })).text).toMatch(/No collection "nope"/);
    expect((await call('update_collection', { key: 'team', renames: { role: 'job' } })).text).toMatch(/complete new field list/);
  });

  it('renames without asking the API anything else', async () => {
    const { call, calls } = await connect(routes(preview()), w);
    await call('update_collection', { key: 'team', name: 'People' });
    expect(patched(calls)[0]).toEqual({ name: 'People' });
    expect(calls.some((c) => c.path.endsWith('/preview/'))).toBe(false);
  });
});

describe('retired fields', () => {
  const field = { id: 'rf_1', path: 'body', key: 'body', reason: 'removed', items: 3, versions: 4 };
  const routes = {
    ...MODEL,
    'GET /v2/admin/page-types/pt_service/retired-fields/': { data: [field] },
    'GET /v2/admin/collections/col_team/retired-fields/': { data: [] },
    'GET /v2/admin/components/hero/retired-fields/': { data: [] },
    'POST /v2/admin/page-types/pt_service/retired-fields/rf_1/restore/': (r: Recorded) => ({ data: { path: (r.body as { key?: string }).key ?? 'body', items: 3, versions: 4 } }),
  };

  it('lists them for a page type, a collection or a component', async () => {
    const { call, calls } = await connect(routes, w);
    expect((await call('list_retired_fields', { page_type: 'service' })).data.retired_fields).toEqual([field]);
    expect((await call('list_retired_fields', { collection: 'team' })).data.retired_fields).toEqual([]);
    expect((await call('list_retired_fields', { component: 'hero' })).isError).toBe(false);
    expect(calls.at(-1)!.path).toBe('/v2/admin/components/hero/retired-fields/');
    expect((await call('list_retired_fields', {})).text).toMatch(/one of page_type, collection or component/);
    expect((await call('list_retired_fields', { page_type: 'service', collection: 'team' })).isError).toBe(true);
  });

  it('puts one back only with confirm, under another key when asked', async () => {
    const { call, calls, audit } = await connect(routes, w);
    expect((await call('restore_retired_field', { page_type: 'service', field_id: 'rf_1' })).isError).toBe(true);
    expect(calls.some((c) => c.method === 'POST')).toBe(false);
    const r = await call('restore_retired_field', { page_type: 'service', field_id: 'rf_1', key: 'text', confirm: true });
    expect(r.data.restored).toMatchObject({ path: 'text', items: 3 });
    expect(calls.find((c) => c.method === 'POST')!.body).toEqual({ key: 'text' });
    expect(audit.at(-1)).toMatchObject({ tool: 'restore_retired_field' });
  });
});

describe('content_report', () => {
  it('asks for what does not fit its type, with filters', async () => {
    const report = { data: [{ type: 'page', slug: 'x', problems: [{ path: 'title', code: 'required', message: 'Title is required' }] }], meta: { count: 1, previous_page: null, next_page: null }, summary: { checked: 9, refused: 1, by_problem: { required: 1 } } };
    const { call, calls } = await connect({ ...MODEL, 'GET /v2/admin/content-model/report/': report }, w);
    const r = await call('content_report', { status: 'all', page_type: 'service', page_size: 50 });
    expect(r.data).toEqual(report);
    expect(calls.at(-1)!.query).toEqual({ status: 'all', page_type: 'service', page_size: '50' });
    expect(calls.at(-1)!.headers.get('authorization')).toBe(`Bearer ${WRITE}`);
  });
});

describe('drafts and the content model', () => {
  const routes = { ...MODEL, 'GET /v2/admin/page-types/': { data: [pageType('note', [{ key: 'body', type: 'wysiwyg', required: true }, { key: 'featured', type: 'boolean', required: true }])] }, 'POST /v2/pages/': json(202, { status: 'accepted' }) };

  it('a page has a title whatever its type lists, and a draft may be incomplete', async () => {
    const { call, calls } = await connect(routes, w);
    const r = await call('create_draft', { type: 'page', page_type: 'note', slug: 'a', fields: { title: 'A' } });
    expect(r.isError, r.text).toBe(false);
    expect(calls.some((c) => c.method === 'POST')).toBe(true);
    expect(r.data.warnings).toEqual(['required field "body" is empty: publishing will be refused until it is filled in']);
  });

  it('an unknown field is still refused before anything is sent', async () => {
    const { call, calls } = await connect(routes, w);
    expect((await call('create_draft', { type: 'page', page_type: 'note', slug: 'a', fields: { tittle: 'A' } })).text).toMatch(/unknown field "tittle"/);
    expect(calls.some((c) => c.method === 'POST')).toBe(false);
  });
});

describe('errors', () => {
  it('a long list of problems is cut to the result limit', async () => {
    const problems = Array.from({ length: 200 }, (_, i) => ({ locale: 'en', path: `days[${i}].place`, code: 'required', message: 'Place is required and has to be filled in before this can go live' }));
    const { call } = await connect({ ...MODEL, 'GET /v2/admin/content-model/report/': json(422, { status: 422, code: 'CONTENT_INVALID', message: 'Not published', details: { problems } }) }, { ...w, maxResultChars: 2000 });
    const r = await call('content_report', {});
    expect(r.isError).toBe(true);
    expect(r.text).toMatch(/^Loomwork API error 422 CONTENT_INVALID: Not published/);
    expect(r.text.length).toBeLessThanOrEqual(2000);
    expect(r.text).toMatch(/truncated/);
  });
});
