import { describe, expect, it, vi } from 'vitest';
import { findNeighbours, hasPostNav, postNavHtml, postNeighbours, sortNewestFirst, NEIGHBOUR_PAGE_SIZE } from '@/lib/loomwork/post-nav';

const p = (slug: string, published: string | null) => ({ slug, published });
const posts = [p('b', '2026-02-01T00:00:00Z'), p('a', '2026-01-01T00:00:00Z'), p('c', '2026-03-01T00:00:00Z')];

describe('postNeighbours', () => {
  it('orders newest first: previous is the older post, next the newer one', () => {
    expect(sortNewestFirst(posts).map((x) => x.slug)).toEqual(['c', 'b', 'a']);
    const n = postNeighbours(posts, 'b');
    expect(n.previous?.slug).toBe('a');
    expect(n.next?.slug).toBe('c');
  });

  it('the oldest post has only a next, the newest only a previous', () => {
    expect(postNeighbours(posts, 'a')).toEqual({ previous: null, next: posts[0] });
    expect(postNeighbours(posts, 'c')).toEqual({ previous: posts[0], next: null });
  });

  it('nothing for a single post or a post that is not listed', () => {
    expect(postNeighbours([posts[0]!], 'b')).toEqual({ previous: null, next: null });
    expect(postNeighbours(posts, 'zzz')).toEqual({ previous: null, next: null });
  });

  it('keeps the list order for posts published at the same time and treats drafts as newest', () => {
    const same = [p('x', '2026-01-01T00:00:00Z'), p('y', '2026-01-01T00:00:00Z'), p('draft', null)];
    expect(sortNewestFirst(same).map((s) => s.slug)).toEqual(['draft', 'x', 'y']);
    expect(postNeighbours(same, 'x')).toEqual({ previous: same[1], next: same[2] });
  });

  it('ignores duplicates (a post listed twice across pages)', () => {
    expect(postNeighbours([...posts, posts[0]!], 'b').previous?.slug).toBe('a');
  });
});

describe('findNeighbours', () => {
  const pages = [[p('e', '2026-05-01'), p('d', '2026-04-01')], [p('c', '2026-03-01'), p('b', '2026-02-01')], [p('a', '2026-01-01')]];
  const loader = () =>
    vi.fn(async (page: number) => ({ data: pages[page - 1] ?? [], meta: { next_page: page < pages.length ? page + 1 : null } }));

  it('stops as soon as the post and the one after it are known', async () => {
    const load = loader();
    expect(await findNeighbours(load, 'e')).toEqual({ previous: pages[0]![1], next: null });
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('pages on when the post is last on a page', async () => {
    const load = loader();
    const n = await findNeighbours(load, 'd');
    expect([n.previous?.slug, n.next?.slug]).toEqual(['c', 'e']);
    expect(load).toHaveBeenCalledTimes(2);
  });

  it('reads to the end for the oldest post, and gives up after maxPages', async () => {
    expect((await findNeighbours(loader(), 'a')).next?.slug).toBe('b');
    const load = loader();
    expect(await findNeighbours(load, 'missing', 2)).toEqual({ previous: null, next: null });
    expect(load).toHaveBeenCalledTimes(2);
  });

  it('asks for the API maximum per page', () => {
    expect(NEIGHBOUR_PAGE_SIZE).toBe(100);
  });
});

describe('postNavHtml', () => {
  it('renders a labelled nav with rel links, escaped titles, dates and decorative thumbnails', () => {
    const html = postNavHtml({
      previous: { href: '/blog/a/', title: 'Older <post>', date: 'Jan 1, 2026', iso: '2026-01-01', image: { src: '/a.jpg', alt: 'A' } },
      next: { href: '/blog/c/', title: 'Newer & better' },
    });
    expect(html).toMatch(/^<nav class="post-nav" aria-label="More posts">/);
    expect(html).toContain('<li class="post-nav__item post-nav__item--previous"><a class="post-nav__link" href="/blog/a/" rel="prev">');
    expect(html).toContain('<li class="post-nav__item post-nav__item--next"><a class="post-nav__link" href="/blog/c/" rel="next">');
    expect(html).toContain('<span class="post-nav__label">Previous post</span><span class="post-nav__title">Older &lt;post&gt;</span>');
    expect(html).toContain('<time class="post-nav__date" datetime="2026-01-01">Jan 1, 2026</time>');
    expect(html).toContain('<img class="post-nav__thumb" src="/a.jpg" alt="" width="64" height="64" loading="lazy" decoding="async" data-no-lightbox>');
    expect(html).toContain('Newer &amp; better');
    expect(html.match(/aria-hidden="true"/g)).toHaveLength(2);
  });

  it('renders one side alone, and nothing without neighbours', () => {
    const html = postNavHtml({ previous: null, next: { href: '/n/', title: 'N' } });
    expect(html).not.toContain('post-nav__item--previous');
    expect(html).toContain('rel="next"');
    expect(postNavHtml({ previous: null, next: null })).toBe('');
    expect(postNavHtml(null)).toBe('');
    expect(hasPostNav({ previous: null, next: null })).toBe(false);
  });
});
