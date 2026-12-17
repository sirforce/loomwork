/**
 * Blog posts: previous / next links at the bottom (src/lib/loomwork/post-nav.ts) and the post body as a lightbox
 * scope, over every sample set with posts.
 */
import { render as ssr } from 'svelte/server';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import ContentView from '../src/lib/components/ContentView.svelte';
import { createLoader, type Loader } from '../src/lib/server/loomwork/loader';
import { findNeighbours, postNavHtml, postNeighbours, sortNewestFirst } from '../src/lib/loomwork/post-nav';
import { fillPattern } from '../src/lib/loomwork/routing';
import { API, SETS, TOKEN, fakeApi, loadPack } from './fixtures/samples';

async function render(component: any, props: Record<string, unknown>) {
  return ssr(component, { props }).body.replace(/<!--[\s\S]*?-->/g, '');
}

describe('post-nav core', () => {
  // post-nav.ts is identical in all four JavaScript starters and the website (like lightbox.ts).
  const next = resolve(__dirname, '..', '..', 'nextjs', 'src', 'lib', 'loomwork', 'post-nav.ts');
  it.skipIf(!existsSync(next))('matches the Next.js starter’s copy', () => {
    expect(readFileSync(resolve(__dirname, '..', 'src', 'lib', 'loomwork', 'post-nav.ts'), 'utf8')).toBe(readFileSync(next, 'utf8'));
  });

  it('previous is the older post, next the newer; the ends have one side', async () => {
    const posts = [{ slug: 'b', published: '2026-02-01' }, { slug: 'c', published: '2026-03-01' }, { slug: 'a', published: '2026-01-01' }];
    expect(sortNewestFirst(posts).map((p) => p.slug)).toEqual(['c', 'b', 'a']);
    expect(postNeighbours(posts, 'b')).toEqual({ previous: posts[2], next: posts[1] });
    expect(postNeighbours(posts, 'c').next).toBeNull();
    expect(postNeighbours(posts, 'a').previous).toBeNull();
    expect(await findNeighbours(async () => ({ data: posts, meta: { next_page: null } }), 'a')).toEqual({ previous: null, next: posts[0] });
  });

  it('labels can be translated', () => {
    const html = postNavHtml({ previous: { href: '/a/', title: 'A' }, next: null }, { nav: 'Autres articles', previous: 'Article précédent', next: 'Article suivant' });
    expect(html).toContain('aria-label="Autres articles"');
    expect(html).toContain('Article précédent');
  });
});

for (const set of SETS) {
  const pack = loadPack(set);
  const published = pack.posts.filter((p: any) => (p.status ?? 'published') === 'published');
  if (published.length < 2) continue;
  describe(`sample set ${set}`, () => {
    let loader: Loader;
    let api: ReturnType<typeof fakeApi>;
    beforeAll(() => {
      api = fakeApi(pack);
      vi.stubGlobal('fetch', api.fetch);
      loader = createLoader({ apiUrl: API, readToken: TOKEN });
    });
    afterAll(() => vi.unstubAllGlobals());

    const sorted = [...published].sort((a: any, b: any) => String(b.published_at).localeCompare(String(a.published_at)));
    const path = (p: any) => fillPattern(pack.site.posts?.url_pattern ?? '/blog/{slug}', { slug: p.slug })!;
    const title = (p: any) => p.versions[0].title;

    it('a post links to the older (rel=prev) and newer (rel=next) post after the author', async () => {
      const { view, chrome } = await loader.load(path(sorted[1]));
      if (view.kind !== 'post') throw new Error('not a post');
      expect(view.nav?.next?.title).toBe(title(sorted[0]));
      expect(view.nav?.previous?.title).toBe(sorted[2] ? title(sorted[2]) : undefined);
      const out = await render(ContentView, { view, chrome });
      expect(out).toContain('<nav class="post-nav" aria-label="More posts">');
      expect(out).toContain(`<a class="post-nav__link" href="${view.nav!.next!.href}" rel="next">`);
      if (sorted[2]) expect(out).toContain(`<a class="post-nav__link" href="${view.nav!.previous!.href}" rel="prev">`);
      expect(out.indexOf('post-nav__list')).toBeGreaterThan(out.indexOf('author-card'));
      // the list is fetched without bodies, 100 at a time, in the post's locale
      expect(api.requests.some((r) => r.startsWith('/v2/posts/?') && r.includes('page_size=100') && r.includes('exclude_body=true'))).toBe(true);
    });

    it('the newest post has only a previous link', async () => {
      const { view, chrome } = await loader.load(path(sorted[0]));
      const out = await render(ContentView, { view, chrome });
      expect(out).toContain('post-nav__item--previous');
      expect(out).not.toContain('post-nav__item--next');
    });

    it('the post body is a lightbox scope', async () => {
      const { view, chrome } = await loader.load(path(sorted[0]));
      expect(await render(ContentView, { view, chrome })).toMatch(/<div class="container narrow prose post-body" data-lightbox-scope[ =>]/);
    });
  });
}
