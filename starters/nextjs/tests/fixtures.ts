/**
 * Test fixtures from the Loomwork sample sets (samples/): each built package is turned
 * into the shapes the delivery API returns (pages, posts and collection items with a
 * resolved seo.url), a SiteIndex and an in-memory DataSource. No API needed.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import type { CollectionItem, Page, Post } from '@loomwork-cms/client';
import type { DataSource } from '@/lib/loomwork/page-model';
import { describeCollection, toPageEntry, type SiteIndex } from '@/lib/loomwork/site-index';
import { postsBasePath } from '@/lib/loomwork/paths';
import type { ResolvedSeo } from '@/lib/loomwork/seo';

export const SAMPLE_SETS = ['ember-and-oak', 'harbor-table', 'northlight-studio', 'relay', 'volta', 'wayfarer-journal'] as const;

const repoRoot = resolve(__dirname, '..', '..', '..');
const distDir = join(repoRoot, 'samples', 'dist');

type Pack = {
  site: Record<string, unknown> & { base_url: string; default_locale?: string; locales?: string[] };
  page_types: Array<{ slug: string; schema: { seo?: { url_pattern?: string }; components?: Record<string, unknown> } }>;
  collections: Array<{ key: string; schema: { seo?: { url_pattern?: string } } }>;
  pages: Array<{ slug: string; page_type: string; status?: string; published_at?: string; versions: Array<{ locale: string; title: string; fields: Record<string, unknown>; seo?: Record<string, unknown> }> }>;
  posts: Array<{ slug: string; status?: string; published_at: string; author: string; categories: string[]; tags: string[]; versions: Array<{ locale: string; title: string; body: string; summary?: string; featured_image?: string; featured_image_alt?: string; seo?: Record<string, unknown> }> }>;
  collection_items: Array<{ collection: string; ref: number; status?: string; versions: Array<{ locale: string; fields: Record<string, unknown>; seo?: Record<string, unknown> }> }>;
  authors: Array<{ slug: string; first_name: string; last_name: string; bio?: string; title?: string; profile_image?: string }>;
  categories: Array<{ slug: string; name: string }>;
  tags: Array<{ slug: string; name: string }>;
  media: Array<{ url: string; width?: number; height?: number }>;
  redirects: Array<{ from: string; to: string; status: number }>;
};

export function loadPack(slug: string): Pack {
  const file = join(distDir, `${slug}.loomwork.json`);
  if (!existsSync(file)) {
    execFileSync(process.execPath, [join(repoRoot, 'samples', 'tools', 'build-packs.mjs'), '--no-media'], { cwd: repoRoot, stdio: 'ignore' });
  }
  return JSON.parse(readFileSync(file, 'utf8')) as Pack;
}

/** Fill a url_pattern like the API does: {slug}, {fields.x}; non-default locales get a prefix. */
function fillPattern(pattern: string, slug: string, fields: Record<string, unknown>, locale: string, def: string): string {
  const path = pattern.replace('{slug}', slug).replace(/\{fields\.([a-z0-9_]+)\}/gi, (_, k: string) => String(fields[k] ?? ''));
  return locale === def ? path : `/${locale}${path === '/' ? '' : path}`;
}

function seoFor(base: string, path: string | null, title: string, extra: Record<string, unknown> = {}): ResolvedSeo {
  const url = path ? `${base}${path}` : null;
  return {
    title,
    description: (extra.description as string) ?? null,
    url,
    canonical: url,
    robots: 'index, follow, max-image-preview:large',
    open_graph: { title, url, type: 'website', image: (extra.og_image as string) ?? null, image_alt: (extra.og_image_alt as string) ?? null },
    twitter: { card: 'summary_large_image', title },
    alternates: [],
    json_ld: [{ '@context': 'https://schema.org', '@type': 'WebPage', '@id': `${url}#main`, name: title }],
  };
}

export interface Fixture {
  slug: string;
  pack: Pack;
  index: SiteIndex;
  ds: DataSource;
  posts: Array<Post & { seo?: ResolvedSeo }>;
  pages: Array<Page & { seo?: ResolvedSeo }>;
}

const cache = new Map<string, Fixture>();

export function fixture(slug: string): Fixture {
  const hit = cache.get(slug);
  if (hit) return hit;
  const pack = loadPack(slug);
  const site = pack.site;
  const base = site.base_url.replace(/\/+$/, '');
  const def = site.default_locale ?? 'en';
  const locales = site.locales?.length ? site.locales : [def];
  const patterns = Object.fromEntries(pack.page_types.map((t) => [t.slug, t.schema.seo?.url_pattern ?? null]));
  const postsBase = postsBasePath(site);

  const pageIn = (p: Pack['pages'][number], locale: string): (Page & { seo: ResolvedSeo; locale: string }) | null => {
    const v = p.versions.find((x) => x.locale === locale) ?? p.versions.find((x) => x.locale === def);
    if (!v) return null;
    const pattern = patterns[p.page_type];
    const path = pattern ? fillPattern(pattern, p.slug, v.fields, v.locale, def) : null;
    return {
      slug: p.slug,
      page_type: p.page_type,
      status: 'published',
      published: p.published_at ?? null,
      updated: p.published_at ?? '2026-01-01T00:00:00.000Z',
      fields: v.fields,
      locale: v.locale,
      seo: seoFor(base, path, v.title, v.seo),
    };
  };
  const authorSummary = (slugValue: string) => {
    const a = pack.authors.find((x) => x.slug === slugValue);
    return { slug: slugValue, first_name: a?.first_name ?? '', last_name: a?.last_name ?? '', profile_image: a?.profile_image ?? null };
  };
  const postIn = (p: Pack['posts'][number], locale: string): Post & { seo: ResolvedSeo } => {
    const v = p.versions.find((x) => x.locale === locale) ?? p.versions.find((x) => x.locale === def)!;
    const path = `${v.locale === def ? '' : `/${v.locale}`}${postsBase}/${p.slug}`;
    return {
      slug: p.slug,
      title: v.title,
      status: 'published',
      created: p.published_at,
      published: p.published_at,
      updated: p.published_at,
      summary: v.summary ?? null,
      body: v.body,
      featured_image: v.featured_image ?? null,
      featured_image_alt: v.featured_image_alt ?? null,
      seo_title: null,
      meta_description: null,
      locale: v.locale,
      author: authorSummary(p.author),
      categories: p.categories.map((c) => ({ slug: c, name: pack.categories.find((x) => x.slug === c)?.name ?? c })),
      tags: p.tags.map((t) => ({ slug: t, name: pack.tags.find((x) => x.slug === t)?.name ?? t })),
      seo: seoFor(base, path, v.title, v.seo),
    };
  };
  const itemPatterns = Object.fromEntries(pack.collections.map((c) => [c.key, c.schema.seo?.url_pattern ?? null]));
  const itemIn = (i: Pack['collection_items'][number], locale: string): CollectionItem => {
    const v = i.versions.find((x) => x.locale === locale) ?? i.versions.find((x) => x.locale === def)!;
    const pattern = itemPatterns[i.collection];
    const path = pattern ? fillPattern(pattern, '', v.fields, v.locale, def) : null;
    const title = String(v.fields.name ?? v.fields.title ?? v.fields.question ?? '');
    return { ...v.fields, meta: { id: i.ref, locale: v.locale, seo: seoFor(base, path, title, v.seo) } } as unknown as CollectionItem;
  };
  const published = <T extends { status?: string }>(x: T) => !x.status || x.status === 'published';

  const pages = pack.pages.filter(published).map((p) => pageIn(p, def)!).filter(Boolean);
  const posts = pack.posts
    .filter(published)
    .map((p) => postIn(p, def))
    .sort((a, b) => (b.published ?? '').localeCompare(a.published ?? ''));
  const itemsFor = (key: string, locale: string) => pack.collection_items.filter((i) => i.collection === key && published(i)).map((i) => itemIn(i, locale));

  const localized: Record<string, string[]> = {};
  for (const locale of locales.filter((l) => l !== def)) {
    const paths = new Set<string>();
    for (const p of pack.pages) if (p.versions.some((v) => v.locale === locale)) { const e = pageIn(p, def); if (e?.seo.url) paths.add(e.seo.url.slice(base.length) || '/'); }
    for (const p of pack.posts) if (p.versions.some((v) => v.locale === locale)) paths.add(`${postsBase}/${p.slug}`);
    localized[locale] = [...paths].sort();
  }

  const index: SiteIndex = {
    site: site as SiteIndex['site'],
    name: String(site.name),
    logo: ((site.organization as { logo?: string } | undefined)?.logo) ?? null,
    baseUrl: base,
    locales,
    defaultLocale: def,
    postsBase,
    pages: pages.map((p) => toPageEntry(p, base)),
    collections: pack.collections.map((c) => describeCollection(c.key, itemsFor(c.key, def), base)),
    media: Object.fromEntries(pack.media.filter((m) => m.width && m.height).map((m) => [m.url, { width: m.width!, height: m.height! }])),
    authors: pack.authors.map((a) => ({ ...a, profile_image: a.profile_image ?? null })) as SiteIndex['authors'],
    categories: pack.categories,
    tags: pack.tags,
    localized,
  };

  const paginate = <T,>(all: T[], page = 1, pageSize = 10) => {
    const data = all.slice((page - 1) * pageSize, page * pageSize);
    return { meta: { count: all.length, previous_page: page > 1 ? page - 1 : null, next_page: page * pageSize < all.length ? page + 1 : null }, data };
  };
  const ds: DataSource = {
    page: async (type, s, locale) => {
      const p = pack.pages.find((x) => x.page_type === type && x.slug === s);
      return p ? pageIn(p, locale) : null;
    },
    post: async (s, locale) => {
      const p = pack.posts.find((x) => x.slug === s);
      return p ? postIn(p, locale) : null;
    },
    posts: async (o) => {
      const all = pack.posts
        .filter(published)
        .filter((p) => !o.category || p.categories.includes(o.category))
        .filter((p) => !o.tag || p.tags.includes(o.tag))
        .filter((p) => !o.author || p.author === o.author)
        .map((p) => postIn(p, o.locale ?? def))
        .sort((a, b) => (b.published ?? '').localeCompare(a.published ?? ''));
      return paginate(all, o.page, o.pageSize);
    },
    collection: async (key, locale) => itemsFor(key, locale),
  };

  const f: Fixture = { slug, pack, index, ds, posts, pages };
  cache.set(slug, f);
  return f;
}
