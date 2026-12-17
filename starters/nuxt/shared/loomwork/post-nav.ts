/**
 * Previous / next post links at the bottom of a blog post. Framework-neutral, no dependencies, identical in all
 * four JavaScript starters and the website.
 *
 * Order is the blog's: by published date, newest first (the posts list's own order). "Previous" is the older
 * neighbour, "Next" the newer one. Fetch the list the post page already uses (same locale, same preview mode,
 * no bodies) with `findNeighbours`; `postNeighbours` is the pure part.
 *
 * Markup (`postNavHtml`, or the same structure in a framework component):
 *
 *   <nav class="post-nav" aria-label="More posts">
 *     <ul class="post-nav__list" role="list">
 *       <li class="post-nav__item post-nav__item--previous">
 *         <a class="post-nav__link" href="…" rel="prev">
 *           <span class="post-nav__arrow" aria-hidden="true">←</span>
 *           <img class="post-nav__thumb" …>                                  (when the post has a featured image)
 *           <span class="post-nav__text">
 *             <span class="post-nav__label">Previous post</span>
 *             <span class="post-nav__title">…</span>
 *             <time class="post-nav__date" datetime="…">…</time>              (when it has a date)
 *           </span>
 *         </a>
 *       </li>
 *       <li class="post-nav__item post-nav__item--next"> … rel="next" … → </li>
 *     </ul>
 *   </nav>
 */

/** What neighbour lookup needs from a post (posts from any client or view model fit). */
export interface DatedPost {
  slug: string;
  published?: string | null;
}

export interface PostNeighbours<T> {
  /** The older post (shown first, "Previous post"). */
  previous: T | null;
  /** The newer post ("Next post"). */
  next: T | null;
}

/** How many posts to ask for per request when looking for a post's neighbours (the API's maximum). */
export const NEIGHBOUR_PAGE_SIZE = 100;

export interface PostNavLabels {
  nav: string;
  previous: string;
  next: string;
}

export const POST_NAV_LABELS: PostNavLabels = { nav: 'More posts', previous: 'Previous post', next: 'Next post' };

/** Labels from a starter's interface strings (`morePosts`, `previousPost`, `nextPost`), English where one is missing. */
export const postNavLabels = (t: Partial<Record<'morePosts' | 'previousPost' | 'nextPost', string>> | null | undefined): PostNavLabels => ({
  nav: t?.morePosts || POST_NAV_LABELS.nav,
  previous: t?.previousPost || POST_NAV_LABELS.previous,
  next: t?.nextPost || POST_NAV_LABELS.next,
});

const time = (p: DatedPost) => {
  const t = p.published ? Date.parse(p.published) : NaN;
  return Number.isNaN(t) ? Infinity : t; // unpublished drafts (preview) count as the newest
};

/** Newest first; stable, so posts published at the same moment keep the list's order. */
export function sortNewestFirst<T extends DatedPost>(posts: readonly T[]): T[] {
  return posts
    .map((p, i) => ({ p, i, t: time(p) }))
    .sort((a, b) => (a.t === b.t ? a.i - b.i : b.t - a.t))
    .map((x) => x.p);
}

/** The older and newer neighbours of `slug` in `posts` (any order). Both null when the post isn't listed. */
export function postNeighbours<T extends DatedPost>(posts: readonly T[], slug: string): PostNeighbours<T> {
  const sorted = sortNewestFirst(posts.filter((p, i) => posts.findIndex((q) => q.slug === p.slug) === i));
  const at = sorted.findIndex((p) => p.slug === slug);
  if (at < 0) return { previous: null, next: null };
  return { previous: sorted[at + 1] ?? null, next: sorted[at - 1] ?? null };
}

/** One page of a posts list, as the client returns it. */
export interface PostPage<T> {
  data: T[];
  meta: { next_page?: number | null };
}

/**
 * Page through a posts list (newest first) until `slug` and the post after it are known, then return its
 * neighbours. `load(page)` fetches one page of `NEIGHBOUR_PAGE_SIZE` posts without bodies, in the post's locale
 * and preview mode; most blogs need a single request.
 */
export async function findNeighbours<T extends DatedPost>(
  load: (page: number) => Promise<PostPage<T>>,
  slug: string,
  maxPages = 20
): Promise<PostNeighbours<T>> {
  const all: T[] = [];
  for (let page = 1; page <= maxPages; page++) {
    const res = await load(page);
    all.push(...res.data);
    const at = all.findIndex((p) => p.slug === slug);
    if (!res.meta.next_page || (at >= 0 && at < all.length - 1)) break;
  }
  return postNeighbours(all, slug);
}

/** One side of the nav, ready to render. */
export interface PostNavLink {
  href: string;
  title: string;
  /** Formatted date, and the ISO timestamp for `datetime`. */
  date?: string | null;
  iso?: string | null;
  /** Featured image (shown as a small decorative thumbnail). */
  image?: { src: string; alt?: string } | null;
}

export interface PostNav {
  previous: PostNavLink | null;
  next: PostNavLink | null;
}

export const hasPostNav = (nav: PostNav | null | undefined): nav is PostNav => !!(nav && (nav.previous || nav.next));

const ESC: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const esc = (v: unknown) => String(v ?? '').replace(/[&<>"']/g, (c) => ESC[c]!);

function sideHtml(link: PostNavLink, side: 'previous' | 'next', labels: PostNavLabels): string {
  const rel = side === 'previous' ? 'prev' : 'next';
  const arrow = `<span class="post-nav__arrow" aria-hidden="true">${side === 'previous' ? '←' : '→'}</span>`;
  const thumb = link.image?.src
    ? `<img class="post-nav__thumb" src="${esc(link.image.src)}" alt="" width="64" height="64" loading="lazy" decoding="async" data-no-lightbox>`
    : '';
  const date = link.date ? `<time class="post-nav__date"${link.iso ? ` datetime="${esc(link.iso)}"` : ''}>${esc(link.date)}</time>` : '';
  const text =
    `<span class="post-nav__text"><span class="post-nav__label">${esc(labels[side])}</span>` +
    `<span class="post-nav__title">${esc(link.title)}</span>${date}</span>`;
  return (
    `<li class="post-nav__item post-nav__item--${side}">` +
    `<a class="post-nav__link" href="${esc(link.href)}" rel="${rel}">${arrow}${thumb}${text}</a></li>`
  );
}

/** The nav as HTML (empty when the post has no neighbours). Titles, URLs and labels are escaped. */
export function postNavHtml(nav: PostNav | null | undefined, labels: PostNavLabels = POST_NAV_LABELS): string {
  if (!hasPostNav(nav)) return '';
  const items = (nav.previous ? sideHtml(nav.previous, 'previous', labels) : '') + (nav.next ? sideHtml(nav.next, 'next', labels) : '');
  return `<nav class="post-nav" aria-label="${esc(labels.nav)}"><ul class="post-nav__list" role="list">${items}</ul></nav>`;
}
