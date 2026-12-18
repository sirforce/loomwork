/**
 * Navigation, redirects, webhooks and feeds. Framework-neutral.
 */
import { createHmac, timingSafeEqual } from 'node:crypto';
import type { Post, Redirect } from '@loomwork-cms/client';
import type { Link } from './content';
import { href } from './content';
import { localizePath, normalizePath, toLocalPath } from './paths';
import { FAQ_COLLECTION, findCollection, findPage, humanize, itemPath, type SiteIndex } from './site-index';
import type { ResolvedSeo } from './seo';
import { SHOP_PATH } from './commerce';

// --- navigation ---------------------------------------------------------------------

/** Main navigation built from content: landing pages, the blog, FAQ and contact. */
/** Menu links chosen by editors (site setting `navigation`): site paths are localized, https URLs kept, anything else dropped. */
function chosenLinks(index: SiteIndex, locale: string, list: Array<{ label?: string; path?: string }> | undefined): Link[] {
  const ctx = { index, locale };
  return (list ?? [])
    .filter((l) => typeof l?.label === 'string' && l.label.trim() && typeof l.path === 'string')
    .flatMap((l) => {
      const path = l.path!;
      if (/^https:\/\//i.test(path)) return [{ href: path, label: l.label!.trim() }];
      if (/^\/(?!\/)/.test(path)) return [{ href: href(ctx, path), label: l.label!.trim() }];
      return [];
    });
}

/** Footer links chosen by editors (`navigation.footer`); empty when unset. */
export function footerLinks(index: SiteIndex, locale: string): Link[] {
  return chosenLinks(index, locale, index.site?.navigation?.footer ?? undefined);
}

export function navigation(index: SiteIndex, locale: string): Link[] {
  const chosen = chosenLinks(index, locale, index.site?.navigation?.main ?? undefined);
  if (chosen.length) return chosen;
  const ctx = { index, locale };
  const contact = index.pages.find((p) => p.type === 'contact-page' && p.path);
  const faqPage = index.pages.find((p) => p.path === '/faq');
  const landing = index.pages
    .filter((p) => p.type === 'landing-page' && p.path && p.path !== '/faq' && p !== contact)
    .sort((a, b) => a.title.localeCompare(b.title, locale));
  const links: Link[] = landing.map((p) => ({ href: href(ctx, p.path!), label: p.title }));
  links.push({ href: href(ctx, index.postsBase), label: blogLabel(index) });
  if (faqPage || findCollection(index, FAQ_COLLECTION)?.items.length) links.push({ href: href(ctx, '/faq'), label: faqPage?.title ?? 'FAQ' });
  if (index.commerce && locale === index.defaultLocale && !links.some((l) => l.href === SHOP_PATH)) links.push({ href: SHOP_PATH, label: 'Shop' });
  if (contact) links.push({ href: href(ctx, contact.path!), label: contact.title });
  return links;
}

/** "Journal" for /journal, "Blog" for /blog. */
export function blogLabel(index: Pick<SiteIndex, 'postsBase'>): string {
  const last = index.postsBase.split('/').filter(Boolean).pop() ?? 'blog';
  return humanize(last);
}

/** The commerce catalog's collections (spec 057): with a shop, /shop lists them (and filters by category). */
const CATALOG_COLLECTIONS = new Set(['products', 'product-categories', 'product_categories']);

/** Footer links to the collections that have their own pages or lists. With a shop, not the catalog's: "Shop" links it. */
export function collectionLinks(index: SiteIndex, locale: string): Link[] {
  const ctx = { index, locale };
  const inShop = (c: SiteIndex['collections'][number]) =>
    !!index.commerce && (CATALOG_COLLECTIONS.has(c.key) || c.basePath === SHOP_PATH || !!c.basePath?.startsWith(`${SHOP_PATH}/`));
  return index.collections
    .filter((c) => c.key !== FAQ_COLLECTION && c.items.length && !inShop(c))
    .map((c) => ({ href: href(ctx, c.basePath ?? `/collections/${c.key}`), label: c.label }));
}

/** The home page's local path in a locale. */
export function homeHref(index: SiteIndex, locale: string): string {
  return localizePath('/', locale, index.defaultLocale);
}

/** Local path of a post. */
export function postHref(index: SiteIndex, post: Post & { seo?: ResolvedSeo }, locale: string): string {
  const local = toLocalPath(post.seo?.url ?? null, index.baseUrl);
  const path = local ? normalizePath(local) : `${index.postsBase}/${post.slug}`;
  return post.locale === locale || locale === index.defaultLocale ? path : href({ index, locale }, path);
}

// --- redirects ----------------------------------------------------------------------

/**
 * Match a path against the site's redirects (exact first, then `*` wildcards; the
 * wildcard's match is substituted into `to`). Returns null when nothing matches.
 */
export function matchRedirect(redirects: Redirect[], path: string): Redirect | null {
  const clean = normalizePath(path);
  const exact = redirects.find((r) => normalizePath(r.from) === clean);
  if (exact) return exact;
  for (const r of redirects) {
    if (!r.from.includes('*')) continue;
    const [prefix, suffix = ''] = r.from.split('*');
    if (clean.startsWith(prefix!) && clean.endsWith(suffix) && clean.length >= prefix!.length + suffix.length) {
      const match = clean.slice(prefix!.length, clean.length - suffix.length);
      return { ...r, to: r.to.replace('*', match) };
    }
  }
  return null;
}

// --- webhooks -----------------------------------------------------------------------

/**
 * Verify a Loomwork webhook: `X-CMS-Signature` is `sha256=` + the hex HMAC-SHA256 of
 * `{timestamp}.{raw body}`, compared in constant time; timestamps older than the
 * tolerance are rejected.
 */
export function verifyWebhook(
  body: string,
  headers: { get(name: string): string | null },
  secret: string,
  toleranceSeconds = 300,
  now = Date.now()
): boolean {
  if (!secret) return false;
  const timestamp = Number(headers.get('x-cms-timestamp'));
  const signature = headers.get('x-cms-signature') ?? '';
  if (!timestamp || Math.abs(now / 1000 - timestamp) > toleranceSeconds) return false;
  const expected = `sha256=${createHmac('sha256', secret).update(`${timestamp}.${body}`).digest('hex')}`;
  const a = Buffer.from(expected);
  const b = Buffer.from(signature);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** Sign a body like the API does (tests and local tools). */
export function signWebhook(body: string, secret: string, timestamp = Math.floor(Date.now() / 1000)) {
  return {
    'x-cms-timestamp': String(timestamp),
    'x-cms-signature': `sha256=${createHmac('sha256', secret).update(`${timestamp}.${body}`).digest('hex')}`,
  };
}

export interface WebhookPayload {
  event: string;
  data?: { slug?: string; page_type?: string; pageType?: string; collection?: string; collection_key?: string; key?: string; id?: number | string };
}

/** The local paths a content change affects (the item's page and the listings that show it). */
export function affectedPaths(index: SiteIndex, payload: WebhookPayload): string[] {
  const { event, data = {} } = payload;
  const paths = new Set<string>();
  const withLocales = (p: string) => index.locales.map((l) => localizePath(p, l, index.defaultLocale));
  if (event.startsWith('post.')) {
    paths.add(index.postsBase);
    if (data.slug) withLocales(`${index.postsBase}/${data.slug}`).forEach((p) => paths.add(p));
    paths.add('/');
  } else if (event.startsWith('page.')) {
    const type = data.page_type ?? data.pageType;
    const page = data.slug ? (type ? findPage(index, type, data.slug) : index.pages.find((p) => p.slug === data.slug)) : null;
    if (page?.path) withLocales(page.path).forEach((p) => paths.add(p));
  } else if (event.startsWith('collection_item.')) {
    const key = data.collection ?? data.collection_key ?? data.key;
    const collection = key ? findCollection(index, key) : null;
    if (collection?.basePath) paths.add(collection.basePath);
    const item = collection?.items.find((i) => String((i as { meta?: { id?: number } }).meta?.id) === String(data.id));
    const path = item ? itemPath(item, index.baseUrl) : null;
    if (path) withLocales(path).forEach((p) => paths.add(p));
  }
  return [...paths];
}

// --- feeds --------------------------------------------------------------------------

const xml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');

/**
 * RSS 2.0 for the latest posts, with absolute links on the site's base URL (or the
 * given origin) and the posts' own URL pattern.
 */
export function buildRss(index: SiteIndex, posts: Array<Post & { seo?: ResolvedSeo }>, origin?: string): string {
  const base = (index.baseUrl || origin || '').replace(/\/+$/, '');
  const abs = (path: string) => `${base}${path}`;
  const summary = (index.site as { llms?: { summary?: string } }).llms?.summary ?? `Latest posts from ${index.name}`;
  const items = posts
    .map((p) => {
      const link = abs(postHref(index, p, index.defaultLocale));
      const author = [p.author?.first_name, p.author?.last_name].filter(Boolean).join(' ');
      return [
        '    <item>',
        `      <title>${xml(p.title)}</title>`,
        `      <link>${xml(link)}</link>`,
        `      <guid isPermaLink="true">${xml(link)}</guid>`,
        p.published ? `      <pubDate>${new Date(p.published).toUTCString()}</pubDate>` : '',
        p.summary ? `      <description>${xml(p.summary)}</description>` : '',
        author ? `      <dc:creator>${xml(author)}</dc:creator>` : '',
        ...p.categories.map((c) => `      <category>${xml(c.name)}</category>`),
        '    </item>',
      ]
        .filter(Boolean)
        .join('\n');
    })
    .join('\n');
  const latest = posts.find((p) => p.published)?.published;
  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom" xmlns:dc="http://purl.org/dc/elements/1.1/">
  <channel>
    <title>${xml(index.name)}</title>
    <link>${xml(abs(index.postsBase))}</link>
    <description>${xml(summary)}</description>
    <language>${xml(index.defaultLocale)}</language>
    <atom:link href="${xml(abs('/rss.xml'))}" rel="self" type="application/rss+xml"/>
${latest ? `    <lastBuildDate>${new Date(latest).toUTCString()}</lastBuildDate>\n` : ''}${items}
  </channel>
</rss>
`;
}
