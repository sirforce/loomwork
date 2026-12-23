/**
 * The loader and schema-driven renderer against all six sample sets, served by
 * a fake API built from samples/dist. Every page, every section, every
 * collection with its own route, the blog and localized routes.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { CORE_SECTIONS, LAYOUT_SECTIONS } from '../src/lib/loomwork/content';
import { createLoader, type Loader } from '../src/lib/server/loomwork/loader';
import { fillPattern } from '../src/lib/loomwork/routing';
import { API, SETS, TOKEN, WRITE, fakeApi, loadPack, pagePaths } from './fixtures/samples';

for (const set of SETS) {
  describe(`sample set: ${set}`, () => {
    const pack = loadPack(set);
    const api = fakeApi(pack);
    let loader: Loader;

    beforeAll(() => {
      vi.stubGlobal('fetch', api.fetch);
      loader = createLoader({ apiUrl: API, readToken: TOKEN, previewToken: WRITE, siteUrl: 'http://localhost:4200' });
    });
    afterAll(() => vi.unstubAllGlobals());

    const pages = pagePaths(pack);

    it.each(pages.map((p) => [p.path, p.page] as const))('renders the page at %s', async (path, page) => {
      const { view, chrome } = await loader.load(path);
      expect(view.kind).toBe('page');
      if (view.kind !== 'page') return;
      expect(view.pageType).toBe(page.page_type);
      expect(view.hero.title.length).toBeGreaterThan(0);
      // Every section in the content becomes a section view, core ones flagged.
      const sections = (page.en.fields.sections ?? []) as Array<{ type: string }>;
      expect(view.sections.map((s) => s.type)).toEqual(sections.map((s) => s.type));
      for (const s of view.sections) {
        expect(s.core).toBe((CORE_SECTIONS as readonly string[]).includes(s.type));
        const laidOut = (LAYOUT_SECTIONS as readonly string[]).includes(s.type);
        // The plan grid and the comparison table have components that read `fields`; other non-core sections render from `views`.
        if (laidOut) expect(Object.keys(s.fields).length).toBeGreaterThan(1);
        else if (!s.core) expect(s.views.length).toBeGreaterThan(0);
        if (s.type === 'faq_list') {
          expect(s.fields.faqs.length).toBeGreaterThan(0);
          for (const f of s.fields.faqs) expect(typeof f.question).toBe('string');
        }
        if (s.type === 'gallery') for (const img of s.fields.images) expect(img).toHaveProperty('src');
      }
      if (page.page_type === 'contact-page') expect(view.contact?.email ?? view.contact?.phone).toBeTruthy();
      // <head> data: canonical on the site URL, JSON-LD with types.
      expect(view.seo.canonical).toMatch(/^http:\/\/localhost:4200\//);
      for (const node of view.seo.json_ld ?? []) expect(node['@type']).toBeTruthy();
      expect(chrome.nav[0].href).toBe('/');
      expect(chrome.siteName).toBe(pack.site.name);
    });

    it('builds navigation with home, blog, FAQ and contact', async () => {
      const { chrome } = await loader.load('/');
      const hrefs = chrome.nav.map((n) => n.href);
      const postsBase = (pack.site.posts?.url_pattern ?? '/blog/{slug}').replace(/\/\{slug\}$/, '');
      expect(hrefs).toContain(postsBase);
      expect(chrome.nav.some((n) => n.label === 'FAQ')).toBe(true);
      expect(chrome.nav.some((n) => n.label === 'Contact')).toBe(true);
    });

    it('renders an item route for every collection with its own url pattern', async () => {
      for (const c of pack.collections) {
        const pattern: string | undefined = c.schema.seo?.url_pattern;
        if (!pattern || pattern.includes('#')) continue;
        const first = pack.collection_items.find((i: any) => i.collection === c.key);
        if (!first) continue;
        const path = fillPattern(pattern, first.versions[0].fields)!;
        const { view } = await loader.load(path);
        expect(view.kind, `${c.key} ${path}`).toBe('item');
        if (view.kind === 'item') expect(view.details.length + (view.hero.title ? 1 : 0)).toBeGreaterThan(0);
        // The parent path lists the collection (as part of a page, or a generated index).
        const parent = path.replace(/\/[^/]+$/, '') || '/';
        const index = await loader.load(parent);
        expect(['page', 'listing']).toContain(index.view.kind);
      }
    });

    it('renders anchored collections inline on their page, without repeating referenced items', async () => {
      const { view } = await loader.load('/faq');
      expect(view.kind).toBe('page');
      if (view.kind !== 'page') return;
      const referenced = new Set(view.sections.flatMap((s) => (s.fields.faqs ?? []).map((f: any) => f.__anchor)));
      for (const l of view.listings) for (const i of l.inline) expect(referenced.has(i.anchor)).toBe(false);
    });

    it('renders the blog index, a post, and author, category and tag archives', async () => {
      const postsPattern = pack.site.posts?.url_pattern ?? '/blog/{slug}';
      const base = postsPattern.replace(/\/\{slug\}$/, '');
      const index = await loader.load(base);
      const posts = index.view.kind === 'blog' ? index.view.posts : index.view.kind === 'page' ? index.view.posts : undefined;
      expect(posts?.cards.length).toBeGreaterThan(0);
      // Pagination, for sets with more than one page of posts (9 per page)
      if (pack.posts.length > 9) {
        expect(posts?.next).toBe(`${base}?page=2`);
        const page2 = await loader.load(base, { page: 2 });
        expect(page2.view.kind === 'blog' ? page2.view.posts.prev : page2.view.kind === 'page' ? page2.view.posts?.prev : null).toBe(base);
      } else expect(posts?.next).toBeNull();

      const p = pack.posts[0];
      const { view } = await loader.load(fillPattern(postsPattern, { slug: p.slug })!);
      expect(view.kind).toBe('post');
      if (view.kind !== 'post') return;
      expect(view.body.length).toBeGreaterThan(100);
      expect(view.authorCard.name.length).toBeGreaterThan(0);
      expect(view.terms.categories.length).toBe(p.categories.length);
      expect(view.seo.json_ld?.some((n) => n['@type'] === 'BlogPosting')).toBe(true);

      for (const [kind, slug] of [['author', p.author], ['category', p.categories[0]], ['tag', p.tags[0]]]) {
        const res = await loader.load(`${base}/${kind}/${slug}`);
        expect(res.view.kind, `${kind}/${slug}`).toBe('blog');
        if (res.view.kind === 'blog') expect(res.view.posts.cards.length).toBeGreaterThan(0);
      }
    });

    it('serves localized routes for every non-default locale', async () => {
      const locales: string[] = pack.site.locales ?? ['en'];
      for (const loc of locales.filter((l) => l !== (pack.site.default_locale ?? 'en'))) {
        const { view, chrome } = await loader.load(`/${loc}`);
        expect(view.kind).toBe('page');
        expect(chrome.locale).toBe(loc);
        expect(chrome.nav[0].href).toBe(`/${loc}`);
        expect(chrome.locales.find((l) => l.current)?.locale).toBe(loc);
        expect(chrome.locales.find((l) => l.locale === 'en')?.href).toBe('/');
      }
    });

    it('applies redirects and answers 404 for unknown paths', async () => {
      for (const r of pack.redirects ?? []) {
        const path = r.from.replace('*', 'example');
        const rule = await loader.redirectFor(path);
        expect(rule?.status).toBe(r.status);
      }
      expect((await loader.load('/no-such-page-here')).view.kind).toBe('notfound');
    });

    it('lists any collection at /collections/<key>', async () => {
      const key = pack.collections[0].key;
      const { view } = await loader.load(`/collections/${key}`);
      expect(view.kind).toBe('listing');
    });

    it('never sends the write key with published reads', async () => {
      api.requests.length = 0;
      await loader.load('/');
      expect(api.requests.every((r) => !r.includes(WRITE))).toBe(true);
    });
  });
}

describe('preview', () => {
  it('reads drafts with the write key only when preview is on', async () => {
    const pack = loadPack('relay');
    const api = fakeApi(pack);
    vi.stubGlobal('fetch', api.fetch);
    const loader = createLoader({ apiUrl: API, readToken: TOKEN, previewToken: WRITE });
    await loader.load('/', { preview: true });
    expect(api.requests.some((r) => r.includes('preview=1'))).toBe(true);
    vi.unstubAllGlobals();
  });
});
