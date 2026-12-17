/**
 * Blog posts: previous / next links at the bottom, and the post body as a lightbox scope.
 */
import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { PageRenderer } from '@/components/PageRenderer';
import { PostNav } from '@/components/Views';
import { buildPageModel, type DataSource } from '@/lib/loomwork/page-model';
import { postNavHtml } from '@/lib/loomwork/post-nav';
import { resolveRoute } from '@/lib/loomwork/routing';
import { fixture, SAMPLE_SETS } from '../fixtures';

const postModel = async (f: ReturnType<typeof fixture>, slug: string, ds: DataSource = f.ds) => {
  const model = await buildPageModel(f.index, resolveRoute(f.index, `${f.index.postsBase}/${slug}`)!, ds);
  if (model?.view !== 'post') throw new Error(`no post ${slug}`);
  return model;
};

describe.each(SAMPLE_SETS.filter((s) => fixture(s).posts.length > 1))('%s', (slug) => {
  const f = fixture(slug);

  it('a post in the middle links to the older (prev) and newer (next) post', async () => {
    const [newer, post, older] = f.posts;
    const model = await postModel(f, post!.slug);
    expect(model.nav.next?.title).toBe(newer!.title);
    expect(model.nav.previous?.title).toBe(f.posts.length > 2 ? older!.title : undefined);
    const html = renderToStaticMarkup(<PageRenderer model={model} />);
    expect(html).toContain('<nav class="post-nav" aria-label="More posts">');
    const nav = html.slice(html.indexOf('<nav class="post-nav"'));
    expect(nav).toContain(`<a class="post-nav__link" rel="next" href="${model.nav.next!.href}">`);
    if (model.nav.previous) expect(nav).toContain(`<a class="post-nav__link" rel="prev" href="${model.nav.previous.href}">`);
    expect(nav).toContain('<span class="post-nav__label">Next post</span>');
    // after the body and the author, before related posts
    expect(html.indexOf('post-nav')).toBeGreaterThan(html.indexOf('post__body'));
    if (html.includes('Related posts')) expect(html.indexOf('post-nav')).toBeLessThan(html.indexOf('Related posts'));
  });

  it('the newest post has only "Previous post", the oldest only "Next post"', async () => {
    const newest = await postModel(f, f.posts[0]!.slug);
    expect(newest.nav.next).toBeNull();
    expect(newest.nav.previous?.title).toBe(f.posts[1]!.title);
    const oldest = await postModel(f, f.posts.at(-1)!.slug);
    expect(oldest.nav.previous).toBeNull();
    expect(renderToStaticMarkup(<PageRenderer model={oldest} />)).not.toContain('post-nav__item--previous');
  });

  it('the post body is a lightbox scope', async () => {
    const html = renderToStaticMarkup(<PageRenderer model={await postModel(f, f.posts[0]!.slug)} />);
    expect(html).toMatch(/<div class="prose post__body" data-lightbox-scope="true">/);
  });
});

describe('post nav', () => {
  it('asks for same-locale posts without bodies, a page of 100 at a time', async () => {
    const f = fixture('relay');
    const posts = vi.fn(f.ds.posts);
    await postModel(f, f.posts[1]!.slug, { ...f.ds, posts });
    expect(posts).toHaveBeenCalledWith({ page: 1, pageSize: 100, locale: f.index.defaultLocale });
  });

  it('a list that fails leaves the post without the nav', async () => {
    const f = fixture('relay');
    const model = await postModel(f, f.posts[1]!.slug, { ...f.ds, posts: (o) => (o.pageSize === 100 ? Promise.reject(new Error('down')) : f.ds.posts(o)) });
    expect(model.nav).toEqual({ previous: null, next: null });
    expect(renderToStaticMarkup(<PageRenderer model={model} />)).not.toContain('post-nav');
  });

  it('the React component renders the same elements as postNavHtml', () => {
    const nav = {
      previous: { href: '/blog/a/', title: 'A & B', date: 'Jan 1, 2026', iso: '2026-01-01T00:00:00Z', image: { src: '/a.jpg', alt: 'A' } },
      next: { href: '/blog/c/', title: 'C', date: null, iso: null, image: null },
    };
    // same tags and classes in the same order (attribute order and spelling differ between React and the string)
    const shape = (h: string) => [...h.matchAll(/<(\w+)[^>]*?(?:class="([^"]*)")?[^>]*>/g)].map((m) => `${m[1]}.${m[2] ?? ''}`).join(' ');
    const react = renderToStaticMarkup(<PostNav nav={nav} />);
    expect(shape(react)).toBe(shape(postNavHtml(nav)));
    expect(react).toContain('aria-label="More posts"');
    expect(react).toContain('data-no-lightbox');
  });
});
