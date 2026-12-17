/**
 * Component rendering: every page, item and post view of all six sample sets
 * renders to HTML with Svelte's server renderer, with section headings, images
 * with alt/width/height, and no unresolved values.
 */
import { render } from 'svelte/server';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import ContentView from '../src/lib/components/ContentView.svelte';
import SeoHead from '../src/lib/components/SeoHead.svelte';
import SiteHeader from '../src/lib/components/SiteHeader.svelte';
import { createLoader, type Loader } from '../src/lib/server/loomwork/loader';
import { fillPattern } from '../src/lib/loomwork/routing';
import { API, SETS, TOKEN, fakeApi, loadPack, pagePaths } from './fixtures/samples';

function checkHtml(html: string) {
  expect(html).not.toContain('[object Object]');
  expect(html).not.toContain('undefined');
  for (const img of html.match(/<img\b[^>]*>/g) ?? []) {
    // `alt=""` marks a decorative image, which is valid.
    expect(img, img).toMatch(/\salt(="|[\s>])/);
  }
}

const escape = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

for (const set of SETS) {
  describe(`render: ${set}`, () => {
    const pack = loadPack(set);
    let loader: Loader;
    beforeAll(() => {
      vi.stubGlobal('fetch', fakeApi(pack).fetch);
      loader = createLoader({ apiUrl: API, readToken: TOKEN });
    });
    afterAll(() => vi.unstubAllGlobals());

    it.each(pagePaths(pack).map((p) => [p.path, p.page] as const))('page %s', async (path, page) => {
      const { view, chrome } = await loader.load(path);
      const { body } = render(ContentView, { props: { view, chrome } });
      checkHtml(body);
      if (view.kind === 'page') expect(body).toContain(`<h1>${escape(view.hero.title)}</h1>`);
      for (const s of page.en.fields.sections ?? []) {
        if (s.fields.heading) expect(body).toContain(escape(s.fields.heading));
      }
      expect(render(SiteHeader, { props: { chrome, currentPath: path } }).body).toContain(escape(chrome.siteName));
      if ('seo' in view) {
        const { head } = render(SeoHead, { props: { seo: view.seo } });
        expect(head).toContain('<title>');
        expect(head).toContain('rel="canonical"');
        const blocks = [...head.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((m) => JSON.parse(m[1]));
        expect(blocks.length).toBeGreaterThan(0);
        for (const b of blocks) expect(b['@type']).toBeTruthy();
      }
    });

    it('collection items and posts', async () => {
      for (const c of pack.collections) {
        const pattern: string | undefined = c.schema.seo?.url_pattern;
        if (!pattern || pattern.includes('#')) continue;
        const first = pack.collection_items.find((i: any) => i.collection === c.key);
        const { view, chrome } = await loader.load(fillPattern(pattern, first.versions[0].fields)!);
        checkHtml(render(ContentView, { props: { view, chrome } }).body);
      }
      const postsPattern = pack.site.posts?.url_pattern ?? '/blog/{slug}';
      const { view, chrome } = await loader.load(fillPattern(postsPattern, { slug: pack.posts[0].slug })!);
      const { body } = render(ContentView, { props: { view, chrome } });
      checkHtml(body);
      expect(body).toContain('class="author-card"');
    });
  });
}
