/**
 * The site index: everything the site needs to route requests, build navigation and
 * resolve references, discovered from the delivery API with a read key. Framework-neutral.
 *
 * Nothing here is specific to a content model. Page types and collections are
 * discovered at runtime, so the same code renders any content set:
 * - page types: the core types plus every type found among the published pages;
 * - collections: the children of the sitemap index, the site's llms.txt types and `faqs`;
 * - URLs: each item's resolved `seo.url` (from its type's `url_pattern`).
 */
import type { Author, CollectionItem, LoomworkClient, Page, Post, SiteSettings, Term } from '@loomwork-cms/client';
import { normalizePath, postsBasePath, splitLocale, toLocalPath } from './paths';
import type { ResolvedSeo } from './seo';
import { bannersOutdated } from './banners';

export const CORE_PAGE_TYPES = ['home', 'landing-page', 'contact-page'];
export const FAQ_COLLECTION = 'faqs';

export interface PageEntry {
  type: string;
  slug: string;
  /** Local path, e.g. "/about" ("/" for the home page); null when the type has no url_pattern. */
  path: string | null;
  title: string;
  summary: string | null;
  image: string | null;
  imageAlt: string | null;
  updated: string;
  fields: Record<string, unknown>;
  seo: ResolvedSeo | null;
}

export interface CollectionInfo {
  key: string;
  label: string;
  items: CollectionItem[];
  /** Common parent path of the items' detail pages ("/shop" for "/shop/{fields.slug}"), if any. */
  basePath: string | null;
  /** Items have their own pages (url_pattern without a #fragment). */
  hasDetail: boolean;
}

export type MediaDims = Record<string, { width: number; height: number }>;

export interface SiteIndex {
  site: SiteSettings;
  name: string;
  logo: string | null;
  baseUrl: string;
  locales: string[];
  defaultLocale: string;
  postsBase: string;
  pages: PageEntry[];
  collections: CollectionInfo[];
  media: MediaDims;
  authors: Author[];
  categories: Term[];
  tags: Term[];
  /** For each non-default locale, the (unprefixed) paths of items translated into it. */
  localized: Record<string, string[]>;
  /** The CMS has a commerce catalog (spec 057): /shop is served and "Shop" is in the navigation. */
  commerce?: boolean;
}

/** The seo block of a collection item (the API puts it in `meta`). */
export function itemSeo(item: CollectionItem | Record<string, unknown>): ResolvedSeo | null {
  const meta = (item as { meta?: { seo?: ResolvedSeo } }).meta;
  return meta?.seo ?? (item as { seo?: ResolvedSeo }).seo ?? null;
}

export function itemId(item: CollectionItem | Record<string, unknown>): number | null {
  const id = (item as { meta?: { id?: number } }).meta?.id;
  return typeof id === 'number' ? id : null;
}

/** "newsletter-issues" → "Newsletter issues" */
export function humanize(key: string): string {
  const s = key.replace(/[_-]+/g, ' ').trim();
  return s.charAt(0).toUpperCase() + s.slice(1);
}

const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v : null);

/** A page's title: the main JSON-LD node's name, then common title fields, then the slug. */
export function pageTitle(page: Pick<Page, 'slug' | 'fields'> & { name?: string; seo?: ResolvedSeo | null }): string {
  if (str(page.name)) return page.name!;
  const main = page.seo?.json_ld?.find((n) => typeof n['@id'] === 'string' && (n['@id'] as string).endsWith('#main'));
  const fromLd = str(main?.name) ?? str(main?.headline);
  if (fromLd) return fromLd;
  const f = page.fields as Record<string, unknown>;
  return str(f.title) ?? str(f.name) ?? str(f.headline) ?? (page.slug === 'home' ? 'Home' : humanize(page.slug));
}

const TITLE_KEYS = ['name', 'title', 'question', 'headline', 'person_name', 'client'];
const SUMMARY_KEYS = ['summary', 'tagline', 'subheadline', 'intro', 'description', 'bio', 'text', 'quote', 'answer', 'supplies'];
const IMAGE_KEYS = ['image', 'hero_image', 'cover_image', 'featured_image', 'portrait', 'screenshot', 'logo', 'quote_avatar', 'icon', 'map_image', 'route_map'];

/** Is this value a media URL (an image or other uploaded file)? */
export function isImageUrl(v: unknown): v is string {
  return typeof v === 'string' && /^(https?:)?\/\/[^\s]+\.(jpe?g|png|gif|webp|avif|svg)(\?.*)?$/i.test(v);
}

export function stripHtml(html: string): string {
  return html.replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
}

export function truncate(text: string, max = 180): string {
  if (text.length <= max) return text;
  const cut = text.slice(0, max);
  return `${cut.slice(0, cut.lastIndexOf(' ') > 0 ? cut.lastIndexOf(' ') : max)}…`;
}

/** The best title for an item or page fields object. */
export function fieldsTitle(fields: Record<string, unknown>, fallback = ''): string {
  for (const k of TITLE_KEYS) if (str(fields[k])) return fields[k] as string;
  return fallback;
}

/** A short plain-text summary for cards. */
export function fieldsSummary(fields: Record<string, unknown>, max = 180): string | null {
  for (const k of SUMMARY_KEYS) {
    const v = str(fields[k]);
    if (v) return truncate(stripHtml(v), max);
  }
  return null;
}

/** The main image of an item: a known image field, then any image-valued field. Alt from `<key>_alt`. */
export function fieldsImage(fields: Record<string, unknown>): { src: string; alt: string } | null {
  const alt = (k: string) => str(fields[`${k}_alt`]) ?? str(fields.image_alt) ?? '';
  for (const k of IMAGE_KEYS) if (isImageUrl(fields[k])) return { src: fields[k] as string, alt: alt(k) };
  for (const [k, v] of Object.entries(fields)) if (isImageUrl(v)) return { src: v, alt: alt(k) };
  for (const [k, v] of Object.entries(fields)) {
    if (Array.isArray(v) && isImageUrl(v[0])) return { src: v[0] as string, alt: alt(k) };
  }
  return null;
}

/** Collection item fields (items are flat: fields plus `meta`). */
export function itemFields(item: CollectionItem | Record<string, unknown>): Record<string, unknown> {
  const { meta: _meta, seo: _seo, seo_fields: _sf, ...fields } = item as Record<string, unknown>;
  return fields;
}

/** Local path of an item's page, or null when it has none (fragment URLs like "/faq#slug" don't count). */
export function itemPath(item: CollectionItem | Record<string, unknown>, baseUrl: string): string | null {
  const p = toLocalPath(itemSeo(item)?.url ?? null, baseUrl);
  return p && !p.includes('#') ? normalizePath(p) : null;
}

/** Common parent path of a list of paths ("/shop/a", "/shop/b" → "/shop"). */
export function commonParent(paths: string[]): string | null {
  if (!paths.length) return null;
  const parents = new Set(paths.map((p) => p.split('/').slice(0, -1).join('/') || '/'));
  if (parents.size !== 1) return null;
  const parent = [...parents][0]!;
  return parent === '/' ? null : parent;
}

/** Build the collection summaries used for routing and reference resolution. */
export function describeCollection(key: string, items: CollectionItem[], baseUrl: string): CollectionInfo {
  const paths = items.map((i) => itemPath(i, baseUrl)).filter((p): p is string => !!p);
  return { key, label: humanize(key), items, basePath: commonParent(paths), hasDetail: paths.length > 0 };
}

/** Turn a delivery page into an index entry. */
export function toPageEntry(page: Page & { seo?: ResolvedSeo }, baseUrl: string): PageEntry {
  const fields = page.fields as Record<string, unknown>;
  const local = toLocalPath(page.seo?.url ?? null, baseUrl);
  const image = fieldsImage(fields);
  return {
    type: page.page_type ?? '*',
    slug: page.slug,
    path: local && !local.includes('#') ? normalizePath(local) : null,
    title: pageTitle(page),
    summary: fieldsSummary(fields),
    image: image?.src ?? null,
    imageAlt: image?.alt ?? null,
    updated: page.updated,
    fields,
    seo: page.seo ?? null,
  };
}

/** Collection keys named by the sitemap index ("…/sitemaps/products.xml" → "products"). */
export function collectionKeysFromSitemap(xml: string): string[] {
  const keys: string[] = [];
  for (const m of xml.matchAll(/\/sitemaps\/([^/<>]+)\.xml/g)) {
    const key = decodeURIComponent(m[1]!);
    if (key !== 'pages' && key !== 'posts') keys.push(key);
  }
  return keys;
}

export interface LoadOptions {
  /** Extra page types (env LOOMWORK_PAGE_TYPES). */
  pageTypes?: string[];
  /** Extra collections (env LOOMWORK_COLLECTIONS). */
  collections?: string[];
  /** Fetches the media library's dimensions; see fetchMediaDims. */
  media?: () => Promise<MediaDims>;
  /** Does the CMS have a commerce catalog? See commerceEnabled in commerce.ts. */
  commerce?: () => Promise<boolean>;
  /**
   * Fetches the site settings past every cache. Used when the (cached) settings are older than their
   * `banners_next_change_at`, so a scheduled banner starts and ends on time (spec 061).
   */
  freshSite?: () => Promise<SiteSettings>;
}

async function allPages<T>(fetchPage: (page: number) => Promise<{ data: T[]; meta: { next_page: number | null } }>): Promise<T[]> {
  const out: T[] = [];
  let page: number | null = 1;
  for (let guard = 0; page && guard < 100; guard++) {
    const res = await fetchPage(page);
    out.push(...res.data);
    page = res.meta?.next_page ?? null;
  }
  return out;
}

/**
 * Page types in use. There is no read-key endpoint that lists page types, so we take the
 * core types plus the types of every published page. Page search matches its query
 * against the page's field JSON, and every field object contains a double quote.
 */
export async function discoverPageTypes(client: LoomworkClient, extra: string[] = []): Promise<string[]> {
  const types = new Set([...CORE_PAGE_TYPES, ...extra]);
  try {
    const found = await allPages((page) => client.pages.search('"', { page, pageSize: 100 }));
    for (const p of found) if (p.page_type) types.add(p.page_type);
  } catch {
    // search unavailable: fall back to the core and configured types
  }
  return [...types];
}

/** Every page of every type (default locale), with its seo block. */
export async function loadPages(client: LoomworkClient, types: string[]): Promise<Array<Page & { seo?: ResolvedSeo }>> {
  const lists = await Promise.all(
    types.map((type) =>
      allPages((page) => client.pages.list(type, { page, pageSize: 100, levels: 1 })).catch(() => [] as Page[])
    )
  );
  return lists.flat() as Array<Page & { seo?: ResolvedSeo }>;
}

export async function loadCollection(client: LoomworkClient, key: string, locale?: string): Promise<CollectionItem[] | null> {
  try {
    return await allPages((page) => client.collections.list(key, { page, pageSize: 100, ...(locale && { locale }) }));
  } catch {
    return null;
  }
}

/** Media dimensions by URL, from GET /v2/media/ (the client has no media method yet). */
export async function fetchMediaDims(baseUrl: string, token: string, doFetch: typeof fetch = fetch, init?: RequestInit): Promise<MediaDims> {
  const dims: MediaDims = {};
  const base = baseUrl.replace(/\/+$/, '');
  try {
    let page: number | null = 1;
    for (let guard = 0; page && guard < 50; guard++) {
      const url = `${base}/v2/media/?page_size=100&page=${page}`;
      const headers = { Authorization: `Bearer ${token}`, ...(init?.headers as Record<string, string> | undefined) };
      const res = await doFetch(url, { ...init, headers });
      if (!res.ok) break;
      const body = (await res.json()) as { data: Array<{ url: string; width?: number | null; height?: number | null }>; meta: { next_page: number | null } };
      for (const m of body.data) if (m.width && m.height) dims[m.url] = { width: m.width, height: m.height };
      page = body.meta?.next_page ?? null;
    }
  } catch {
    // dimensions are an optimisation; images fall back to CSS sizing
  }
  return dims;
}

/** Load the whole site index. */
export async function loadSiteIndex(client: LoomworkClient, opts: LoadOptions = {}): Promise<SiteIndex> {
  const [cachedSite, sitemap, authors, categories, tags, media, types, commerce] = await Promise.all([
    client.seo.site().catch(() => ({}) as SiteSettings),
    client.seo.sitemap().catch(() => ''),
    client.authors.list().catch(() => [] as Author[]),
    client.categories.list().catch(() => [] as Term[]),
    client.tags.list().catch(() => [] as Term[]),
    opts.media ? opts.media().catch(() => ({})) : Promise.resolve({}),
    discoverPageTypes(client, opts.pageTypes),
    opts.commerce ? opts.commerce().catch(() => false) : Promise.resolve(false),
  ]);
  const site = opts.freshSite && bannersOutdated(cachedSite) ? await opts.freshSite().catch(() => cachedSite) : cachedSite;
  const baseUrl = String(site.base_url ?? '').replace(/\/+$/, '');
  const defaultLocale = String(site.default_locale ?? 'en');
  const locales = Array.isArray(site.locales) && site.locales.length ? (site.locales as string[]) : [defaultLocale];
  const llmsTypes = ((site as { llms?: { include_types?: string[] } }).llms?.include_types ?? []).filter(
    (k) => k !== 'pages' && k !== 'posts'
  );
  const keys = [...new Set([...collectionKeysFromSitemap(sitemap), ...llmsTypes, FAQ_COLLECTION, ...(opts.collections ?? [])])];

  const [pages, collectionLists] = await Promise.all([
    loadPages(client, types),
    Promise.all(keys.map(async (key) => [key, await loadCollection(client, key)] as const)),
  ]);

  const collections = collectionLists
    .filter((entry): entry is readonly [string, CollectionItem[]] => Array.isArray(entry[1]))
    .map(([key, items]) => describeCollection(key, items, baseUrl));

  const localizedEntries = await Promise.all(
    locales
      .filter((l) => l !== defaultLocale)
      .map(async (locale) => [locale, await loadTranslatedPaths(client, locale, types, collections, baseUrl, locales, defaultLocale)] as const)
  );

  const org = (site.organization ?? {}) as { logo?: string; name?: string };
  return {
    site,
    name: String(site.name ?? org.name ?? 'Loomwork site'),
    logo: str(org.logo),
    baseUrl,
    locales,
    defaultLocale,
    postsBase: postsBasePath(site),
    pages: pages.map((p) => toPageEntry(p, baseUrl)),
    collections,
    media,
    authors,
    categories,
    tags,
    localized: Object.fromEntries(localizedEntries),
    ...(commerce && { commerce: true }),
  };
}

/** Paths of pages, posts and items that have a version in `locale` (not a fallback). */
export async function loadTranslatedPaths(
  client: LoomworkClient,
  locale: string,
  types: string[],
  collections: CollectionInfo[],
  baseUrl: string,
  locales: string[],
  defaultLocale: string
): Promise<string[]> {
  const paths = new Set<string>();
  const add = (url: string | null | undefined, actual: string | undefined) => {
    if (actual !== locale) return;
    const local = toLocalPath(url ?? null, baseUrl);
    if (local && !local.includes('#')) paths.add(splitLocale(local, locales, defaultLocale).path);
  };
  const [pageLists, posts, itemLists] = await Promise.all([
    Promise.all(types.map((type) => allPages((page) => client.pages.list(type, { page, pageSize: 100, locale, levels: 1 })).catch(() => [] as Page[]))),
    loadAllPosts(client, locale).catch(() => [] as Post[]),
    Promise.all(collections.filter((c) => c.hasDetail).map((c) => loadCollection(client, c.key, locale))),
  ]);
  for (const p of pageLists.flat() as Array<Page & { locale?: string; seo?: ResolvedSeo }>) add(p.seo?.url, p.locale);
  for (const p of posts as Array<Post & { seo?: ResolvedSeo }>) add(p.seo?.url, p.locale);
  for (const item of (itemLists.flat().filter(Boolean) as CollectionItem[])) {
    add(itemSeo(item)?.url, (item as { meta?: { locale?: string } }).meta?.locale);
  }
  return [...paths].sort();
}

/** All posts (summaries, no body) in a locale. */
export async function loadAllPosts(client: LoomworkClient, locale?: string): Promise<Post[]> {
  return allPages((page) => client.posts.list({ page, pageSize: 100, excludeBody: true, ...(locale && { locale }) }));
}

const byIdCache = new WeakMap<SiteIndex, Map<number, { collection: CollectionInfo; item: CollectionItem }>>();

/** Find a collection item by its numeric id (collection references are numeric ids). */
export function findItem(index: SiteIndex, id: number): { collection: CollectionInfo; item: CollectionItem } | null {
  let map = byIdCache.get(index);
  if (!map) {
    map = new Map();
    for (const collection of index.collections) {
      for (const item of collection.items) {
        const itemIdValue = itemId(item);
        if (itemIdValue !== null) map.set(itemIdValue, { collection, item });
      }
    }
    byIdCache.set(index, map);
  }
  return map.get(id) ?? null;
}

export function findPage(index: SiteIndex, type: string, slug: string): PageEntry | null {
  return index.pages.find((p) => p.type === type && p.slug === slug) ?? null;
}

export function findCollection(index: SiteIndex, key: string): CollectionInfo | null {
  return index.collections.find((c) => c.key === key) ?? null;
}
