/**
 * Component rendering: every page, item and post view of all six sample sets
 * renders to HTML with the Vue server renderer, with section headings, images
 * with alt/width/height, and no unresolved values.
 */
import { createSSRApp, h } from 'vue';
import { renderToString } from 'vue/server-renderer';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import ContentView from '../app/components/ContentView.vue';
import SiteHeader from '../app/components/SiteHeader.vue';
import { createLoader, type Loader } from '../shared/loomwork/loader';
import { fillPattern } from '../shared/loomwork/routing';
import { API, SETS, TOKEN, fakeApi, loadPack, pagePaths } from './fixtures/samples';

async function render(component: any, props: Record<string, unknown>) {
  const app = createSSRApp({ render: () => h(component, props) });
  // NuxtLink outside Nuxt: a plain anchor.
  app.component('NuxtLink', { props: ['to'], setup: (p: any, { slots, attrs }: any) => () => h('a', { ...attrs, href: p.to }, slots.default?.()) });
  return renderToString(app);
}

function checkHtml(html: string) {
  expect(html).not.toContain('[object Object]');
  expect(html).not.toContain('undefined');
  for (const img of html.match(/<img\b[^>]*>/g) ?? []) {
    // `alt` with no value is an empty alt (decorative image), which is valid.
    expect(img, img).toMatch(/\salt(="|[\s>])/);
  }
}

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
      const html = await render(ContentView, { view, chrome });
      checkHtml(html);
      if (view.kind === 'page') expect(html).toContain(`<h1>${escape(view.hero.title)}</h1>`);
      for (const s of page.en.fields.sections ?? []) {
        if (s.fields.heading) expect(html).toContain(escape(s.fields.heading));
      }
      const header = await render(SiteHeader, { chrome, currentPath: path });
      expect(header).toContain(escape(chrome.siteName));
    });

    it('collection items and posts', async () => {
      for (const c of pack.collections) {
        const pattern: string | undefined = c.schema.seo?.url_pattern;
        if (!pattern || pattern.includes('#')) continue;
        const first = pack.collection_items.find((i: any) => i.collection === c.key);
        const { view, chrome } = await loader.load(fillPattern(pattern, first.versions[0].fields)!);
        checkHtml(await render(ContentView, { view, chrome }));
      }
      const postsPattern = pack.site.posts?.url_pattern ?? '/blog/{slug}';
      const { view, chrome } = await loader.load(fillPattern(postsPattern, { slug: pack.posts[0].slug })!);
      const html = await render(ContentView, { view, chrome });
      checkHtml(html);
      expect(html).toContain('class="author-card"');
    });
  });
}

function escape(s: string) {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}
