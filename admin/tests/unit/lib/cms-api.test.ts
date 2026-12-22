import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { cmsApi } from '../../../src/lib/cms-api';

describe('cmsApi pages', () => {
  const fetchMock = vi.fn();
  const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200 });
  const pageList = (slugs: string[], updated: string[]) => ({
    meta: { count: slugs.length, previous_page: null, next_page: null },
    data: slugs.map((slug, i) => ({ slug, name: slug, updated: updated[i], fields: {} })),
  });

  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('lists page types from the admin route, exposing schema fields as fields', async () => {
    fetchMock.mockResolvedValueOnce(
      json({
        data: [
          {
            id: 'pt-1',
            name: 'Landing Page',
            slug: 'landing-page',
            schema: { fields: [{ name: 'Headline', key: 'headline', type: 'short_text' }] },
          },
        ],
      })
    );
    const types = await cmsApi.listPageTypes();

    expect(fetchMock.mock.calls[0][0]).toBe('/api/cms/admin/page-types/');
    expect(types).toEqual([
      expect.objectContaining({ slug: 'landing-page', fields: [expect.objectContaining({ key: 'headline' })] }),
    ]);
  });

  it('lists pages of one type via its own path', async () => {
    fetchMock.mockResolvedValueOnce(json(pageList([], [])));
    await cmsApi.listPages('landing', { page: 2 });
    expect(fetchMock.mock.calls[0][0]).toBe('/api/cms/pages/landing/?page=2');
  });

  it('with no type, combines single pages and every page type, newest first', async () => {
    fetchMock.mockImplementation(async (url: string) => {
      if (url.startsWith('/api/cms/admin/page-types/')) {
        return json({ data: [{ id: 'pt-1', name: 'Landing', slug: 'landing', schema: { fields: [] } }] });
      }
      if (url.startsWith('/api/cms/pages/*/')) return json(pageList(['about'], ['2026-01-02T00:00:00Z']));
      if (url.startsWith('/api/cms/pages/landing/')) {
        return json(pageList(['home', 'old'], ['2026-01-03T00:00:00Z', '2026-01-01T00:00:00Z']));
      }
      throw new Error(`unexpected ${url}`);
    });

    const res = await cmsApi.listPages(undefined, { page: 1, page_size: 2, preview: 1 });

    expect(res.data.map((p) => p.slug)).toEqual(['home', 'about']);
    expect(res.meta).toEqual({ count: 3, previous_page: null, next_page: 2 });
    const urls = fetchMock.mock.calls.map((c) => c[0] as string);
    expect(urls.filter((u) => u.startsWith('/api/cms/pages/')).every((u) => u.includes('preview=1'))).toBe(true);
  });
});

describe('cmsApi collections', () => {
  const fetchMock = vi.fn();
  const apiCollections = {
    data: [
      {
        id: 'col-1',
        name: 'FAQ',
        key: 'faq',
        item_count: 3,
        schema: { fields: [{ name: 'Question', key: 'question', type: 'short_text', required: true }] },
        created_at: '2026-12-16T00:00:00.000Z',
      },
    ],
  };

  beforeEach(() => {
    fetchMock.mockReset();
    fetchMock.mockImplementation(async () => new Response(JSON.stringify(apiCollections), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('lists collections from the admin collections route, exposing schema fields as fields', async () => {
    const collections = await cmsApi.listCollections();

    expect(fetchMock.mock.calls[0][0]).toBe('/api/cms/admin/collections/');
    expect(collections).toEqual([
      expect.objectContaining({
        key: 'faq',
        name: 'FAQ',
        item_count: 3,
        fields: [expect.objectContaining({ key: 'question', type: 'short_text' })],
      }),
    ]);
  });

  it('gets one collection by its key', async () => {
    const collection = await cmsApi.getCollection('faq');
    expect(collection.key).toBe('faq');
    expect(collection.fields).toHaveLength(1);
  });

  it('throws a 404 CMSApiError for an unknown collection key', async () => {
    await expect(cmsApi.getCollection('nope')).rejects.toMatchObject({ status: 404 });
  });
});

describe('cmsApi collection items', () => {
  const fetchMock = vi.fn();
  const page = (ids: number[], next: number | null) =>
    new Response(
      JSON.stringify({
        meta: { count: 3, previous_page: null, next_page: next },
        data: { faq: ids.map((id) => ({ meta: { id, locale: 'en' }, question: `Q${id}` })) },
      }),
      { status: 200 }
    );

  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('unwraps the keyed item list into a plain array', async () => {
    fetchMock.mockResolvedValueOnce(page([1, 2], 2));
    const res = await cmsApi.listCollectionItems('faq', { page: 1, page_size: 2 });

    expect(fetchMock.mock.calls[0][0]).toBe('/api/cms/content/faq/?page=1&page_size=2');
    expect(res.data.map((i) => i.meta.id)).toEqual([1, 2]);
    expect(res.meta.count).toBe(3);
  });

  it('finds a single item by id across pages', async () => {
    fetchMock.mockResolvedValueOnce(page([1, 2], 2)).mockResolvedValueOnce(page([3], null));
    const item = await cmsApi.getCollectionItem('faq', 3);
    expect(item.question).toBe('Q3');
  });

  it('throws a 404 CMSApiError for an unknown item id', async () => {
    fetchMock.mockResolvedValueOnce(page([1], null));
    await expect(cmsApi.getCollectionItem('faq', 99)).rejects.toMatchObject({ status: 404 });
  });
});

describe('cmsApi editors (drafts and the post contract)', () => {
  const fetchMock = vi.fn();
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('reads a post in preview so drafts and scheduled posts open in the editor', async () => {
    fetchMock.mockResolvedValueOnce(json({ data: { slug: 'draft', title: 'Draft' } }));
    await cmsApi.getPost('draft');
    expect(fetchMock.mock.calls[0][0]).toBe('/api/cms/posts/draft/?preview=1');
  });

  it('reads a page in preview too', async () => {
    fetchMock.mockResolvedValueOnce(json({ data: { slug: 'home' } }));
    await cmsApi.getPage('landing', 'home');
    expect(fetchMock.mock.calls[0][0]).toBe('/api/cms/pages/landing/home/?preview=1&levels=1');
  });

  it('creates a post with the fields the API accepts: author, categories, tags', async () => {
    fetchMock.mockResolvedValueOnce(json({ status: 'accepted' }, 202));
    await cmsApi.createPost({ title: 'T', slug: 't', status: 'draft', author: 'jane', categories: ['news'], tags: ['a'] });
    const body = JSON.parse(String((fetchMock.mock.calls[0][1] as RequestInit).body));
    expect(body).toEqual({ title: 'T', slug: 't', status: 'draft', author: 'jane', categories: ['news'], tags: ['a'] });
    expect(body).not.toHaveProperty('author_slug');
    expect(body).not.toHaveProperty('category_slugs');
  });

  it('surfaces the API error message (for example a slug that is taken)', async () => {
    fetchMock.mockResolvedValueOnce(json({ status: 409, code: 'ALREADY_EXISTS', message: "Post with slug 't' already exists" }, 409));
    await expect(cmsApi.createPost({ title: 'T', slug: 't', author: 'jane' })).rejects.toMatchObject({
      status: 409,
      message: "Post with slug 't' already exists",
    });
  });

  it('keeps component schemas of page types for component pickers', async () => {
    fetchMock.mockResolvedValueOnce(
      json({
        data: [
          {
            id: 'pt-1',
            name: 'Landing',
            slug: 'landing',
            schema: {
              fields: [{ name: 'Sections', key: 'sections', type: 'component_picker', components: ['rich_text'] }],
              components: { rich_text: { name: 'Rich text', fields: [{ name: 'Body', key: 'body', type: 'wysiwyg' }] } },
            },
          },
        ],
      })
    );
    const [type] = await cmsApi.listPageTypes();
    expect(type.components?.rich_text?.fields.map((f) => f.key)).toEqual(['body']);
  });
});
