/**
 * Test fixtures from the repository's sample content (samples/dist/*.loomwork.json,
 * built by `pnpm samples:build`), and a fake delivery API that serves a sample
 * package the way the real API shapes its responses. Framework-neutral.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { fillPattern } from '../../src/lib/loomwork/routing';

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
export const SETS = ['ember-and-oak', 'halcyon-hart', 'harbor-table', 'northlight-studio', 'relay', 'wayfarer-journal'] as const;

export function loadPack(set: string): any {
  const file = join(repo, 'samples/dist', `${set}.loomwork.json`);
  if (!existsSync(file)) execFileSync('node', [join(repo, 'samples/tools/build-packs.mjs'), '--no-media'], { cwd: repo, stdio: 'ignore' });
  return JSON.parse(readFileSync(file, 'utf8'));
}

const version = (versions: any[], locale: string) => versions.find((v) => v.locale === locale) ?? versions.find((v) => v.locale === 'en') ?? versions[0];

export const API = 'http://api.test';
export const TOKEN = 'cms_read_test';
export const WRITE = 'cms_write_test';

/** A fetch that answers like the Loomwork delivery API, from one sample package. */
export function fakeApi(pack: any) {
  const site = { ...pack.site, locales: pack.site.locales ?? [pack.site.default_locale ?? 'en'] };
  const base = site.base_url as string;
  const defaultLocale = site.default_locale ?? 'en';
  const seoFor = (title: string, path: string, type: string, locale: string) => {
    const url = `${base}${locale === defaultLocale ? '' : `/${locale}`}${path === '/' && locale !== defaultLocale ? '' : path}`;
    return {
      title: `${title}${site.title_separator ?? ' | '}${site.name}`,
      description: `${title}: a sample description long enough for a meta description tag.`,
      canonical: url,
      robots: 'index, follow, max-image-preview:large',
      open_graph: { title, url, type: 'website', image: site.default_og_image, site_name: site.name, locale },
      twitter: { card: 'summary_large_image', title },
      alternates: [{ hreflang: defaultLocale, href: `${base}${path}` }, { hreflang: 'x-default', href: `${base}${path}` }],
      json_ld: [
        { '@context': 'https://schema.org', '@type': 'WebSite', '@id': `${base}/#website`, name: site.name },
        { '@context': 'https://schema.org', '@type': type, '@id': `${url}#main`, name: title },
      ],
    };
  };
  const pageTypes = pack.page_types;
  const page = (p: any, locale: string) => {
    const v = version(p.versions, locale);
    const pattern = pageTypes.find((t: any) => t.slug === p.page_type)?.schema.seo?.url_pattern ?? '/{slug}';
    const path = fillPattern(pattern, { slug: p.slug, fields: v.fields }) ?? `/${p.slug}`;
    return {
      slug: p.slug, page_type: p.page_type, status: p.status ?? 'published', published: p.published_at ?? null, updated: p.published_at ?? null,
      locale: v.locale, fields: v.fields, seo: seoFor(v.title, path, 'WebPage', locale),
    };
  };
  const item = (i: any, locale: string) => {
    const v = version(i.versions, locale);
    return { ...v.fields, meta: { id: i.ref, locale: v.locale, seo: seoFor(v.fields.name ?? v.fields.title ?? v.fields.question ?? 'Item', '/', 'Thing', locale) } };
  };
  const author = (slug: string) => {
    const a = pack.authors.find((x: any) => x.slug === slug) ?? { slug, first_name: slug, last_name: '' };
    return { slug: a.slug, first_name: a.first_name, last_name: a.last_name, profile_image: a.profile_image ?? null, bio: a.bio ?? null, title: a.title ?? null };
  };
  const term = (list: any[], slug: string) => ({ slug, name: list.find((x) => x.slug === slug)?.name ?? slug });
  const postsPattern = site.posts?.url_pattern ?? '/blog/{slug}';
  const post = (p: any, locale: string, body = true) => {
    const v = version(p.versions, locale);
    return {
      slug: p.slug, title: v.title, status: 'published', created: p.published_at, published: p.published_at, updated: p.published_at,
      summary: v.summary ?? null, ...(body && { body: v.body }), featured_image: v.featured_image ?? null, featured_image_alt: v.featured_image_alt ?? null,
      seo_title: null, meta_description: null, locale: v.locale, author: author(p.author),
      categories: (p.categories ?? []).map((c: string) => term(pack.categories, c)), tags: (p.tags ?? []).map((t: string) => term(pack.tags, t)),
      seo: { ...seoFor(v.title, fillPattern(postsPattern, { slug: p.slug })!, 'BlogPosting', locale) },
    };
  };
  const paginate = (all: any[], q: URLSearchParams) => {
    const size = Number(q.get('page_size') ?? 10);
    const n = Number(q.get('page') ?? 1);
    const data = all.slice((n - 1) * size, n * size);
    return { meta: { count: all.length, previous_page: n > 1 ? n - 1 : null, next_page: n * size < all.length ? n + 1 : null }, data };
  };
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
  const requests: string[] = [];

  const fetchImpl = async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
    requests.push(url.pathname + url.search);
    const auth = url.searchParams.get('auth_token') ?? new Headers(init?.headers).get('authorization')?.replace('Bearer ', '');
    if (auth !== TOKEN && auth !== WRITE) return json({ message: 'Unauthorized' }, 401);
    if (url.searchParams.get('preview') === '1' && auth !== WRITE) return json({ message: 'Forbidden' }, 403);
    const q = url.searchParams;
    const locale = q.get('locale') ?? defaultLocale;
    const p = url.pathname.replace(/^\/v2/, '');
    let m: RegExpExecArray | null;
    if (p === '/seo/site/') return json({ data: site });
    if (p === '/seo/redirects/') return json({ data: pack.redirects ?? [] });
    if (p === '/seo/robots.txt') return new Response(`User-agent: *\nAllow: /\nSitemap: ${base}/sitemap.xml\n`);
    if (p === '/admin/page-types/') return json({ data: pageTypes });
    if (p === '/admin/collections/') return json({ data: pack.collections });
    if (p === '/media/') return json(paginate(pack.media.map((x: any) => ({ url: x.url, width: x.width, height: x.height })), q));
    if (p === '/authors/') return json({ data: pack.authors.map((a: any) => author(a.slug)) });
    if (p === '/categories/') return json({ data: pack.categories });
    if (p === '/tags/') return json({ data: pack.tags });
    if (p === '/posts/') {
      const all = pack.posts
        .filter((x: any) => (x.status ?? 'published') === 'published')
        .filter((x: any) => !q.get('author_slug') || x.author === q.get('author_slug'))
        .filter((x: any) => !q.get('category_slug') || x.categories?.includes(q.get('category_slug')))
        .filter((x: any) => !q.get('tag_slug') || x.tags?.includes(q.get('tag_slug')))
        .sort((a: any, b: any) => String(b.published_at).localeCompare(String(a.published_at)))
        .map((x: any) => post(x, locale, q.get('exclude_body') !== 'true'));
      return json(paginate(all, q));
    }
    if ((m = /^\/posts\/([^/]+)\/$/.exec(p))) {
      const x = pack.posts.find((y: any) => y.slug === decodeURIComponent(m![1]));
      return x ? json({ data: post(x, locale) }) : json({ message: 'Not found' }, 404);
    }
    if ((m = /^\/pages\/([^/]+)\/$/.exec(p))) {
      const all = pack.pages.filter((x: any) => x.page_type === decodeURIComponent(m![1]) && (x.status ?? 'published') !== 'draft').map((x: any) => page(x, locale));
      return json(paginate(all, q));
    }
    if ((m = /^\/pages\/([^/]+)\/([^/]+)\/$/.exec(p))) {
      const x = pack.pages.find((y: any) => y.page_type === decodeURIComponent(m![1]) && y.slug === decodeURIComponent(m![2]));
      return x ? json({ data: page(x, locale) }) : json({ message: 'Not found' }, 404);
    }
    if ((m = /^\/content\/([^/]+)\/$/.exec(p))) {
      const key = decodeURIComponent(m[1]);
      const all = pack.collection_items.filter((x: any) => x.collection === key).map((x: any) => item(x, locale));
      const { meta, data } = paginate(all, q);
      return json({ meta, data: { [key]: data } });
    }
    return json({ message: `No fake route for ${p}` }, 404);
  };
  return { fetch: fetchImpl, requests, site };
}

/** The public path of every page in a package, from its page type's url pattern. */
export function pagePaths(pack: any): Array<{ path: string; page: any }> {
  return pack.pages
    .filter((p: any) => (p.status ?? 'published') !== 'draft')
    .map((p: any) => {
      const pattern = pack.page_types.find((t: any) => t.slug === p.page_type)?.schema.seo?.url_pattern ?? '/{slug}';
      const v = version(p.versions, 'en');
      return { path: (fillPattern(pattern, { slug: p.slug, fields: v.fields }) ?? '').split('#')[0] || '/', page: { ...p, en: v } };
    });
}
