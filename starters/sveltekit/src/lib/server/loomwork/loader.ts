/**
 * Server-side data loading: turns a request path into a view model.
 *
 * SERVER ONLY. It holds the read key and (for preview) the write key; import it
 * from server code only, never from components.
 *
 * Everything routable is discovered from content: page types and collections
 * (with their `schema.seo.url_pattern`), the pages and items themselves, and the
 * site's posts pattern. Results are cached in memory (stale-while-revalidate)
 * and purged by the revalidation webhook. Preview requests skip the cache.
 */
import { createClient, type LoomworkClient, type Page, type Post } from '@loomwork-cms/client';
import { findNeighbours, NEIGHBOUR_PAGE_SIZE, type PostNavLink } from '../../loomwork/post-nav';
import { activeBanners, bannerCacheTtl } from '../../loomwork/banners';
import { SwrCache, type MaxAge } from '../../loomwork/cache';
import { resolveSharing, shareEnabled, shareUrl, socialLinks, type ShareKind } from '../../loomwork/social';
import {
  CART_PATH,
  RESERVED_SHOP_SLUGS,
  SHOP_PAGE_SIZE,
  SHOP_PATH,
  THANKS_PATH,
  commerceApi,
  commerceEnabled,
  productPath,
  type CommerceApi,
  type ProductCategory,
} from '../../loomwork/commerce';
import { cartShellHtml, categoriesFrom, productPageHtml, shopListHtml, thanksShellHtml } from '../../loomwork/commerce-html';
import {
  firstImage,
  CORE_SECTIONS,
  anchorFor,
  cardFor,
  describeFields,
  pageTitle,
  resolveFields,
  stripHtml,
  toImg,
  truncate,
  type Lookup,
} from '../../loomwork/content';
import { LOCALE_NAMES, ui } from '../../loomwork/i18n';
import {
  blogFilterHref,
  buildRouteTable,
  fillPattern,
  localizeHref,
  localizePath,
  matchBlogFilter,
  matchPostPath,
  matchRedirect,
  normalizePath,
  postHref,
  splitLocale,
  toLocalHref,
  type RedirectRule,
  type RouteTable,
} from '../../loomwork/routing';
import { embedProvidersFor, eventIcs, eventJsonLd, icsDataUrl, toCalendarEvent } from '../../loomwork/showcase';
import { sanitizeCmsHtml } from '../../loomwork/sanitize';
import { listingSeo, rewriteOrigin, rewriteText } from '../../loomwork/seo';
import { safeUrl } from '../../loomwork/url';
import type {
  Card,
  Chrome,
  CollectionDef,
  ContactView,
  FieldView,
  Hero,
  Listing,
  NavLink,
  PageTypeDef,
  PostList,
  SectionView,
  SeoBlock,
  ShareBar,
  Site,
  View,
} from '../../loomwork/types';

export interface LoomworkConfig {
  apiUrl: string;
  readToken: string;
  /** A write key, used server-side only for draft preview. */
  previewToken?: string;
  /** The URL this site is served from; replaces the CMS base_url in canonicals and text outputs. */
  siteUrl?: string;
  /** Posts per blog page. */
  pageSize?: number;
  /** Cache freshness in ms (default 60 s). */
  ttlMs?: number;
}

interface Context {
  site: Site;
  pageTypes: PageTypeDef[];
  collections: CollectionDef[];
  pages: Record<string, any[]>;
  items: Record<string, any[]>;
  media: Map<string, { width?: number; height?: number }>;
  table: RouteTable;
  locales: string[];
  defaultLocale: string;
  /** The CMS has a commerce catalog (spec 057). */
  commerce: boolean;
}

export type TextOutput = 'robots' | 'sitemap' | 'llms' | 'llms-full' | 'rss' | 'atom' | { sitemap: string };

export function createLoader(config: LoomworkConfig) {
  if (!config.apiUrl || !config.readToken) {
    throw new Error('LOOMWORK_API_URL and LOOMWORK_READ_TOKEN must be set (see .env.example)');
  }
  const cache = new SwrCache(config.ttlMs ?? 60_000);
  const apiBase = config.apiUrl.replace(/\/+$/, '');
  const pageSize = config.pageSize ?? 9;
  /** How long a single API call may take before the page fails gracefully (ms). */
  const FETCH_TIMEOUT_MS = 12_000;
  const fetchWithTimeout: typeof fetch = (input, init) => {
    const timeout = AbortSignal.timeout(FETCH_TIMEOUT_MS);
    const signals = [timeout, init?.signal].filter((s): s is AbortSignal => !!s);
    const signal = signals.length === 1 ? signals[0]! : AbortSignal.any(signals);
    return fetch(input, { ...init, signal });
  };

  const readClient = createClient({ baseUrl: apiBase, token: config.readToken, fetch: fetchWithTimeout });
  const previewClient = config.previewToken
    ? createClient({ baseUrl: apiBase, token: config.previewToken, preview: true, fetch: fetchWithTimeout })
    : null;
  const client = (preview: boolean): LoomworkClient => (preview && previewClient ? previewClient : readClient);
  const cached = <T>(preview: boolean, key: string, load: () => Promise<T>, maxAge?: MaxAge<T>) =>
    preview ? load() : cache.get(key, load, undefined, maxAge);

  /**
   * The commerce API (spec 057) with the read key. `forward` carries the visitor's address and user agent for the
   * API's rate limits (see commerceForwardHeaders). Server only.
   */
  const commerce = (forward: Record<string, string> = {}): CommerceApi => commerceApi({ apiUrl: apiBase, token: config.readToken, headers: forward });

  /** GET a JSON route the client doesn't wrap (schemas, media). The key goes in a header. */
  async function getJson<T>(path: string, preview: boolean): Promise<T> {
    const token = preview && config.previewToken ? config.previewToken : config.readToken;
    const res = await fetchWithTimeout(`${apiBase}/v2${path}`, { headers: { Authorization: `Bearer ${token}` } });
    if (!res.ok) throw new Error(`GET ${path} failed: ${res.status}`);
    return (await res.json()) as T;
  }

  async function getText(path: string): Promise<{ status: number; body: string; type: string }> {
    const res = await fetchWithTimeout(`${apiBase}/v2${path}`, { headers: { Authorization: `Bearer ${config.readToken}` } });
    return { status: res.status, body: await res.text(), type: res.headers.get('content-type') ?? 'text/plain' };
  }

  async function allPages<T>(load: (page: number) => Promise<{ meta: { next_page: number | null }; data: T[] }>): Promise<T[]> {
    const out: T[] = [];
    for (let page = 1, guard = 0; page && guard < 50; guard++) {
      const res = await load(page);
      out.push(...res.data);
      page = res.meta.next_page ?? 0;
    }
    return out;
  }

  /**
   * The site settings (name, organization, theme, banners …), cached like the rest; drafts with `preview`. A copy
   * lives no longer than its `banners_next_change_at`, so a scheduled banner starts and ends on time (spec 061).
   */
  const siteMaxAge: MaxAge<Site> = (site, now) => bannerCacheTtl(site, Infinity, now);
  const siteSettings = (preview = false): Promise<Site> => cached(preview, 'site', () => client(preview).seo.site() as Promise<Site>, siteMaxAge);

  async function loadContext(preview: boolean, locale: string | undefined): Promise<Context> {
    const site = await siteSettings(preview);
    const cms = client(preview);
    const defaultLocale = site.default_locale ?? 'en';
    const loc = locale ?? defaultLocale;
    const [pageTypes, collections, media, hasCatalog] = await Promise.all([
      cached(preview, 'page-types', async () => (await getJson<{ data: PageTypeDef[] }>('/admin/page-types/', preview)).data),
      cached(preview, 'collections', async () => (await getJson<{ data: CollectionDef[] }>('/admin/collections/', preview)).data),
      cached(preview, 'media', async () => {
        const list = await allPages((page) =>
          getJson<{ meta: { next_page: number | null }; data: Array<{ url: string; width?: number; height?: number }> }>(
            `/media/?page=${page}&page_size=100`,
            preview
          )
        );
        return new Map(list.map((m) => [m.url, { width: m.width ?? undefined, height: m.height ?? undefined }]));
      }),
      // Is there a commerce catalog? Probed with the read key (published products), cached like the rest.
      cache.get('commerce', () => commerceEnabled(commerce())),
    ]);
    const [pagesList, itemsList] = await Promise.all([
      Promise.all(
        pageTypes.map((pt) =>
          cached(preview, `pages:${pt.slug}:${loc}`, () =>
            allPages((page) => cms.pages.list(pt.slug, { page, pageSize: 100, locale: loc, levels: 2 }))
          )
        )
      ),
      Promise.all(
        collections.map((c) =>
          cached(preview, `items:${c.key}:${loc}`, () =>
            allPages((page) => cms.collections.list(c.key, { page, pageSize: 100, locale: loc, levels: 1 }))
          )
        )
      ),
    ]);
    const pages: Record<string, any[]> = Object.fromEntries(pageTypes.map((pt, i) => [pt.slug, pagesList[i] ?? []]));
    const items: Record<string, any[]> = Object.fromEntries(collections.map((c, i) => [c.key, itemsList[i] ?? []]));
    const table = buildRouteTable({ pageTypes, collections, pages, items, postsPattern: site.posts?.url_pattern });
    const locales = Array.isArray(site.locales) && site.locales.length ? site.locales : [defaultLocale];
    return { site, pageTypes, collections, pages, items, media, table, locales, defaultLocale, commerce: hasCatalog };
  }

  function lookupFor(ctx: Context, locale: string): Lookup {
    return {
      items: (key) => ctx.items[key],
      pages: (pt) => ctx.pages[pt],
      media: (url) => ctx.media.get(url),
      collection: (key) => ctx.collections.find((c) => c.key === key)?.schema,
      pageType: (slug) => ctx.pageTypes.find((p) => p.slug === slug)?.schema,
      locale,
      defaultLocale: ctx.defaultLocale,
      locales: ctx.locales,
    };
  }

  const fixSeo = <T>(ctx: Context, value: T): T => rewriteOrigin(value, ctx.site.base_url, config.siteUrl);
  const L = (ctx: Context, locale: string, path: string) => localizePath(path, locale, ctx.defaultLocale);

  function blogLabel(ctx: Context, locale: string) {
    const seg = ctx.table.postsBase.split('/').filter(Boolean).pop();
    return seg ? seg.charAt(0).toUpperCase() + seg.slice(1).replace(/-/g, ' ') : ui(locale).blog;
  }

  /** The page whose path is the parent of the FAQ collection's anchors ("/faq#…"), if any. */
  function faqPath(ctx: Context): string | null {
    for (const [parent, list] of ctx.table.children) {
      if (list.some((c) => c.kind === 'collection' && /faq/i.test(c.key) && c.anchor) && ctx.table.paths.has(parent)) return parent;
    }
    for (const [path, t] of ctx.table.paths) if (t.kind === 'page' && /^faqs?$/.test(t.slug)) return path;
    return null;
  }

  function chrome(ctx: Context, locale: string, path: string, alternates: Array<{ hreflang: string; href: string }> | null | undefined, preview: boolean): Chrome {
    const t = ui(locale);
    const pathFor = (pageType: string, slug: string) => {
      for (const [p, target] of ctx.table.paths) if (target.kind === 'page' && target.pageType === pageType && target.slug === slug) return p;
      return null;
    };
    const faq = faqPath(ctx);
    const contact = (ctx.pages['contact-page'] ?? [])[0];
    const contactPath = contact ? pathFor('contact-page', contact.slug) : null;
    const landing = (ctx.pages['landing-page'] ?? [])
      .map((p) => ({ path: pathFor('landing-page', p.slug), label: pageTitle(p) }))
      .filter((p): p is { path: string; label: string } => !!p.path && p.path !== faq && p.path !== ctx.table.postsBase);
    // Pages that index other content (shop, guides, cafés) come first in the header.
    const hubs = landing.filter((p) => ctx.table.children.has(p.path));
    const header = [...hubs, ...landing.filter((p) => !hubs.includes(p))].slice(0, 4);
    const blog = { href: L(ctx, locale, ctx.table.postsBase), label: blogLabel(ctx, locale) };
    // With a commerce catalog, "Shop" (default locale; unless the header already links a landing page at /shop).
    const shop = ctx.commerce && locale === ctx.defaultLocale && !header.some((p) => p.path === SHOP_PATH);
    const tail: NavLink[] = [
      blog,
      ...(faq ? [{ href: L(ctx, locale, faq), label: t.faq }] : []),
      ...(shop ? [{ href: SHOP_PATH, label: 'Shop' }] : []),
      ...(contactPath ? [{ href: L(ctx, locale, contactPath), label: t.contact }] : []),
    ];
    const nav: NavLink[] = [{ href: L(ctx, locale, '/'), label: t.home }, ...header.map((p) => ({ href: L(ctx, locale, p.path), label: p.label })), ...tail];
    const footer: NavLink[] = [...landing.map((p) => ({ href: L(ctx, locale, p.path), label: p.label })), ...tail].filter(
      (l, i, all) => all.findIndex((x) => x.href === l.href) === i
    );

    // Language switcher: the item's hreflang alternates, plus the site's other locales for this path.
    const siteBase = config.siteUrl ?? ctx.site.base_url;
    const byLocale = new Map<string, string>();
    for (const a of alternates ?? []) if (a.hreflang !== 'x-default') byLocale.set(a.hreflang, toLocalHref(a.href, siteBase));
    for (const loc of ctx.locales) if (!byLocale.has(loc)) byLocale.set(loc, localizePath(path, loc, ctx.defaultLocale));
    const locales = ctx.locales.map((loc) => ({ locale: loc, href: byLocale.get(loc)!, current: loc === locale }));

    const org = ctx.site.organization ?? {};
    const logoUrl = typeof org.logo === 'string' ? org.logo : undefined;
    const name = ctx.site.name ?? (org.name as string | undefined) ?? 'Loomwork site';
    // Spotify / Mixcloud sections in the content model: cookie settings and the privacy page mention them.
    const embeds = embedProvidersFor(ctx.pageTypes);
    // Notification banners (spec 061): chosen by the locale-less path and the locale, with localized text
    const siteBanners = (ctx.site as { banners?: unknown }).banners;
    const banners = activeBanners(siteBanners, { path, locale });
    // Social profiles (spec 062): the footer and social_links sections without their own list
    const social = socialLinks((ctx.site as { social?: unknown }).social);
    return {
      siteName: name,
      ...(logoUrl && { logo: toImg(logoUrl, '', { media: (u) => ctx.media.get(u) }) }),
      locale,
      defaultLocale: ctx.defaultLocale,
      nav,
      footer,
      locales: locales.length > 1 ? locales : [],
      blogHref: blog.href,
      ...(typeof org.legal_name === 'string' && { legalName: org.legal_name }),
      preview,
      ...(ctx.commerce && { commerce: true }),
      ...(embeds.length && { embeds }),
      ...(banners.length && { banners }),
      ...(Array.isArray(siteBanners) && siteBanners.length > 0 && { bannerScript: true }),
      ...(social.length && { social }),
      t: { ...t, ...Object.fromEntries(ctx.locales.map((l) => [`locale:${l}`, LOCALE_NAMES[l] ?? l.toUpperCase()])) },
    };
  }

  // Fields that the page hero and contact block already show.
  const HERO_KEYS = ['eyebrow', 'hero_eyebrow', 'announcement', 'headline', 'subheadline', 'hero_image', 'hero_image_alt', 'primary_cta_label', 'primary_cta_url', 'secondary_cta_label', 'secondary_cta_url'];
  const CONTACT_KEYS = ['intro', 'email', 'phone', 'address', 'hours', 'map_image', 'map_image_alt', 'form_heading', 'form_intro', 'form_topics'];

  function heroFor(fields: Record<string, any>, fallbackTitle: string, ctx: Context, locale: string): Hero {
    const actions: NavLink[] = [];
    for (const k of ['primary', 'secondary']) {
      const href = fields[`${k}_cta_url`];
      const label = fields[`${k}_cta_label`];
      if (typeof href === 'string' && href && typeof label === 'string' && label) {
        const safe = safeUrl(localizeHref(href, locale, ctx.defaultLocale, ctx.locales));
        if (safe) actions.push({ href: safe, label });
      }
    }
    const subtitle = [fields.subheadline, fields.summary, fields.intro, fields.tagline].find((v) => typeof v === 'string' && v);
    const image = [fields.hero_image, fields.image, fields.cover_image, fields.photo].find((v) => v && typeof v === 'object' && 'src' in v);
    const text = (k: string) => (typeof fields[k] === 'string' && fields[k] ? (fields[k] as string) : undefined);
    const eyebrow = text('eyebrow') ?? text('hero_eyebrow');
    const announcement = text('announcement');
    return {
      ...(eyebrow && { eyebrow }),
      ...(announcement && { announcement }),
      title: (typeof fields.headline === 'string' && fields.headline) || fallbackTitle,
      ...(subtitle && { subtitle: stripHtml(subtitle) }),
      ...(image && { image }),
      actions,
    };
  }

  function contactFor(fields: Record<string, any>): ContactView | undefined {
    if (!['email', 'phone', 'address', 'form_heading'].some((k) => fields[k])) return undefined;
    return {
      ...(fields.email && { email: fields.email }),
      ...(fields.phone && { phone: fields.phone }),
      ...(fields.address && { address: fields.address }),
      ...(fields.hours && { hours: fields.hours }),
      ...(fields.map_image && { map: fields.map_image }),
      ...((fields.form_heading || fields.form_topics) && {
        form: { heading: fields.form_heading, intro: fields.form_intro, topics: Array.isArray(fields.form_topics) ? fields.form_topics : [] },
      }),
    };
  }

  /** Every `__anchor` and item id referenced anywhere in resolved fields. */
  function referenced(value: unknown, out = new Set<string>()): Set<string> {
    if (Array.isArray(value)) value.forEach((v) => referenced(v, out));
    else if (value && typeof value === 'object') {
      const v = value as Record<string, any>;
      if (typeof v.__anchor === 'string') out.add(v.__anchor);
      for (const [k, x] of Object.entries(v)) if (k !== '__card') referenced(x, out);
    }
    return out;
  }

  function listingsFor(ctx: Context, path: string, locale: string, lookup: Lookup, skip: Set<string>): Listing[] {
    const out: Listing[] = [];
    for (const child of ctx.table.children.get(path) ?? []) {
      if (child.kind === 'pages') {
        const def = ctx.pageTypes.find((p) => p.slug === child.pageType);
        const pattern = def?.schema.seo?.url_pattern;
        const cards = (ctx.pages[child.pageType] ?? []).map((p) => {
          const fields = resolveFields(p.fields ?? {}, def?.schema.fields ?? [], lookup, def?.schema.components, 0);
          const url = pattern ? fillPattern(pattern, p) : null;
          return { ...cardFor({ ...p, fields }, url ? L(ctx, locale, url) : null, lookup, def?.schema.fields), title: pageTitle(p) };
        });
        if (cards.length) out.push({ key: child.pageType, title: def?.name ?? child.pageType, mode: 'cards', cards, inline: [] });
      } else {
        const def = ctx.collections.find((c) => c.key === child.key);
        if (!def) continue;
        const pattern = def.schema.seo?.url_pattern;
        const all = (ctx.items[child.key] ?? []).map((item) => ({ item, fields: resolveFields(item, def.schema.fields, lookup, undefined, 1) }));
        if (child.anchor) {
          const inline = all
            .map(({ item, fields }) => ({ anchor: anchorFor(pattern, item), fields }))
            .filter((x) => !skip.has(x.anchor))
            .map(({ anchor, fields }) => ({ anchor, title: cardFor(fields, null, lookup, def.schema.fields).title, views: describeFields(fields, def.schema.fields, lookup) }));
          if (inline.length) out.push({ key: child.key, title: def.name, mode: 'inline', cards: [], inline });
        } else {
          const cards = all.map(({ item, fields }) => {
            const url = pattern ? fillPattern(pattern, item) : null;
            return cardFor(fields, url ? L(ctx, locale, url) : null, lookup, def.schema.fields);
          });
          if (cards.length) out.push({ key: child.key, title: def.name, mode: 'cards', cards, inline: [] });
        }
      }
    }
    return out;
  }

  function postCard(ctx: Context, locale: string, post: Post): Card {
    return {
      href: L(ctx, locale, postHref(post.slug, ctx.table.postsPattern)),
      title: post.title,
      ...(post.summary && { summary: truncate(post.summary, 180) }),
      ...(post.featured_image && {
        image: toImg(post.featured_image, post.featured_image_alt ?? '', { media: (u) => ctx.media.get(u) }),
      }),
      badges: [
        ...(post.published ? [new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeZone: 'UTC' }).format(new Date(post.published))] : []),
        ...post.categories.slice(0, 1).map((c) => c.name),
      ],
    };
  }

  async function postList(
    ctx: Context,
    locale: string,
    preview: boolean,
    page: number,
    filter?: { kind: 'category' | 'tag' | 'author'; slug: string }
  ): Promise<PostList> {
    const cms = client(preview);
    const t = ui(locale);
    const opts = { page, pageSize, locale, excludeBody: true, ...(filter && { [filter.kind]: filter.slug }) };
    const [res, categories, tags, authors] = await Promise.all([
      cached(preview, `posts:${JSON.stringify(opts)}`, () => cms.posts.list(opts)),
      cached(preview, `categories`, () => cms.categories.list()),
      cached(preview, `tags`, () => cms.tags.list()),
      cached(preview, `authors`, () => cms.authors.list()),
    ]);
    const base = filter ? blogFilterHref(ctx.table.postsBase, filter.kind, filter.slug) : ctx.table.postsBase;
    const pageHref = (n: number) => L(ctx, locale, n > 1 ? `${base}?page=${n}` : base);
    const link = (kind: 'category' | 'tag' | 'author', slug: string, label: string) => ({
      href: L(ctx, locale, blogFilterHref(ctx.table.postsBase, kind, slug)),
      label,
    });
    let heading = t.allPosts;
    if (filter?.kind === 'category') heading = `${t.postsIn} ${categories.find((c) => c.slug === filter.slug)?.name ?? filter.slug}`;
    if (filter?.kind === 'tag') heading = `${t.postsTagged} ${tags.find((c) => c.slug === filter.slug)?.name ?? filter.slug}`;
    if (filter?.kind === 'author') {
      const a = authors.find((x) => x.slug === filter.slug);
      heading = `${t.postsBy} ${a ? `${a.first_name} ${a.last_name}` : filter.slug}`;
    }
    return {
      cards: res.data.map((p) => postCard(ctx, locale, p)),
      page,
      prev: res.meta.previous_page ? pageHref(res.meta.previous_page) : null,
      next: res.meta.next_page ? pageHref(res.meta.next_page) : null,
      heading,
      filters: {
        categories: categories.map((c) => link('category', c.slug, c.name)),
        tags: tags.map((c) => link('tag', c.slug, c.name)),
        authors: authors.map((a) => link('author', a.slug, `${a.first_name} ${a.last_name}`)),
      },
    };
  }

  async function pageView(ctx: Context, locale: string, path: string, pageType: string, slug: string, preview: boolean, page: number): Promise<View> {
    const def = ctx.pageTypes.find((p) => p.slug === pageType);
    const listed = (ctx.pages[pageType] ?? []).find((p) => p.slug === slug) as Page | undefined;
    const data = listed ?? (await client(preview).pages.getOrNull(pageType, slug, { locale, levels: 2 }));
    if (!data) return { kind: 'notfound' };
    const lookup = lookupFor(ctx, locale);
    const schema = def?.schema ?? { fields: [] };
    const fields = resolveFields(data.fields ?? {}, schema.fields, lookup, schema.components, 1);
    const sections: SectionView[] = schema.fields
      .filter((f) => f.type === 'component_picker')
      .flatMap((f) => (Array.isArray(fields[f.key]) ? (fields[f.key] as SectionView[]) : []));
    const contact = pageType === 'contact-page' || fields.form_heading ? contactFor(fields) : undefined;
    const consumed = new Set([...HERO_KEYS, ...(contact ? CONTACT_KEYS : []), 'summary']);
    const details = describeFields(
      fields,
      schema.fields.filter((f) => !consumed.has(f.key) && f.type !== 'component_picker'),
      lookup
    );
    const skip = referenced(fields);
    const listings = listingsFor(ctx, path, locale, lookup, skip);
    const posts = path === ctx.table.postsBase ? await postList(ctx, locale, preview, page) : undefined;
    const seo = fixSeo(ctx, data.seo ?? listingSeo(ctx.site, { title: pageTitle(data), path, locale }));
    return {
      kind: 'page',
      page: { slug: data.slug, page_type: data.page_type, status: data.status, published: data.published, updated: data.updated },
      pageType,
      hero: heroFor(fields, pageTitle(data), ctx, locale),
      ...(contact && { contact }),
      sections,
      details,
      listings,
      ...(posts && { posts }),
      seo,
    };
  }

  function itemView(ctx: Context, locale: string, key: string, id: number): View {
    const def = ctx.collections.find((c) => c.key === key);
    const item = (ctx.items[key] ?? []).find((i) => i.meta?.id === id);
    if (!def || !item) return { kind: 'notfound' };
    const lookup = lookupFor(ctx, locale);
    const fields = resolveFields(item, def.schema.fields, lookup, undefined, 1);
    const card = cardFor(fields, null, lookup, def.schema.fields);
    // A multiple media field resolves to a list: the hero takes its first image
    const imageKey = ['image', 'hero_image', 'photo', 'cover_image', 'portrait'].find((k) => firstImage(fields[k]));
    const consumed = new Set(['name', 'title', 'summary', ...(imageKey ? [imageKey, `${imageKey}_alt`] : [])]);
    const titleKey = ['name', 'title', 'headline', 'question'].find((k) => typeof fields[k] === 'string');
    if (titleKey) consumed.add(titleKey);
    const hero: Hero = {
      title: card.title,
      ...(typeof fields.summary === 'string' && { subtitle: fields.summary }),
      ...(imageKey && { image: firstImage(fields[imageKey]) }),
      actions: [],
    };
    const seo = fixSeo(ctx, item.meta?.seo ?? listingSeo(ctx.site, { title: card.title, path: '/', locale }));
    // An event (a start date and a name): "Get tickets" in the hero, "Add to calendar" (.ics) and Event JSON-LD
    const calendar = toCalendarEvent({ ...fields, __card: { href: seo.url ?? seo.canonical ?? null } });
    let event: Extract<View, { kind: 'item' }>['event'];
    if (calendar) {
      const siteUrl = config.siteUrl ?? ctx.site.base_url ?? undefined;
      const ticket = calendar.url ? safeUrl(calendar.url) : null;
      if (ticket && calendar.availability !== 'SoldOut') hero.actions.push({ href: ticket, label: 'Get tickets' });
      consumed.add('ticket_url');
      const hasEventLd = ((seo.json_ld ?? []) as Array<Record<string, unknown> | null>).some((n) => n?.['@type'] === 'Event');
      event = {
        ics: icsDataUrl(eventIcs(calendar, { siteName: ctx.site.name ?? 'Events', siteUrl })),
        file: `${calendar.slug}.ics`,
        ...(!hasEventLd && { jsonLd: eventJsonLd(calendar, siteUrl) }),
      };
    }
    const details: FieldView[] = describeFields(fields, def.schema.fields.filter((f) => !consumed.has(f.key)), lookup);
    return { kind: 'item', collection: key, hero, details, seo, ...(event && { event }) };
  }

  async function postView(ctx: Context, locale: string, slug: string, preview: boolean): Promise<View> {
    const cms = client(preview);
    const post = await cached(preview, `post:${slug}:${locale}`, () => cms.posts.getOrNull(slug, { locale }));
    if (!post) return { kind: 'notfound' };
    const lookup = lookupFor(ctx, locale);
    const category = post.categories[0]?.slug;
    const relatedRes = await cached(preview, `related:${slug}:${category}:${locale}`, () =>
      cms.posts.list({ pageSize: 4, locale, excludeBody: true, ...(category && { category }) })
    );
    const related = relatedRes.data.filter((p) => p.slug !== post.slug).slice(0, 3).map((p) => postCard(ctx, locale, p));
    // Previous (older) and next (newer) post: the blog's list in this locale and preview mode, no bodies
    const neighbours = await findNeighbours(
      (page) => cached(preview, `posts:${JSON.stringify({ page, pageSize: NEIGHBOUR_PAGE_SIZE, locale, excludeBody: true })}`, () =>
        cms.posts.list({ page, pageSize: NEIGHBOUR_PAGE_SIZE, locale, excludeBody: true })
      ),
      post.slug
    ).catch(() => ({ previous: null, next: null }));
    const navLink = (p: Post): PostNavLink => ({
      href: L(ctx, locale, postHref(p.slug, ctx.table.postsPattern)),
      title: p.title,
      ...(p.published && { date: new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeZone: 'UTC' }).format(new Date(p.published)), iso: p.published }),
      ...(p.featured_image && { image: { src: p.featured_image, alt: p.featured_image_alt ?? '' } }),
    });
    const authors = await cached(preview, 'authors', () => cms.authors.list());
    const author = authors.find((a) => a.slug === post.author?.slug) ?? post.author;
    const link = (kind: 'category' | 'tag' | 'author', s: string, label: string) => ({
      href: L(ctx, locale, blogFilterHref(ctx.table.postsBase, kind, s)),
      label,
    });
    const fullName = `${author.first_name} ${author.last_name}`.trim();
    const { body: _body, seo: _seo, seo_fields: _fields, ...postMeta } = post;
    return {
      kind: 'post',
      post: postMeta as Post,
      hero: {
        title: post.title,
        ...(post.summary && { subtitle: post.summary }),
        ...(post.featured_image && { image: toImg(post.featured_image, post.featured_image_alt ?? '', lookup) }),
        actions: [],
      },
      body: lazyImages(sanitizeCmsHtml(post.body ?? '')),
      related,
      nav: { previous: neighbours.previous && navLink(neighbours.previous), next: neighbours.next && navLink(neighbours.next) },
      authorCard: {
        name: fullName,
        ...('title' in author && typeof author.title === 'string' && author.title ? { title: author.title } : {}),
        ...('bio' in author && typeof author.bio === 'string' && author.bio ? { bio: author.bio } : {}),
        ...(author.profile_image && { image: toImg(author.profile_image, '', lookup) }),
        href: L(ctx, locale, blogFilterHref(ctx.table.postsBase, 'author', author.slug)),
      },
      terms: {
        categories: post.categories.map((c) => link('category', c.slug, c.name)),
        tags: post.tags.map((c) => link('tag', c.slug, c.name)),
      },
      seo: fixSeo(ctx, post.seo ?? listingSeo(ctx.site, { title: post.title, path: postHref(post.slug, ctx.table.postsPattern), locale })),
    };
  }

  async function blogView(ctx: Context, locale: string, path: string, preview: boolean, page: number, filter?: { kind: 'category' | 'tag' | 'author'; slug: string }): Promise<View> {
    const posts = await postList(ctx, locale, preview, page, filter);
    const label = blogLabel(ctx, locale);
    let author;
    if (filter?.kind === 'author') {
      // From the cached list: GET /v2/authors/{slug}/ returns the author without a `data` envelope,
      // so the client's authors.get() resolves to undefined.
      const authors = await cached(preview, 'authors', () => client(preview).authors.list());
      author = authors.find((a) => a.slug === filter.slug);
      if (!author) return { kind: 'notfound' };
    }
    const title = filter ? posts.heading : label;
    const seo = fixSeo(
      ctx,
      listingSeo(ctx.site, {
        title: page > 1 ? `${title} (${ui(locale).page} ${page})` : title,
        path: L(ctx, locale, path) + (page > 1 ? `?page=${page}` : ''),
        locale,
        ...(author?.bio && { description: truncate(author.bio, 160) }),
      })
    );
    return { kind: 'blog', hero: { title, actions: [] }, posts, ...(author && { author }), seo };
  }

  /**
   * Resolve a request path (with locale prefix) to a view and the page chrome.
   * `page` is the blog page number from `?page=`.
   */
  /**
   * The share bar for a page of this kind (spec 062), when the site's sharing options enable it: the canonical URL
   * (else SITE_URL or the site's base_url plus the path), never the address the page was requested on.
   */
  function shareFor(ctx: Context, kind: ShareKind, seo: SeoBlock | undefined, path: string, title: string): ShareBar | undefined {
    const sharing = resolveSharing((ctx.site as { sharing?: unknown }).sharing);
    if (!shareEnabled(sharing, kind) || !title) return undefined;
    const url = shareUrl(seo, { base_url: config.siteUrl ?? ctx.site.base_url ?? null }, path);
    return url ? { url, title, via: sharing.via, networks: sharing.networks } : undefined;
  }

  /** Which share kind a content view is: posts, pages, collection items, or products (items typed `og:type=product`). */
  function shareKind(ctx: Context, view: View): { kind: ShareKind; title: string } | null {
    if (view.kind === 'post') return { kind: 'posts', title: view.post.title };
    if (view.kind === 'page') return { kind: 'pages', title: view.seo.open_graph?.title ?? view.hero.title };
    if (view.kind === 'item') {
      const def = ctx.collections.find((c) => c.key === view.collection);
      const product = def?.schema.seo?.og_type === 'product' || view.seo.open_graph?.type === 'product';
      return { kind: product ? 'products' : 'items', title: view.hero.title };
    }
    return null;
  }

  async function load(pathname: string, opts: { preview?: boolean; page?: number } = {}): Promise<{ view: View; chrome: Chrome }> {
    const preview = !!opts.preview && !!previewClient;
    const page = Math.max(1, Math.floor(opts.page ?? 1)) || 1;
    const base = await loadContext(preview, undefined);
    const { locale, path } = splitLocale(pathname, base.locales, base.defaultLocale);
    const ctx = locale === base.defaultLocale ? base : await loadContext(preview, locale);
    // Routes come from the default locale's table (slugs are shared across locales).
    ctx.table = base.table;

    let view: View = { kind: 'notfound' };
    const target = ctx.table.paths.get(path);
    const filter = matchBlogFilter(path, ctx.table.postsBase);
    const postSlug = matchPostPath(path, ctx.table.postsPattern);

    if (target?.kind === 'page') view = await pageView(ctx, locale, path, target.pageType, target.slug, preview, page);
    else if (target?.kind === 'item') view = itemView(ctx, locale, target.collection, target.id);
    else if (path === ctx.table.postsBase) view = await blogView(ctx, locale, path, preview, page);
    else if (filter) view = await blogView(ctx, locale, path, preview, page, filter);
    else if (postSlug) view = await postView(ctx, locale, postSlug, preview);
    if (view.kind === 'notfound' && ctx.table.children.has(path)) {
      const lookup = lookupFor(ctx, locale);
      const listings = listingsFor(ctx, path, locale, lookup, new Set());
      if (listings[0]) {
        const title = listings[0].title;
        view = { kind: 'listing', hero: { title, actions: [] }, listings, seo: fixSeo(ctx, listingSeo(ctx.site, { title, path: L(ctx, locale, path), locale })) };
      }
    }
    // Fallback list for any collection, with or without a url pattern: /collections/<key>
    const coll = /^\/collections\/([^/]+)$/.exec(path);
    if (view.kind === 'notfound' && coll?.[1]) {
      const key = decodeURIComponent(coll[1]);
      const def = ctx.collections.find((c) => c.key === key);
      if (def) {
        const lookup = lookupFor(ctx, locale);
        const inline = (ctx.items[def.key] ?? []).map((item) => {
          const fields = resolveFields(item, def.schema.fields, lookup, undefined, 1);
          return { anchor: anchorFor(def.schema.seo?.url_pattern, item), title: cardFor(fields, null, lookup, def.schema.fields).title, views: describeFields(fields, def.schema.fields, lookup) };
        });
        view = {
          kind: 'listing',
          hero: { title: def.name, actions: [] },
          listings: [{ key: def.key, title: def.name, mode: 'inline', cards: [], inline }],
          seo: fixSeo(ctx, listingSeo(ctx.site, { title: def.name, path: L(ctx, locale, path), locale })),
        };
      }
    }
    const alternates = 'seo' in view ? view.seo.alternates : null;
    const pageChrome = chrome(ctx, locale, path, alternates, preview);
    const sk = shareKind(ctx, view);
    const share = sk && 'seo' in view ? shareFor(ctx, sk.kind, view.seo, L(ctx, locale, path), sk.title) : undefined;
    return { view, chrome: share ? { ...pageChrome, share } : pageChrome };
  }

  /** Categories from the CMS's `product_categories` collection, when it has one. */
  function shopCategories(ctx: Context): ProductCategory[] {
    return (ctx.items['product_categories'] ?? [])
      .map((i) => (i && typeof i.fields === 'object' ? i.fields : i) as Record<string, unknown>)
      .filter((f) => typeof f.slug === 'string' && typeof f.title === 'string')
      .map((f) => ({ slug: String(f.slug), title: String(f.title) }));
  }

  /**
   * A /shop page (spec 057): the listing (`?category=`, `?page=`), a product (`?sku=` preselects a variant), the
   * cart or the order status page, in the default locale. Null when the CMS has no catalog, or for any other path,
   * so the content at that URL (if any) renders as usual; a `notfound` view for a product that doesn't exist.
   * Product reads are cached like other content.
   */
  async function shop(
    pathname: string,
    opts: { demo?: boolean; query?: Record<string, string | undefined> } = {}
  ): Promise<{ view: View; chrome: Chrome } | null> {
    const ctx = await loadContext(false, undefined);
    if (!ctx.commerce) return null;
    const { locale, path } = splitLocale(pathname, ctx.locales, ctx.defaultLocale);
    if (locale !== ctx.defaultLocale || (path !== SHOP_PATH && !path.startsWith(`${SHOP_PATH}/`))) return null;
    const demo = !!opts.demo;
    const q = opts.query ?? {};
    const rest = path.slice(SHOP_PATH.length).split('/').filter(Boolean);
    // The shop is served in the default locale only, so its pages offer no language switcher: /fr/shop/cart does not exist.
    const out = (view: View) => ({ view, chrome: { ...chrome(ctx, locale, path, null, false), locales: [] } });
    const seo = (title: string, p: string, o: { description?: string; noindex?: boolean; page?: boolean } = {}) => {
      const block = fixSeo(ctx, listingSeo(ctx.site, { title, path: p, locale, description: o.description ?? `${title}: ${ctx.site.name ?? ''}`.trim(), noindex: o.noindex }));
      return o.page ? { ...block, json_ld: (block.json_ld ?? []).map((n: any) => (n['@type'] === 'CollectionPage' ? { ...n, '@type': 'WebPage' } : n)) } : block;
    };
    if (rest.length > 1) return out({ kind: 'notfound' });
    const api = commerce();
    if (!rest.length) {
      const page = Math.max(1, Math.floor(Number(q.page ?? 1)) || 1);
      const category = q.category && /^[A-Za-z0-9_-]{1,100}$/.test(q.category) ? q.category : null;
      const list = await cache.get(`commerce:products:${category ?? ''}:${page}`, () => api.products({ category, page, pageSize: SHOP_PAGE_SIZE }));
      const own = shopCategories(ctx);
      return out({
        kind: 'shop',
        shop: 'list',
        demo,
        html: shopListHtml({ products: list.data, meta: list.meta, page, categories: own.length ? own : categoriesFrom(list.data), category, locale, demo }),
        seo: seo('Shop', SHOP_PATH, { description: `Products from ${ctx.site.name ?? 'this shop'}.`, noindex: !!category || page > 1 }),
      });
    }
    const slug = decodeURIComponent(rest[0]!);
    if (slug === 'cart') return out({ kind: 'shop', shop: 'cart', demo, html: cartShellHtml(demo), seo: seo('Your cart', CART_PATH, { noindex: true, page: true }) });
    if (slug === 'thanks') return out({ kind: 'shop', shop: 'thanks', demo, html: thanksShellHtml(), seo: seo('Order status', THANKS_PATH, { noindex: true, page: true }) });
    if (RESERVED_SHOP_SLUGS.has(slug)) return out({ kind: 'notfound' });
    const product = await cache.get(`commerce:product:${slug}`, () => api.product(slug));
    if (!product) return out({ kind: 'notfound' });
    const url = `${(config.siteUrl ?? ctx.site.base_url ?? '').replace(/\/+$/, '')}${productPath(product.slug)}`;
    const sku = typeof q.sku === 'string' ? q.sku : null;
    const productSeo = seo(product.title, productPath(product.slug), { description: product.summary ?? undefined, page: true });
    const share = shareFor(ctx, 'products', productSeo, productPath(product.slug), product.title);
    const result = out({
      kind: 'shop',
      shop: 'product',
      demo,
      html: productPageHtml(product, { url, locale, demo, sku, brand: ctx.site.name ?? null }),
      seo: productSeo,
    });
    return share ? { ...result, chrome: { ...result.chrome, share } } : result;
  }

  /** The redirect for a path, from the cached list of active redirects. */
  async function redirectFor(pathname: string): Promise<RedirectRule | null> {
    const rules = await cache.get('redirects', async () => {
      try {
        return (await readClient.seo.redirects()) as RedirectRule[];
      } catch {
        return [];
      }
    });
    return matchRedirect(rules, pathname);
  }

  /** robots.txt, sitemaps, llms.txt and feeds, with the base URL swapped for the site URL. */
  async function text(output: TextOutput): Promise<{ status: number; body: string; type: string }> {
    const path =
      typeof output === 'object'
        ? `/seo/sitemaps/${encodeURIComponent(output.sitemap.replace(/\.xml$/, ''))}.xml`
        : { robots: '/seo/robots.txt', sitemap: '/seo/sitemap.xml', llms: '/seo/llms.txt', 'llms-full': '/seo/llms-full.txt', rss: '/feeds/rss/', atom: '/feeds/atom/' }[output];
    const key = `text:${path}`;
    const res = await cache.get(key, () => getText(path));
    if (res.status !== 200) cache.purge();
    const site = await siteSettings(false);
    return { ...res, body: rewriteText(res.body, site.base_url, config.siteUrl) };
  }

  /**
   * Paths affected by a webhook event, for hosts with a page cache to purge.
   * Pages and posts map through their url patterns; anything else returns "/" and the
   * in-memory data cache is dropped as a whole.
   */
  async function pathsForEvent(event: string, data: Record<string, any>): Promise<string[]> {
    const ctx = await loadContext(false, undefined).catch(() => null);
    const out = new Set<string>(['/']);
    if (!ctx) return [...out];
    if (event.startsWith('post.') && data?.slug) {
      out.add(postHref(String(data.slug), ctx.table.postsPattern));
      out.add(ctx.table.postsBase);
    }
    if (event.startsWith('page.') && data?.slug) {
      const pt = ctx.pageTypes.find((p) => p.slug === (data.page_type ?? data.pageType));
      const url = pt?.schema.seo?.url_pattern ? fillPattern(pt.schema.seo.url_pattern, data) : null;
      if (url) out.add(normalizePath(url));
    }
    if (event.startsWith('collection_item.')) {
      const key = data?.collection ?? data?.collection_key ?? data?.key;
      const c = ctx.collections.find((x) => x.key === key);
      const pattern = c?.schema.seo?.url_pattern;
      if (pattern) out.add(normalizePath(pattern.split(/[{#]/)[0] ?? '/'));
    }
    return [...out];
  }

  return {
    load,
    site: siteSettings,
    shop,
    commerce,
    redirectFor,
    text,
    pathsForEvent,
    purge: () => cache.purge(),
    hasPreview: () => !!previewClient,
    coreSections: CORE_SECTIONS,
  };
}

export type Loader = ReturnType<typeof createLoader>;

/** Lazy-load and async-decode images inside rich text, except the first one. */
export function lazyImages(html: string): string {
  let first = true;
  return html.replace(/<img\b(?![^>]*\bloading=)/gi, (m) => {
    if (first) {
      first = false;
      return `${m} decoding="async"`;
    }
    return `${m} loading="lazy" decoding="async"`;
  });
}
