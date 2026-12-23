import { describe, expect, it } from 'vitest';
import { MODEL, WRITE, connect, json, meta, pageType, type Recorded } from './helpers.js';
import { checkFields } from '../src/tools/write.js';

const w = { writeToken: WRITE };
const accepted = { status: 'accepted', message: 'queued' };

describe('create_page_type', () => {
  const fields = [
    { key: 'title', type: 'short_text', required: true },
    { key: 'related', type: 'reference', reference_type: 'page', page_type: 'service', multiple: true },
  ];

  it('validates, then posts the definition with the write key and audits it as mcp', async () => {
    const { call, calls, audit } = await connect(
      { ...MODEL, 'POST /v2/admin/page-types/': (r: Recorded) => json(201, { data: { id: 'pt_new', ...(r.body as object) } }) },
      w
    );
    const r = await call('create_page_type', { name: 'Location', slug: 'location', fields, seo: { url_pattern: '/locations/{slug}/' } });
    expect(r.isError).toBe(false);
    const post = calls.find((c) => c.method === 'POST')!;
    expect(post.headers.get('authorization')).toBe(`Bearer ${WRITE}`);
    expect(post.headers.get('x-loomwork-actor')).toBe('mcp');
    expect(post.body).toEqual({ name: 'Location', slug: 'location', schema: { fields, seo: { url_pattern: '/locations/{slug}/' } } });
    expect(audit).toEqual([expect.objectContaining({ actor: 'mcp', tool: 'create_page_type', method: 'POST', path: '/v2/admin/page-types/', status: 201 })]);
  });

  it('sends nothing when references, options or keys are wrong', async () => {
    const { call, calls } = await connect({ ...MODEL, 'POST /v2/admin/page-types/': json(201, { data: {} }) }, w);
    const r = await call('create_page_type', {
      name: 'X',
      slug: 'x',
      fields: [
        { key: 'a', type: 'reference', reference_type: 'collection', collection_key: 'missing' },
        { key: 'b', type: 'dropdown' },
        { key: 'b', type: 'short_text' },
      ],
    });
    expect(r.isError).toBe(true);
    expect(r.text).toMatch(/collection "missing" does not exist/);
    expect(r.text).toMatch(/dropdown fields need options/);
    expect(r.text).toMatch(/duplicate field key "b"/);
    expect(calls.some((c) => c.method === 'POST')).toBe(false);
  });

  it('rejects bad field keys and types in the input schema', async () => {
    const { call, calls } = await connect(MODEL, w);
    expect((await call('create_page_type', { name: 'X', slug: 'x', fields: [{ key: 'Bad Key', type: 'short_text' }] })).isError).toBe(true);
    expect((await call('create_page_type', { name: 'X', slug: 'x', fields: [{ key: 'a', type: 'nope' }] })).isError).toBe(true);
    expect((await call('create_page_type', { name: 'X', slug: 'Not A Slug', fields: [] })).isError).toBe(true);
    expect(calls).toHaveLength(0);
  });

  it('refuses an existing slug', async () => {
    const { call } = await connect(MODEL, w);
    const r = await call('create_page_type', { name: 'S', slug: 'service', fields: [] });
    expect(r.isError).toBe(true);
    expect(r.text).toMatch(/already exists; use update_page_type/);
  });

  it('allows a self-reference', () => {
    expect(
      checkFields([{ key: 'parent', type: 'reference', reference_type: 'page', page_type: 'location' }], { pageTypes: [], collections: [] }, {
        kind: 'page_type',
        id: 'location',
      })
    ).toEqual([]);
  });
});

describe('repeaters and components (spec 079)', () => {
  const fields = [
    { key: 'sections', name: 'Sections', type: 'component_picker', components: ['hero'] },
    { key: 'days', type: 'repeater', fields: [{ key: 'stops', type: 'repeater', fields: [{ key: 'place', type: 'short_text', name: 'Place' }] }] },
  ];
  const components = { hero: { name: 'Hero', fields: [{ key: 'title', type: 'short_text', name: 'Title' }] } };
  const routes = { ...MODEL, 'POST /v2/admin/page-types/': json(201, { data: { id: 'x' } }), 'POST /v2/admin/collections/': json(201, { data: { id: 'c' } }) };

  it('sends nested fields and component definitions whole', async () => {
    const { call, calls } = await connect(routes, w);
    const r = await call('create_page_type', { name: 'Trip', slug: 'trip', fields, components });
    expect(r.isError, r.text).toBe(false);
    expect(calls.find((c) => c.method === 'POST')!.body).toEqual({ name: 'Trip', slug: 'trip', schema: { fields, components } });
  });

  it('refuses an unknown property at any depth, naming the field, and sends nothing', async () => {
    const { call, calls } = await connect(routes, w);
    const top = await call('create_page_type', { name: 'T', slug: 't', fields: [{ key: 'a', type: 'short_text', colour: 'red' }] });
    expect(top.isError).toBe(true);
    expect(top.text).toMatch(/colour/);
    const nested = await call('create_page_type', { name: 'T', slug: 't', fields: [{ key: 'days', type: 'repeater', fields: [{ key: 'a', type: 'short_text', colour: 'red' }] }] });
    expect(nested.isError).toBe(true);
    expect(nested.text).toMatch(/days\.a: .*colour/);
    const inComponent = await call('create_page_type', { name: 'T', slug: 't', fields: [], components: { hero: { fields: [{ key: 'a', type: 'nope' }] } } });
    expect(inComponent.isError).toBe(true);
    expect(inComponent.text).toMatch(/component hero\.a: /);
    expect(calls.some((c) => c.method === 'POST')).toBe(false);
  });

  it('checks references at any depth, and that offered components are defined', async () => {
    const { call, calls } = await connect(routes, w);
    const r = await call('create_page_type', {
      name: 'T',
      slug: 't',
      fields: [
        { key: 'sections', type: 'component_picker', components: ['gone'] },
        { key: 'top', type: 'component', component: 'missing' },
        { key: 'days', type: 'repeater', fields: [{ key: 'faq', type: 'reference', reference_type: 'collection', collection_key: 'nowhere' }] },
      ],
    });
    expect(r.text).toMatch(/sections: component "gone" is not defined/);
    expect(r.text).toMatch(/top: component "missing" is not defined/);
    expect(r.text).toMatch(/days\.faq: collection "nowhere" does not exist/);
    expect(calls.some((c) => c.method === 'POST')).toBe(false);
  });

  it('a collection may have a repeater, but no component inside it', async () => {
    const { call, calls } = await connect(routes, w);
    const variants = [{ key: 'variants', type: 'repeater', fields: [{ key: 'price', type: 'number', format: 'money' }] }];
    expect((await call('create_collection', { name: 'P', key: 'products', fields: variants })).isError).toBe(false);
    expect(calls.find((c) => c.method === 'POST')!.body).toEqual({ name: 'P', key: 'products', schema: { fields: variants } });
    const bad = await call('create_collection', { name: 'Q', key: 'q', fields: [{ key: 'rows', type: 'repeater', fields: [{ key: 'a', type: 'component' }] }] });
    expect(bad.isError).toBe(true);
    expect(bad.text).toMatch(/rows\.a: /);
  });

  describe('update_page_type', () => {
    const trip = {
      ...routes,
      'GET /v2/admin/page-types/': { data: [pageType('trip', [...fields, { key: 'old', type: 'reference', reference_type: 'collection', collection_key: 'deleted' }], { components })] },
      'PATCH /v2/admin/page-types/pt_trip': (r: { body: unknown }) => ({ data: r.body }),
    };
    const patchOf = (calls: Recorded[]) => calls.find((c) => c.method === 'PATCH')?.body as { schema: Record<string, unknown> } | undefined;

    it('keeps the components when only fields or SEO change', async () => {
      const seoOnly = await connect(trip, w);
      expect((await seoOnly.call('update_page_type', { slug: 'trip', seo: { schema_type: 'Trip' } })).isError).toBe(false);
      expect(patchOf(seoOnly.calls)!.schema.components).toEqual(components);
      const fieldsOnly = await connect(trip, w);
      expect((await fieldsOnly.call('update_page_type', { slug: 'trip', fields, confirm: true })).isError).toBe(false);
      expect(patchOf(fieldsOnly.calls)!.schema).toEqual({ fields, components });
    });

    it('adds a component to the ones the type has, and refuses a field that offers one nobody defines', async () => {
      const { call, calls } = await connect(trip, w);
      const quote = { fields: [{ key: 'text', type: 'long_text' }] };
      const ok = await call('update_page_type', { slug: 'trip', components: { quote }, confirm: true });
      expect(ok.isError, ok.text).toBe(false);
      expect(patchOf(calls)!.schema.components).toEqual({ ...components, quote });
      const unknown = await call('update_page_type', { slug: 'trip', fields: [{ key: 'blocks', type: 'component_picker', components: ['nope'] }], confirm: true });
      expect(unknown.text).toMatch(/component "nope" is not defined/);
    });
  });
});

describe('update_page_type', () => {
  const would = (r: { body: unknown }) => {
    const { schema, renames = {} } = r.body as { schema: { fields: Array<{ key: string }> }; renames?: Record<string, string> };
    const retired = ['title', 'body'].filter((k) => !schema.fields.some((f) => f.key === k) && !(k in renames)).map((path) => ({ path, items: 3 }));
    return { data: { changes: { renamed: Object.entries(renames).map(([path, to]) => ({ path, to })), retired, converted: [], added: [] }, refused_when_next_published: { items: 0 } } };
  };
  const routes = { ...MODEL, 'POST /v2/admin/page-types/pt_service/preview/': would, 'PATCH /v2/admin/page-types/pt_service': (r: { body: unknown }) => ({ data: r.body }) };

  it('refuses to remove fields without confirm, naming them', async () => {
    const { call, calls } = await connect(routes, w);
    const r = await call('update_page_type', { slug: 'service', fields: [{ key: 'title', type: 'short_text' }] });
    expect(r.data).toMatchObject({ changed: false, would: { changes: { retired: [{ path: 'body', items: 3 }] } } });
    expect(calls.some((c) => c.method === 'PATCH')).toBe(false);
  });

  it('removes fields with confirm', async () => {
    const { call, calls } = await connect(routes, w);
    const r = await call('update_page_type', { slug: 'service', fields: [{ key: 'title', type: 'short_text' }], confirm: true });
    expect(r.isError).toBe(false);
    expect(calls.find((c) => c.method === 'PATCH')!.body).toEqual({ schema: { fields: [{ key: 'title', type: 'short_text' }] } });
  });

  it('renames a field with its values, once the user agreed', async () => {
    const { call, calls } = await connect(routes, w);
    const fields = [{ key: 'heading', type: 'short_text' }];
    const asked = await call('update_page_type', { slug: 'service', fields: fields, renames: { title: 'heading' } });
    expect(asked.data.changed).toBe(false);
    expect(calls.filter((c) => c.method === 'PATCH')).toHaveLength(0);
    expect((await call('update_page_type', { slug: 'service', renames: { title: 'heading' }, confirm: true })).text).toMatch(/complete new field list/);
    await call('update_page_type', { slug: 'service', fields: fields, renames: { title: 'heading' }, confirm: true });
    expect(calls.find((c) => c.method === 'PATCH')!.body).toEqual({ schema: { fields: fields }, renames: { title: 'heading' } });
  });

  it('keeps the fields when only SEO or the name changes', async () => {
    const { call, calls } = await connect(routes, w);
    await call('update_page_type', { slug: 'service', seo: { schema_type: 'Service' } });
    const body = calls.find((c) => c.method === 'PATCH')!.body as { schema: { fields: unknown[]; seo: unknown } };
    expect(body.schema.fields).toHaveLength(2);
    expect(body.schema.seo).toEqual({ schema_type: 'Service' });
    await call('update_page_type', { slug: 'service', name: 'Services' });
    expect(calls.filter((c) => c.method === 'PATCH')[1]!.body).toEqual({ name: 'Services' });
  });

  it('errors on an unknown page type', async () => {
    const { call } = await connect(routes, w);
    expect((await call('update_page_type', { slug: 'nope', name: 'X' })).text).toMatch(/No page type "nope"/);
  });
});

describe('the component library', () => {
  const library = { ...MODEL, 'GET /v2/admin/components/': { data: [{ key: 'hero', fields: [] }] } };
  const fields = [{ key: 'headline', type: 'short_text' }];

  it('a page type may offer a component of the library by its key alone', async () => {
    const { call, calls } = await connect({ ...library, 'POST /v2/admin/page-types/': json(201, { data: { id: 'n' } }) }, w);
    const picker = (key: string) => ({ name: 'X', slug: 'x', fields: [{ key: 'sections', type: 'component_picker', components: [key] }] });
    expect((await call('create_page_type', picker('hero'))).isError).toBe(false);
    expect(calls.find((c) => c.method === 'POST')!.body).toEqual({ name: 'X', slug: 'x', schema: { fields: picker('hero').fields } });
    expect((await call('create_page_type', picker('nope'))).text).toMatch(/component "nope" is not/);
  });

  it('lists and adds components', async () => {
    const { call, calls } = await connect({ ...library, 'POST /v2/admin/components/': json(201, { data: { key: 'quote' } }) }, w);
    expect((await call('list_components')).data).toEqual({ components: [{ key: 'hero', fields: [] }] });
    await call('create_component', { key: 'quote', fields });
    expect(calls.find((c) => c.method === 'POST')!.body).toEqual({ key: 'quote', fields });
    expect((await call('create_component', { key: 'q', fields: [{ key: 'a', type: 'dropdown' }] })).text).toMatch(/need options/);
  });

  it('changes a shared one only after telling what it does', async () => {
    const { call, calls } = await connect({ ...library, 'POST /v2/admin/components/hero/preview/': { data: { changes: { items: 4 } } }, 'PATCH /v2/admin/components/hero/': { data: { key: 'hero' }, changes: { items: 4 } } }, w);
    const args = { key: 'hero', fields, renames: { title: 'headline' } };
    expect((await call('update_component', args)).data).toMatchObject({ changed: false, would: { changes: { items: 4 } } });
    expect(calls.some((c) => c.method === 'PATCH')).toBe(false);
    expect((await call('update_component', { ...args, confirm: true })).data.changes).toEqual({ items: 4 });
    expect(calls.find((c) => c.method === 'PATCH')!.body).toEqual({ fields, renames: { title: 'headline' } });
  });
});

describe('create_collection', () => {
  it('posts the collection; page-only field types are rejected', async () => {
    const { call, calls } = await connect({ ...MODEL, 'POST /v2/admin/collections/': json(201, { data: { id: 'c' } }) }, w);
    const ok = await call('create_collection', { name: 'FAQs', key: 'faqs', fields: [{ key: 'question', type: 'short_text', required: true }] });
    expect(ok.isError).toBe(false);
    expect(calls.find((c) => c.method === 'POST')!.body).toEqual({
      name: 'FAQs',
      key: 'faqs',
      schema: { fields: [{ key: 'question', type: 'short_text', required: true }] },
    });
    const bad = await call('create_collection', { name: 'X', key: 'x', fields: [{ key: 'a', type: 'component' }] });
    expect(bad.isError).toBe(true);
    expect((await call('create_collection', { name: 'T', key: 'team', fields: [] })).text).toMatch(/already exists/);
  });
});

describe('create_draft', () => {
  const routes = {
    ...MODEL,
    'POST /v2/pages/': json(202, accepted),
    'POST /v2/posts/': json(202, accepted),
    'POST /v2/content/': json(202, accepted),
  };

  it('creates a page as a draft, checked against its page type', async () => {
    const { call, calls } = await connect(routes, w);
    const r = await call('create_draft', { type: 'page', page_type: 'service', slug: 'espresso', fields: { title: 'Espresso' }, locale: 'en' });
    expect(r.isError).toBe(false);
    expect(calls.find((c) => c.path === '/v2/pages/')!.body).toEqual({
      status: 'draft',
      locale: 'en',
      page_type: 'service',
      slug: 'espresso',
      fields: { title: 'Espresso' },
    });
  });

  it('never publishes, even when asked through fields', async () => {
    const { call, calls } = await connect(routes, w);
    await call('create_draft', { type: 'post', slug: 'hi', fields: { title: 'Hi', author: 'ada', status: 'published' } });
    expect((calls.find((c) => c.path === '/v2/posts/')!.body as { status: string }).status).toBe('draft');
  });

  it('rejects unknown fields', async () => {
    const { call, calls } = await connect(routes, w);
    const r = await call('create_draft', { type: 'page', page_type: 'service', slug: 'x', fields: { tittle: 'typo' } });
    expect(r.text).toMatch(/unknown field "tittle"/);
    expect(calls.some((c) => c.method === 'POST')).toBe(false);
  });

  it('creates single pages with a null page type', async () => {
    const { call, calls } = await connect(routes, w);
    await call('create_draft', { type: 'page', page_type: '*', slug: 'about', fields: { anything: 1 } });
    expect((calls.find((c) => c.path === '/v2/pages/')!.body as { page_type: unknown }).page_type).toBeNull();
  });

  it('needs title and author for posts, and a collection for items', async () => {
    const { call } = await connect(routes, w);
    expect((await call('create_draft', { type: 'post', slug: 'x', fields: { title: 'X' } })).text).toMatch(/author/);
    expect((await call('create_draft', { type: 'collection_item', fields: {} })).text).toMatch(/collection/);
  });

  it('creates collection items', async () => {
    const { call, calls } = await connect(routes, w);
    const r = await call('create_draft', { type: 'collection_item', collection: 'team', fields: { name: 'Ada' } });
    expect(r.data.hint).toMatch(/list_content/);
    expect(calls.find((c) => c.path === '/v2/content/')!.body).toEqual({ status: 'draft', key: 'team', fields: { name: 'Ada' } });
  });
});

describe('update_draft', () => {
  const routes = (status: string) => ({
    ...MODEL,
    'GET /v2/pages/service/espresso/': { data: { slug: 'espresso', status } },
    'PATCH /v2/pages/service/espresso/': json(202, accepted),
  });

  it('edits a draft (merged fields, status untouched), reading it through preview', async () => {
    const { call, calls } = await connect(routes('draft'), w);
    const r = await call('update_draft', { type: 'page', page_type: 'service', slug: 'espresso', fields: { body: '<p>Hi</p>' } });
    expect(r.isError).toBe(false);
    expect(calls.find((c) => c.method === 'GET' && c.path.startsWith('/v2/pages/'))!.query.preview).toBe('1');
    expect(calls.find((c) => c.method === 'PATCH')!.body).toEqual({ fields: { body: '<p>Hi</p>' } });
  });

  it('refuses to edit published content without confirm', async () => {
    const { call, calls } = await connect(routes('published'), w);
    const r = await call('update_draft', { type: 'page', page_type: 'service', slug: 'espresso', fields: { body: 'x' } });
    expect(r.isError).toBe(true);
    expect(r.text).toMatch(/published/);
    expect(calls.some((c) => c.method === 'PATCH')).toBe(false);
    const ok = await call('update_draft', { type: 'page', page_type: 'service', slug: 'espresso', fields: { body: 'x' }, confirm: true });
    expect(ok.isError).toBe(false);
  });

  it('treats a collection item the read key can see as published', async () => {
    const { call, calls } = await connect(
      {
        ...MODEL,
        'GET /v2/content/team/': { meta: meta(1), data: { team: [{ meta: { id: 4 }, name: 'A' }] } },
        'PATCH /v2/content/team/4/': json(202, accepted),
      },
      w
    );
    const r = await call('update_draft', { type: 'collection_item', collection: 'team', id: 4, fields: { name: 'B' } });
    expect(r.text).toMatch(/published/);
    await call('update_draft', { type: 'collection_item', collection: 'team', id: 4, fields: { name: 'B' }, confirm: true });
    expect(calls.find((c) => c.method === 'PATCH')!.path).toBe('/v2/content/team/4/');
  });

  it('sends post fields flat, with a slug rename', async () => {
    const { call, calls } = await connect(
      { 'GET /v2/posts/hi/': { data: { slug: 'hi', status: 'draft' } }, 'PATCH /v2/posts/hi/': json(202, accepted) },
      w
    );
    await call('update_draft', { type: 'post', slug: 'hi', fields: { summary: 'S' }, new_slug: 'hello' });
    expect(calls.find((c) => c.method === 'PATCH')!.body).toEqual({ summary: 'S', slug: 'hello' });
  });

  it('needs something to change', async () => {
    const { call } = await connect({}, w);
    expect((await call('update_draft', { type: 'post', slug: 'hi' })).text).toMatch(/Nothing to change/);
  });

  it('strips status and slug from fields so a draft cannot be published this way', async () => {
    const { call, calls } = await connect(
      {
        'GET /v2/posts/hi/': json(200, { data: { slug: 'hi', status: 'draft' } }),
        'PATCH /v2/posts/hi/': json(202, accepted),
      },
      w
    );
    await call('update_draft', {
      type: 'post',
      slug: 'hi',
      fields: { summary: 'S', status: 'published', slug: 'hijacked' },
    });
    expect(calls.find((c) => c.method === 'PATCH')!.body).toEqual({ summary: 'S' });
  });
});

describe('publish', () => {
  it('requires confirm: true', async () => {
    const { call, calls } = await connect({ 'PATCH /v2/posts/hi/': json(202, accepted) }, w);
    expect((await call('publish', { type: 'post', slug: 'hi' })).isError).toBe(true);
    expect((await call('publish', { type: 'post', slug: 'hi', confirm: false })).isError).toBe(true);
    expect(calls).toHaveLength(0);
  });

  it('publishes with confirm and audits it', async () => {
    const { call, calls, audit } = await connect({ 'PATCH /v2/pages/service/espresso/': json(202, accepted) }, w);
    const r = await call('publish', { type: 'page', page_type: 'service', slug: 'espresso', confirm: true });
    expect(r.isError).toBe(false);
    expect(calls[0]!.body).toEqual({ status: 'published' });
    expect(audit[0]).toMatchObject({ actor: 'mcp', tool: 'publish', method: 'PATCH', path: '/v2/pages/service/espresso/', status: 202 });
  });

  it('reports API validation errors with details', async () => {
    const { call } = await connect(
      { 'PATCH /v2/posts/hi/': json(400, { code: 'VALIDATION_ERROR', message: 'Invalid request body', details: { errors: { title: ['Required'] } } }) },
      w
    );
    const r = await call('publish', { type: 'post', slug: 'hi', confirm: true });
    expect(r.text).toMatch(/400 VALIDATION_ERROR/);
    expect(r.text).toMatch(/"title":\["Required"\]/);
  });
});

describe('upload_media', () => {
  const routes = { 'POST /v2/media/': () => json(201, { data: { id: 'm1', url: 'https://cdn/x.png' } }) };

  it('uploads from a URL', async () => {
    const { call, calls } = await connect(routes, w);
    const r = await call('upload_media', { url: 'https://example.com/a.png', folder: 'hero' });
    expect(r.data.media.id).toBe('m1');
    expect(calls[0]!.body).toEqual({ url: 'https://example.com/a.png', folder: 'hero' });
  });

  it('uploads base64 data as multipart', async () => {
    const { call, calls } = await connect(routes, w);
    const r = await call('upload_media', { data_base64: Buffer.from('hello').toString('base64'), filename: 'a.txt' });
    expect(r.isError).toBe(false);
    const file = calls[0]!.form!.get('file') as File;
    expect(file.name).toBe('a.txt');
    expect(await file.text()).toBe('hello');
  });

  it('enforces one source, a filename and the size limit', async () => {
    const { call, calls } = await connect(routes, w);
    expect((await call('upload_media', {})).text).toMatch(/exactly one/);
    expect((await call('upload_media', { url: 'https://e.com/a.png', data_base64: 'aGk=' })).text).toMatch(/exactly one/);
    expect((await call('upload_media', { data_base64: 'aGk=' })).text).toMatch(/filename/);
    expect((await call('upload_media', { data_base64: '***', filename: 'a.png' })).text).toMatch(/not valid base64/);
    const big = 'A'.repeat(Math.ceil((10 * 1024 * 1024 * 4) / 3) + 8);
    expect((await call('upload_media', { data_base64: big, filename: 'a.png' })).text).toMatch(/limited to 10 MB/);
    expect(calls).toHaveLength(0);
  });
});

describe('seo_audit, forms and export', () => {
  const forms = { 'GET /v2/admin/forms/': { data: [{ id: 'f1', key: 'contact' }] } };

  it('seo_audit calls the audit with the write key', async () => {
    const { call, calls } = await connect({ 'GET /v2/admin/seo/audit/': { data: { findings: [] } } }, w);
    await call('seo_audit', { production: true });
    expect(calls[0]!.query).toEqual({ environment: 'production' });
    expect(calls[0]!.headers.get('authorization')).toBe(`Bearer ${WRITE}`);
  });

  it('content_notes reads an item\'s notes with filters, and add_content_note posts a note that mentions nobody', async () => {
    const { call, calls } = await connect({ 'GET /v2/content/page/p1/notes/': { data: [] }, 'POST /v2/content/page/p1/notes/': { data: { id: 'n1' }, mail: 'none' } }, w);
    await call('content_notes', { type: 'page', id: 'p1', status: 'open', note_type: 'bug' });
    expect(calls[0]!.query).toEqual({ status: 'open', type: 'bug' });
    expect(calls[0]!.headers.get('authorization')).toBe(`Bearer ${WRITE}`);
    await call('add_content_note', { type: 'page', id: 'p1', note_type: 'question', body: 'Is this final?', field: 'fields.price' });
    expect(calls[1]!.body).toEqual({ type: 'question', body: 'Is this final?', anchor: { field: 'fields.price' } });
    await call('add_content_note', { type: 'page', id: 'p1', note_type: 'task', body: 'Add alt text' });
    expect(calls[2]!.body).toEqual({ type: 'task', body: 'Add alt text' });
    expect(JSON.stringify(calls.map((c) => c.body))).not.toContain('mentions');
  });

  it('share_cards_list passes filters with the write key', async () => {
    const { call, calls } = await connect({ 'GET /v2/admin/seo/share-cards/': { data: [], meta: { count: 0, counts: { ready: 0, skipped: 0 }, mode: 'queue' } } }, w);
    await call('share_cards_list', { status: 'skipped', type: 'post', page: 2, page_size: 10 });
    expect(calls[0]!.query).toEqual({ status: 'skipped', type: 'post', page: '2', page_size: '10' });
    expect(calls[0]!.headers.get('authorization')).toBe(`Bearer ${WRITE}`);
  });

  it('share_cards_redraw sends one item or all, and refuses anything in between', async () => {
    const { call, calls } = await connect({ 'POST /v2/admin/seo/share-cards/redraw/': { data: { queued: true, mode: 'queue' } } }, w);
    await call('share_cards_redraw', { type: 'page', id: 'p1' });
    await call('share_cards_redraw', { all: true });
    expect(calls.map((c) => c.body)).toEqual([{ type: 'page', id: 'p1' }, { all: true }]);
    for (const bad of [{}, { type: 'page' }, { id: 'p1' }, { all: false }, { all: true, type: 'page', id: 'p1' }]) {
      expect((await call('share_cards_redraw', bad)).text).toMatch(/either type and id .* or all: true/);
    }
    expect(calls).toHaveLength(2);
  });

  it('set_visitor_access changes who may read an item only after the user agreed, and never through a field', async () => {
    const routes = { 'PATCH /v2/pages/guide/pricing/': { status: 'accepted' }, 'PATCH /v2/posts/news/': { status: 'accepted' }, 'PATCH /v2/content/faq/3/': { status: 'accepted' }, 'GET /v2/posts/news/': { data: { slug: 'news', status: 'draft' } }, 'POST /v2/posts/': { status: 'accepted' } };
    const { call, calls } = await connect(routes, w);
    const access = { mode: 'restricted', tags: ['members'] };
    expect((await call('set_visitor_access', { type: 'page', page_type: 'guide', slug: 'pricing', access })).text).toMatch(/confirm/);
    expect((await call('set_visitor_access', { type: 'page', page_type: 'guide', slug: 'pricing', access, confirm: false })).text).toMatch(/confirm/);
    expect(calls).toHaveLength(0);
    await call('set_visitor_access', { type: 'page', page_type: 'guide', slug: 'pricing', access, confirm: true });
    await call('set_visitor_access', { type: 'post', slug: 'news', access: { mode: 'public' }, confirm: true });
    await call('set_visitor_access', { type: 'collection_item', collection: 'faq', id: 3, access, confirm: true });
    expect(calls.map((c) => [c.method, c.path, c.body])).toEqual([
      ['PATCH', '/v2/pages/guide/pricing/', { access }],
      ['PATCH', '/v2/posts/news/', { access: { mode: 'public' } }],
      ['PATCH', '/v2/content/faq/3/', { access }],
    ]);
    // A tag that is not one never reaches the API
    const before = calls.length;
    await call('set_visitor_access', { type: 'post', slug: 'news', access: { mode: 'restricted', tags: ['Gold Members'] }, confirm: true });
    expect(calls).toHaveLength(before);

    // A post's fields are sent at the top of the body: a field called access must not open or close the post
    await call('update_draft', { type: 'post', slug: 'news', fields: { title: 'New title', access: { mode: 'public' } } });
    expect(calls.at(-1)!.body).toEqual({ title: 'New title' });
    await call('create_draft', { type: 'post', slug: 'fresh', fields: { title: 'Fresh', author: 'ada', access: { mode: 'public' } }, access });
    expect(calls.at(-1)!.body).toEqual({ title: 'Fresh', author: 'ada', status: 'draft', slug: 'fresh', access });
  });

  it('form_submissions resolves a key to the form id and passes filters', async () => {
    const { call, calls } = await connect({ ...forms, 'GET /v2/admin/forms/f1/submissions/': { meta: meta(0), data: [] } }, w);
    await call('form_submissions', { form: 'contact', status: 'new', spam: false, q: 'ada', page_size: 5 });
    expect(calls[1]!.path).toBe('/v2/admin/forms/f1/submissions/');
    expect(calls[1]!.query).toEqual({ status: 'new', spam: 'false', q: 'ada', page_size: '5' });
    expect((await call('form_submissions', { form: 'nope' })).text).toMatch(/No form "nope"/);
  });

  it('form_report passes the date range', async () => {
    const { call, calls } = await connect({ ...forms, 'GET /v2/admin/forms/f1/report/': { data: { totals: {} } } }, w);
    const r = await call('form_report', { form: 'f1', from: '2026-12-01' });
    expect(r.data.data.totals).toEqual({});
    expect(calls[1]!.query).toEqual({ from: '2026-12-01' });
  });

  it('export_content returns a small package with a summary', async () => {
    const pkg = { format: 'loomwork-package', version: 1, scope: { kind: 'selection' }, page_types: [{ slug: 'service' }], pages: [] };
    const { call, calls, audit } = await connect({ 'POST /v2/admin/export/': pkg }, w);
    const r = await call('export_content', { items: ['page_types'] });
    expect(calls[0]!.body).toEqual({ items: ['page_types'], include_media: 'reference' });
    expect(r.data.summary.counts).toEqual({ page_types: 1, pages: 0 });
    expect(r.data.package.format).toBe('loomwork-package');
    expect(audit[0]).toMatchObject({ tool: 'export_content' });
  });

  it('export_content returns only the summary when the package is too large', async () => {
    const pkg = { format: 'loomwork-package', version: 1, scope: { kind: 'full' }, pages: Array.from({ length: 200 }, (_, i) => ({ slug: `p${i}`, body: 'x'.repeat(300) })) };
    const { call } = await connect({ 'POST /v2/admin/export/': pkg }, { ...w, maxResultChars: 5000 });
    const r = await call('export_content');
    expect(r.data.package).toBeUndefined();
    expect(r.data.summary.counts.pages).toBe(200);
    expect(r.data.note).toMatch(/too large/);
  });
});

describe('no tool touches keys, users or tenants', () => {
  it('has no tool whose name mentions them', async () => {
    const { client } = await connect({}, w);
    const { tools } = await client.listTools();
    for (const t of tools) expect(t.name).not.toMatch(/token|key|user|tenant|organization/);
  });
});


