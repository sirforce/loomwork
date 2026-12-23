/**
 * Map a request path to what to render, and list every route for static generation.
 * Pure functions over the site index; framework-neutral.
 */
import type { CollectionItem, Post } from '@loomwork-cms/client';
import { defaultLocaleOnly, localizePath, normalizePath, splitLocale, toLocalPath } from './paths';
import { FAQ_COLLECTION, findCollection, itemPath, type CollectionInfo, type PageEntry, type SiteIndex } from './site-index';
import type { ResolvedSeo } from './seo';

export const POSTS_PER_PAGE = 9;

export type BlogFilter = { type: 'category' | 'tag' | 'author'; slug: string };

export type Route =
  | { kind: 'page'; locale: string; path: string; page: PageEntry; collection: CollectionInfo | null }
  | { kind: 'blog'; locale: string; path: string; pageNumber: number; filter: BlogFilter | null }
  | { kind: 'post'; locale: string; path: string; slug: string }
  | { kind: 'item'; locale: string; path: string; collection: CollectionInfo; item: CollectionItem }
  | { kind: 'collection'; locale: string; path: string; collection: CollectionInfo }
  | { kind: 'faq'; locale: string; path: string; collection: CollectionInfo };

/** Path of the generated list for a collection without its own pages or index path. */
export const collectionListPath = (key: string) => `/collections/${key}`;

/** Where the blog listing for a filter lives: /journal, /journal/category/x, /journal/page/2 … */
export function blogPath(index: Pick<SiteIndex, 'postsBase'>, filter: BlogFilter | null = null, pageNumber = 1): string {
  const base = filter ? `${index.postsBase}/${filter.type}/${filter.slug}` : index.postsBase;
  return pageNumber > 1 ? `${base}/page/${pageNumber}` : base;
}

/** True when this path has a translation in `locale` (or is the default locale). */
export function isTranslated(index: SiteIndex, locale: string, path: string): boolean {
  return locale === index.defaultLocale || (index.localized[locale] ?? []).includes(path);
}

/**
 * Resolve a request path (with an optional locale prefix) to a route, or null for a 404.
 * Untranslated paths under a locale prefix still resolve: the page model falls back to the
 * default-locale content so a visitor who chose French (or another locale) is not bounced
 * to a dead end after one click.
 */
export function resolveRoute(index: SiteIndex, pathname: string): Route | null {
  const { locale, path } = splitLocale(pathname, index.locales, index.defaultLocale);

  const page = index.pages.find((p) => p.path === path);
  if (page) {
    const collection = index.collections.find((c) => c.basePath === path && c.hasDetail) ?? null;
    return { kind: 'page', locale, path, page, collection };
  }

  const base = index.postsBase;
  if (path === base || path.startsWith(`${base}/`)) {
    const rest = path.slice(base.length).split('/').filter(Boolean);
    const pageNum = (seg: string[]) => (seg.length === 2 && seg[0] === 'page' && /^[1-9]\d*$/.test(seg[1]!) ? Number(seg[1]) : null);
    if (rest.length === 0) return { kind: 'blog', locale, path, pageNumber: 1, filter: null };
    const n = pageNum(rest);
    if (n) return { kind: 'blog', locale, path, pageNumber: n, filter: null };
    if (rest.length === 1) {
      return { kind: 'post', locale, path, slug: rest[0]! };
    }
    const [type, slug, ...more] = rest;
    if ((type === 'category' || type === 'tag' || type === 'author') && slug) {
      // Category/tag/author listings: available under every locale prefix (content falls back).
      const list = type === 'category' ? index.categories : type === 'tag' ? index.tags : index.authors;
      if (!list.some((t) => t.slug === slug)) return null;
      const pn = more.length ? pageNum(more) : 1;
      if (!pn) return null;
      return { kind: 'blog', locale, path, pageNumber: pn, filter: { type, slug } };
    }
    return null;
  }

  for (const collection of index.collections) {
    if (!collection.hasDetail) continue;
    const item = collection.items.find((i) => itemPath(i, index.baseUrl) === path);
    if (item) return { kind: 'item', locale, path, collection, item };
  }

  const listed = index.collections.find((c) => c.basePath === path);
  if (listed) return { kind: 'collection', locale, path, collection: listed };

  const m = /^\/collections\/([^/]+)$/.exec(path);
  if (m) {
    const collection = findCollection(index, m[1]!);
    if (collection && !collection.basePath) return { kind: 'collection', locale, path, collection };
  }

  if (path === '/faq') {
    const faqs = findCollection(index, FAQ_COLLECTION);
    if (faqs && faqs.items.length) return { kind: 'faq', locale, path, collection: faqs };
  }
  return null;
}

/** Number of listing pages for a number of posts. */
export const pageCount = (count: number) => Math.max(1, Math.ceil(count / POSTS_PER_PAGE));

/**
 * Every route the site serves, as request paths (with locale prefixes). Used for static
 * generation and the smoke tests. `posts` are the default-locale post summaries.
 */
export function allRoutes(index: SiteIndex, posts: Post[]): string[] {
  const routes = new Set<string>();
  const def = index.defaultLocale;
  const postPath = (p: Post) => {
    const url = toLocalPath((p as Post & { seo?: ResolvedSeo }).seo?.url ?? null, index.baseUrl);
    return url ? normalizePath(url) : `${index.postsBase}/${p.slug}`;
  };

  for (const p of index.pages) if (p.path) routes.add(p.path);
  for (let n = 1; n <= pageCount(posts.length); n++) routes.add(blogPath(index, null, n));
  const filters: Array<[BlogFilter['type'], { slug: string }[], (p: Post) => string[]]> = [
    ['category', index.categories, (p) => p.categories.map((c) => c.slug)],
    ['tag', index.tags, (p) => p.tags.map((t) => t.slug)],
    ['author', index.authors, (p) => [p.author?.slug].filter(Boolean) as string[]],
  ];
  for (const [type, terms, slugsOf] of filters) {
    for (const term of terms) {
      const count = posts.filter((p) => slugsOf(p).includes(term.slug)).length;
      if (!count) continue;
      for (let n = 1; n <= pageCount(count); n++) routes.add(blogPath(index, { type, slug: term.slug }, n));
    }
  }
  for (const p of posts) routes.add(postPath(p));
  for (const c of index.collections) {
    for (const item of c.items) {
      const path = itemPath(item, index.baseUrl);
      if (path) routes.add(path);
    }
    if (c.basePath && !index.pages.some((p) => p.path === c.basePath)) routes.add(c.basePath);
    if (!c.basePath && c.key !== FAQ_COLLECTION && c.items.length) routes.add(collectionListPath(c.key));
  }
  if (!index.pages.some((p) => p.path === '/faq') && findCollection(index, FAQ_COLLECTION)?.items.length) routes.add('/faq');

  const out = [...routes];
  for (const locale of index.locales) {
    if (locale === def) continue;
    for (const path of index.localized[locale] ?? []) out.push(localizePath(path, locale, def));
    out.push(localizePath(index.postsBase, locale, def));
  }
  return [...new Set(out)].sort();
}

export interface LanguageLink {
  locale: string;
  href: string;
  current: boolean;
}

/**
 * Language switcher links for the current item: the item's hreflang alternates, plus any
 * translation the index knows about (so the switcher still works if alternates are partial).
 */
export function languageLinks(index: SiteIndex, route: Pick<Route, 'locale' | 'path' | 'kind'>, seo: ResolvedSeo | null): LanguageLink[] {
  if (index.locales.length < 2) return [];
  // The site's own pages and the shop have one address, in the default locale: nothing to switch to
  if (defaultLocaleOnly(route.path, !!index.commerce)) return [];
  const def = index.defaultLocale;
  const hrefs = new Map<string, string>();
  for (const alt of seo?.alternates ?? []) {
    if (alt.hreflang === 'x-default' || !index.locales.includes(alt.hreflang)) continue;
    const local = toLocalPath(alt.href, index.baseUrl);
    if (local) hrefs.set(alt.hreflang, normalizePath(local));
  }
  const listing = route.kind === 'blog' && route.path === index.postsBase;
  for (const locale of index.locales) {
    if (hrefs.has(locale)) continue;
    // Always keep the visitor in their chosen locale: untranslated pages fall back in resolveRoute.
    hrefs.set(locale, localizePath(route.path, locale, def));
  }
  return index.locales
    .filter((l) => hrefs.has(l))
    .map((locale) => ({ locale, href: hrefs.get(locale)!, current: locale === route.locale }));
}
