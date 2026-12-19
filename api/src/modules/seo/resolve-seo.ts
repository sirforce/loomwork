/**
 * resolveSeo (spec 039): a pure function from site settings, type config, the
 * item and its raw `seo` values to the block a website renders into <head>.
 */
import type {
  LinkTag,
  MetaTag,
  ResolvedSeo,
  SeoFields,
  SeoItem,
  SeoItemKind,
  SiteSettings,
  TypeSeoConfig,
} from './seo.types.js';
import { derivedSameAs } from './social.js';
import { resolveSeoText, resolveTextWith, seoVariable, SEO_SEPARATORS, type SeoVariableScope } from '@loomwork-cms/forms';
import { toDecimalString } from '../commerce/money.js';
import { imageObject, pageVideos, videoObject, type MediaLookup } from './media-objects.js';

const CONTEXT = 'https://schema.org';
const ARTICLE_TYPES = new Set(['Article', 'BlogPosting', 'NewsArticle', 'TechArticle']);
/** Types that take primaryImageOfPage (spec 063). */
const WEB_PAGE_TYPES = new Set([
  'WebPage', 'AboutPage', 'ContactPage', 'FAQPage', 'CollectionPage', 'ItemPage', 'ProfilePage', 'CheckoutPage',
  'SearchResultsPage', 'QAPage', 'MedicalWebPage', 'RealEstateListing',
]);
export const DESCRIPTION_LENGTH = 160;
/** The longest description a template may produce: what a stored one may be (spec 072) */
const TEMPLATE_DESCRIPTION_MAX = 500;

const BUILT_IN: Record<SeoItemKind, TypeSeoConfig> = {
  page: { url_pattern: '/{slug}', schema_type: 'WebPage', og_type: 'website' },
  post: { url_pattern: '/blog/{slug}', schema_type: 'BlogPosting', og_type: 'article' },
  collection_item: { og_type: 'website' },
};

/** The effective type config: built-in defaults, overridden by the type's (or, for posts, the site's) config. */
export function typeConfigFor(kind: SeoItemKind, config: TypeSeoConfig | null | undefined, site: SiteSettings): TypeSeoConfig {
  const own = kind === 'post' ? { ...(site.posts ?? {}), ...(config ?? {}) } : config ?? {};
  const merged: TypeSeoConfig = { ...BUILT_IN[kind] };
  for (const [k, v] of Object.entries(own)) {
    if (v !== null && v !== undefined && v !== '') (merged as Record<string, unknown>)[k] = v;
  }
  return merged;
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', '#39': "'" };

export function decodeEntities(text: string): string {
  return text.replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (m, code: string) => {
    if (code[0] === '#') {
      const n = code[1]?.toLowerCase() === 'x' ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
      return Number.isFinite(n) ? String.fromCodePoint(n) : m;
    }
    return ENTITIES[code.toLowerCase()] ?? m;
  });
}

/**
 * Plain text from HTML: tags removed, entities decoded, whitespace collapsed.
 * Linear scan (no backtracking regex), and input longer than 100 KB is cut first so a huge
 * field cannot stall the event loop.
 */
export function stripHtml(html: string, maxInput = 100_000): string {
  const input = html.length > maxInput ? html.slice(0, maxInput) : html;
  let out = '';
  let i = 0;
  while (i < input.length) {
    if (input[i] !== '<') {
      out += input[i++];
      continue;
    }
    // Skip script / style blocks entirely (content and tag)
    const rest = input.slice(i, i + 10).toLowerCase();
    const skip = rest.startsWith('<script') ? 'script' : rest.startsWith('<style') ? 'style' : null;
    if (skip) {
      const close = input.toLowerCase().indexOf(`</${skip}>`, i + skip.length + 1);
      i = close === -1 ? input.length : close + skip.length + 3;
      out += ' ';
      continue;
    }
    const end = input.indexOf('>', i + 1);
    if (end === -1) {
      out += input.slice(i);
      break;
    }
    out += ' ';
    i = end + 1;
  }
  return decodeEntities(out).replace(/\s+/g, ' ').trim();
}

/** Cut text to at most `max` characters at a word boundary, adding an ellipsis when cut. */
export function truncateAtWord(text: string, max: number): string {
  if (text.length <= max) return text;
  const cut = text.slice(0, max - 1);
  const space = cut.lastIndexOf(' ');
  const base = space > max / 2 ? cut.slice(0, space) : cut;
  return `${base.replace(/[\s,;:.-]+$/, '')}…`;
}

/** Read "fields.a.b" style paths from an object. */
export function readPath(source: unknown, path: string): unknown {
  let cur: unknown = source;
  for (const part of path.split('.')) {
    if (cur === null || cur === undefined || typeof cur !== 'object') return undefined;
    cur = (cur as Record<string, unknown>)[part];
  }
  return cur;
}

const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() !== '' ? v : null);

/** A value as a title template always wrote it out: a list as its items joined by commas, an object as the text for one. */
function writtenOut(value: unknown): string {
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean' || typeof value === 'bigint') return `${value}`;
  if (Array.isArray(value)) return value.map((v) => (v === null || v === undefined ? '' : writtenOut(v))).join(',');
  return typeof value === 'object' ? '[object Object]' : '';
}

/** As `readPath`, through own properties only: a template's `{constructor}` is not a value. */
function readOwnPath(source: unknown, path: string): unknown {
  let cur: unknown = source;
  for (const part of path.split('.')) {
    if (cur === null || typeof cur !== 'object' || Array.isArray(cur) || !Object.prototype.hasOwnProperty.call(cur, part)) return undefined;
    cur = (cur as Record<string, unknown>)[part];
  }
  return cur;
}

/** The values an item exposes to patterns, templates and json_ld_map paths. */
function itemScope(item: SeoItem): Record<string, unknown> {
  return {
    ...item.fields,
    fields: item.fields,
    slug: item.slug,
    id: item.id,
    type: item.type,
    title: item.title,
    summary: item.summary,
    body: item.body,
    featured_image: item.featured_image,
    published: item.published,
    updated: item.updated,
  };
}

function fill(template: string, scope: Record<string, unknown>): string {
  return template.replace(/\{([\w.]+)\}/g, (_m, key: string) => {
    const v = readPath(scope, key);
    return v === null || v === undefined ? '' : String(v);
  });
}

/** The site-relative path for an item in a locale; non-default locales get a /{locale} prefix. */
export function itemPath(pattern: string, item: SeoItem, locale: string, defaultLocale: string): string {
  const usesLocale = pattern.includes('{locale}');
  let path = fill(pattern, { ...itemScope(item), locale });
  path = `/${path.replace(/^\/+/, '')}`.replace(/\/{2,}/g, '/');
  if (!usesLocale && locale !== defaultLocale) path = path === '/' ? `/${locale}` : `/${locale}${path}`;
  return path.length > 1 ? path.replace(/\/+$/, '') : path;
}

function joinUrl(base: string | null | undefined, path: string): string {
  if (!base) return path;
  return `${base.replace(/\/+$/, '')}${path === '/' ? '/' : path}`;
}

/** A media value: a URL string or an object with a url (and maybe alt). */
function mediaValue(value: unknown): { url: string; alt: string | null } | null {
  if (Array.isArray(value)) return value.length ? mediaValue(value[0]) : null;
  if (typeof value === 'string' && value.trim()) return { url: value, alt: null };
  if (value && typeof value === 'object') {
    const o = value as Record<string, unknown>;
    const url = str(o.url) ?? str(o.src);
    if (url) return { url, alt: str(o.alt) ?? str(o.alt_text) };
  }
  return null;
}

/** The first text of a string or a list of strings (an `<field>_alt` value, spec 062). */
function firstText(value: unknown): string | null {
  if (Array.isArray(value)) return firstText(value[0]);
  return str(value);
}

/** An image from a field path, with alt text from the media object or a sibling `<field>_alt` field. */
function imageAt(scope: Record<string, unknown>, path: string): { url: string; alt: string | null } | null {
  const media = mediaValue(readPath(scope, path));
  if (!media) return null;
  const singular = path.endsWith('s') ? firstText(readPath(scope, `${path.slice(0, -1)}_alt`)) : null;
  return { url: media.url, alt: media.alt ?? firstText(readPath(scope, `${path}_alt`)) ?? singular };
}

/** Where a collection item's image usually is when its type names no image field: hero, featured, then gallery. */
const ITEM_IMAGE_FIELDS = ['hero_image', 'featured_image', 'image', 'cover_image', 'images', 'gallery', 'photo', 'portrait', 'screenshot'];

/** The default variant's price (a variant marked default, else the first), or a plain price field (spec 062). */
function productPrice(fields: Record<string, unknown>, type: TypeSeoConfig): { price_amount: string; price_currency: string } | null {
  const variants = Array.isArray(fields.variants) ? (fields.variants as Array<Record<string, unknown>>).filter((v) => v && typeof v === 'object') : [];
  const variant = variants.find((v) => v.default === true || v.is_default === true) ?? variants[0];
  const currencyOf = (v: unknown) => (typeof v === 'string' && /^[A-Za-z]{3}$/.test(v) ? v.toUpperCase() : null);
  if (variant && typeof variant.price === 'number' && Number.isInteger(variant.price)) {
    const currency = currencyOf(variant.currency) ?? currencyOf(fields.currency);
    if (currency) return { price_amount: toDecimalString(variant.price, currency), price_currency: currency };
  }
  const raw = fields.price;
  const amount = typeof raw === 'number' ? raw : typeof raw === 'string' && /^\d+(\.\d+)?$/.test(raw.trim()) ? Number(raw) : null;
  const currency = currencyOf(fields.currency) ?? currencyOf(type.json_ld_map?.['offers.priceCurrency']) ?? currencyOf(type.json_ld_map?.priceCurrency);
  if (amount === null || !Number.isFinite(amount) || !currency) return null;
  const digits = new Intl.NumberFormat('en', { style: 'currency', currency }).resolvedOptions().maximumFractionDigits ?? 2;
  return { price_amount: amount.toFixed(digits), price_currency: currency };
}

/** An event's start date as a short local date ("Fri, Mar 12, 2027"), from the calendar date as written. */
function eventDate(scope: Record<string, unknown>, type: TypeSeoConfig, locale: string): string | null {
  const source = type.json_ld_map?.startDate;
  const raw = (source && /^fields\./.test(source) ? readPath(scope, source) : undefined) ?? readPath(scope, 'fields.start_date') ?? readPath(scope, 'fields.starts_at');
  const m = typeof raw === 'string' ? raw.match(/^(\d{4})-(\d{2})-(\d{2})/) : null;
  if (!m) return null;
  const date = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  try {
    return new Intl.DateTimeFormat(locale, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(date);
  } catch {
    return new Intl.DateTimeFormat('en', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(date);
  }
}

/** Field names that hold links, icons, labels or other non-prose values. */
const NON_PROSE_KEY = /(^|_)(title|slug|url|href|link|icon|label|alt|image|type|id|key|color|cta)$/i;

/**
 * Readable prose of an item, for the description fallback: the body if there
 * is one, else prose found in its fields (sentences or HTML), longest first.
 * Links, icon names, button labels, alt text and other short tokens are skipped.
 */
export function itemText(item: SeoItem): string {
  if (item.body) return stripHtml(item.body);
  const parts: Array<{ text: string; order: number }> = [];
  const walk = (v: unknown, key?: string) => {
    if (typeof v === 'string') {
      if (key && NON_PROSE_KEY.test(key)) return;
      if (/^(https?:\/\/|\/|#|mailto:|tel:)/.test(v.trim())) return;
      const isHtml = /<[a-z][\s\S]*>/i.test(v);
      const text = stripHtml(v).replace(/\s+/g, ' ').trim();
      if (!text || (!isHtml && text.split(' ').length < 3)) return;
      parts.push({ text, order: parts.length });
    } else if (Array.isArray(v)) v.forEach((x) => walk(x, key));
    else if (v && typeof v === 'object') Object.entries(v).forEach(([k, x]) => walk(x, k));
  };
  walk(item.fields);
  return parts
    .sort((a, b) => b.text.length - a.text.length || a.order - b.order)
    .map((p) => p.text)
    .join(' ')
    .trim();
}

function ogLocale(locale: string): string {
  return locale.replace('-', '_');
}

function organizationNode(site: SiteSettings, baseUrl: string | null): Record<string, unknown> | null {
  const org = site.organization ?? {};
  const name = str(org.name) ?? str(site.name);
  if (!name) return null;
  const node: Record<string, unknown> = { '@context': CONTEXT, '@type': str(org.type) ?? 'Organization' };
  if (baseUrl) node['@id'] = `${baseUrl}/#organization`;
  node.name = name;
  const url = str(org.url) ?? (baseUrl ? `${baseUrl}/` : null);
  if (url) node.url = url;
  if (str(org.logo)) node.logo = org.logo;
  const sameAs = derivedSameAs(site);
  if (sameAs.length) node.sameAs = sameAs;
  if (str(org.telephone)) node.telephone = org.telephone;
  if (str(org.email)) node.email = org.email;
  if (str(org.price_range)) node.priceRange = org.price_range;
  if (org.address) {
    const a = org.address;
    const address: Record<string, unknown> = { '@type': 'PostalAddress' };
    if (a.street) address.streetAddress = a.street;
    if (a.locality) address.addressLocality = a.locality;
    if (a.region) address.addressRegion = a.region;
    if (a.postal_code) address.postalCode = a.postal_code;
    if (a.country) address.addressCountry = a.country;
    node.address = address;
  }
  if (org.geo) node.geo = { '@type': 'GeoCoordinates', latitude: org.geo.latitude, longitude: org.geo.longitude };
  if (org.opening_hours?.length) node.openingHours = org.opening_hours;
  return node;
}

function titleCase(segment: string): string {
  const words = decodeURIComponent(segment).replace(/[-_]+/g, ' ').trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

function breadcrumbNode(path: string, baseUrl: string | null, title: string): Record<string, unknown> | null {
  const segments = path.split('/').filter(Boolean);
  if (segments.length === 0) return null;
  const items = [{ name: 'Home', path: '/' }];
  segments.forEach((seg, i) => {
    items.push({ name: i === segments.length - 1 ? title : titleCase(seg), path: `/${segments.slice(0, i + 1).join('/')}` });
  });
  return {
    '@context': CONTEXT,
    '@type': 'BreadcrumbList',
    itemListElement: items.map((it, i) => ({
      '@type': 'ListItem',
      position: i + 1,
      name: it.name,
      item: joinUrl(baseUrl, it.path),
    })),
  };
}

/**
 * Resolve the SEO block for one item in one locale.
 *
 * @param alternates the locales the item exists in (for hreflang)
 * @param media what the media library knows about the item's images and videos (spec 063): known images become
 *   ImageObjects with credit and licence, videos become VideoObjects
 * @param card the item's generated share card (spec 070): used when the item has no image of its own and may be
 *   indexed, before the site's default image
 */
export function resolveSeo(
  site: SiteSettings,
  typeConfig: TypeSeoConfig | null | undefined,
  item: SeoItem,
  seo: SeoFields | null | undefined,
  locale: string,
  alternates: string[],
  media?: MediaLookup | null,
  /** URL of the item's generated share card in this locale, when one has been drawn (spec 070). */
  card?: string | null,
  /** The page of a paged view the site is showing, for `{page_number}` (spec 072). */
  pageNumber?: number | null
): ResolvedSeo {
  const lookup: MediaLookup = media ?? (() => null);
  /** An ImageObject when the media library knows the image, else the plain URL. */
  const imageValue = (url: string, alt: string | null): string | Record<string, unknown> => {
    const info = lookup(url);
    return info ? imageObject(url, alt, info) : url;
  };
  const s: SeoFields = seo ?? {};
  const type = typeConfigFor(item.kind, typeConfig, site);
  const defaultLocale = site.default_locale || 'en';
  const baseUrl = site.base_url ? site.base_url.replace(/\/+$/, '') : null;
  const siteName = str(site.name);
  const scope = itemScope(item);

  // --- url / canonical --------------------------------------------------------
  const pattern = str(type.url_pattern);
  const path = pattern ? itemPath(pattern, item, locale, defaultLocale) : null;
  const url = path ? joinUrl(baseUrl, path) : null;
  // Spec 075: an older version of a doc page points at the same page of the latest version
  const canonical = str(s.canonical_url) ?? (str(item.canonical_path) ? joinUrl(baseUrl, itemPath(item.canonical_path!, item, locale, defaultLocale)) : url);

  // --- variables (spec 072) ----------------------------------------------------
  const variables: SeoVariableScope = {
    item: { title: item.title, slug: item.slug, summary: item.summary, fields: item.kind === 'post' ? null : item.fields },
    site: { name: siteName, separator: site.title_separator ?? ' | ' },
    type: { name: str(item.type_name) ?? (item.kind === 'post' ? 'Post' : null) },
    locale,
    pageNumber: pageNumber ?? null,
  };
  /**
   * One of the item's own text values. Its variables are filled only when the API noted, as it was saved, that
   * it holds some (`seo.variables`, see seo-write.ts): text stored before spec 072 is shown exactly as written.
   */
  const withVariables = new Set(Array.isArray(s.variables) ? s.variables : []);
  const filled = (field: 'title' | 'description' | 'og_title' | 'og_description' | 'og_image_alt'): string | null => {
    const value = str(s[field]);
    if (!value || !withVariables.has(field)) return value;
    return str(resolveSeoText(value, variables));
  };
  /** A template of spec 072 (a description template, the site's defaults): the variable table and nothing else. */
  const fromTemplate = (value: string | null | undefined): string | null => (str(value) ? str(resolveSeoText(value!, variables).trim()) : null);
  /**
   * A title template, which is older than the variable table. Every name it took before still means what it
   * meant: a path into the item (`{title}`, `{name}` for a field, `{author.name}`, `{id}`), read as it always
   * was and inserted as it is. A name that is none of those is looked up in the table, and one that is nothing
   * is empty, as it always was. What an empty one leaves hanging in the template is tidied away.
   */
  const separators = [...new Set([...SEO_SEPARATORS, (site.title_separator ?? '').trim()].filter(Boolean))];
  const oldScope: Record<string, unknown> = { ...scope, site_name: siteName ?? '', separator: site.title_separator ?? ' | ' };
  const fromTitleTemplate = (value: string | null | undefined): string | null => {
    if (!str(value)) return null;
    const text = resolveTextWith(
      value!,
      (name, modifier) => {
        if (modifier || !/^[\w.]+$/.test(name)) return { known: false, text: '' };
        const old = readOwnPath(oldScope, name);
        // As it always was written out: a list as its items joined by commas, an object as the text for one
        if (old !== null && old !== undefined) return { known: true, text: writtenOut(old), raw: true };
        const known = seoVariable(name, variables);
        return known.known ? known : { known: true, text: '' };
      },
      { singleLine: true, separators, dropUnresolved: /\{[\w.]+\}/g }
    );
    return str(text.trim());
  };

  // --- title -------------------------------------------------------------------
  const title = filled('title') ?? fromTitleTemplate(type.title_template) ?? fromTemplate(site.seo_defaults?.title_template) ?? item.title;

  // --- description ---------------------------------------------------------------
  const fromField = type.description_field ? str(readPath(scope, type.description_field)) : null;
  const text = itemText(item);
  /** A description from a template: text only (a rich text field brings its markup), and no longer than one may be */
  const described = (value: string | null | undefined): string | null => {
    const text = fromTemplate(value);
    return text ? str(truncateAtWord(stripHtml(text), TEMPLATE_DESCRIPTION_MAX)) : null;
  };
  const description =
    filled('description') ??
    (fromField ? stripHtml(fromField) : null) ??
    described(type.description_template) ??
    // What the author wrote for this one item comes before a pattern for the whole site
    str(item.summary) ??
    described(site.seo_defaults?.description_template) ??
    str(s.answer) ??
    (text ? truncateAtWord(text, DESCRIPTION_LENGTH) : null);

  // --- robots --------------------------------------------------------------------
  // Spec 073: a restricted item is never for a search engine
  const noindex = !!s.noindex || !!site.noindex || !!item.restricted || !!item.noindex;
  const robots = `${noindex ? 'noindex' : 'index'}, ${s.nofollow ? 'nofollow' : 'follow'}, max-image-preview:large`;

  // --- image ---------------------------------------------------------------------
  let fieldImage = type.image_field ? imageAt(scope, type.image_field) : null;
  if (!fieldImage && item.kind === 'collection_item') {
    for (const name of ITEM_IMAGE_FIELDS) {
      fieldImage = imageAt(scope, `fields.${name}`);
      if (fieldImage) break;
    }
  }
  let image: string | null = null;
  let imageAlt: string | null = filled('og_image_alt');
  if (str(s.og_image)) image = s.og_image!;
  else if (fieldImage) {
    image = fieldImage.url;
    imageAlt = imageAlt ?? fieldImage.alt;
  } else if (str(item.featured_image)) {
    image = item.featured_image!;
    imageAlt = imageAlt ?? str(item.featured_image_alt);
  } else if (str(card) && !noindex) {
    image = card!;
    imageAlt = imageAlt ?? title;
  } else if (str(site.default_og_image)) image = site.default_og_image!;

  // --- open graph / twitter --------------------------------------------------------
  const ogType = str(type.og_type) ?? 'website';
  // Events: the date belongs in what a shared link shows (spec 062)
  const isEvent = /Event$/.test(str(s.schema_type) ?? str(type.schema_type) ?? '');
  const date = isEvent ? eventDate(scope, type, locale) : null;
  const datedTitle = date && !title.includes(date) ? (title.includes(item.title) ? title.replace(item.title, `${item.title}, ${date}`) : `${title}, ${date}`) : title;
  const ogTitle = filled('og_title') ?? datedTitle;
  const ogDescription = filled('og_description') ?? (date && description ? `${date}: ${description}` : description ?? date);
  const open_graph: ResolvedSeo['open_graph'] = {
    title: ogTitle,
    description: ogDescription,
    url: canonical,
    type: ogType,
    image,
    image_alt: image ? imageAlt : null,
    site_name: siteName,
    locale: ogLocale(locale),
  };
  if (ogType === 'article') {
    open_graph.article = {
      published_time: item.published ?? null,
      modified_time: item.updated ?? null,
      author: item.author?.name ?? null,
    };
    const section = str(item.section);
    const articleTags = (item.tags ?? []).filter((t) => !!str(t));
    if (section) open_graph.article.section = section;
    if (articleTags.length) open_graph.article.tags = articleTags;
  }
  if (ogType === 'product') open_graph.product = productPrice(item.fields, type);
  const twitter: ResolvedSeo['twitter'] = {
    card: s.twitter_card ?? (image ? 'summary_large_image' : 'summary'),
    site: str(site.twitter_site),
    title: ogTitle,
    description: ogDescription,
    image,
    image_alt: image ? imageAlt : null,
  };

  // --- alternates -------------------------------------------------------------------
  const alternateList: ResolvedSeo['alternates'] = [];
  if (pattern) {
    const locales = [...new Set(alternates.length ? alternates : [locale])];
    for (const l of locales) alternateList.push({ hreflang: l, href: joinUrl(baseUrl, itemPath(pattern, item, l, defaultLocale)) });
    const xDefault = locales.includes(defaultLocale) ? defaultLocale : locales[0]!;
    alternateList.push({ hreflang: 'x-default', href: joinUrl(baseUrl, itemPath(pattern, item, xDefault, defaultLocale)) });
  }

  // --- JSON-LD ------------------------------------------------------------------------
  const json_ld: Array<Record<string, unknown>> = [];
  if (siteName || baseUrl) {
    const website: Record<string, unknown> = { '@context': CONTEXT, '@type': 'WebSite' };
    if (baseUrl) website['@id'] = `${baseUrl}/#website`;
    if (siteName) website.name = siteName;
    if (baseUrl) website.url = `${baseUrl}/`;
    website.inLanguage = defaultLocale;
    if (str(site.search_url_template)) {
      website.potentialAction = {
        '@type': 'SearchAction',
        target: { '@type': 'EntryPoint', urlTemplate: site.search_url_template },
        'query-input': 'required name=search_term_string',
      };
    }
    json_ld.push(website);
  }
  const org = organizationNode(site, baseUrl);
  if (org) json_ld.push(org);
  if (path) {
    const crumbs = breadcrumbNode(path, baseUrl, item.title);
    if (crumbs) json_ld.push(crumbs);
  }

  const mainType = str(s.schema_type) ?? str(type.schema_type);
  let mainNode: Record<string, unknown> | undefined;
  if (mainType) {
    const main: Record<string, unknown> = { '@context': CONTEXT, '@type': mainType };
    if (canonical) main['@id'] = `${canonical}#main`;
    if (ARTICLE_TYPES.has(mainType)) {
      main.headline = truncateAtWord(item.title, 110);
      if (description) main.description = description;
      if (image) main.image = [imageValue(image, imageAlt)];
      if (item.published) main.datePublished = item.published;
      if (item.updated ?? item.published) main.dateModified = item.updated ?? item.published;
      if (item.author) {
        const person: Record<string, unknown> = { '@type': 'Person', name: item.author.name };
        if (item.author.url) person.url = item.author.url;
        if (item.author.image) person.image = item.author.image;
        if (item.author.same_as?.length) person.sameAs = item.author.same_as;
        main.author = person;
      } else if (org) {
        // No named author: credit the organization, so the article still has one
        main.author = { '@type': 'Organization', name: org.name, ...(org.url ? { url: org.url } : {}) };
      }
      if (org) {
        const publisher: Record<string, unknown> = { '@type': 'Organization', name: org.name };
        if (org.logo) publisher.logo = { '@type': 'ImageObject', url: org.logo };
        main.publisher = publisher;
      }
      if (canonical) main.mainEntityOfPage = canonical;
      main.inLanguage = locale;
    } else {
      main.name = item.title || title;
      if (description) main.description = description;
      if (canonical) main.url = canonical;
      if (image) {
        main.image = imageValue(image, imageAlt);
        if (typeof main.image === 'object' && WEB_PAGE_TYPES.has(mainType)) main.primaryImageOfPage = main.image;
      }
      main.inLanguage = locale;
      if (mainType === 'WebPage' && baseUrl) main.isPartOf = { '@id': `${baseUrl}/#website` };
      if (item.published && mainType === 'WebPage') main.datePublished = item.published;
      if (item.updated && mainType === 'WebPage') main.dateModified = item.updated;
    }
    for (const [prop, source] of Object.entries(type.json_ld_map ?? {})) {
      const isPath = /^(fields\.|title$|slug$|summary$|published$|updated$|featured_image$|id$)/.test(source);
      const value = isPath ? readPath(scope, source) : source;
      if (value === undefined || value === null || value === '') continue;
      const media = typeof value === 'object' ? mediaValue(value) : null;
      if ((prop === 'image' || prop === 'primaryImageOfPage') && isPath) {
        const img = media ?? (typeof value === 'string' ? { url: value, alt: null } : null);
        const alt = img ? img.alt ?? firstText(readPath(scope, `${source}_alt`)) : null;
        main[prop] = img ? imageValue(img.url, alt) : value;
        continue;
      }
      main[prop] = media ? media.url : value;
    }
    json_ld.push(main);
    mainNode = main;
  }

  // Videos on the page (spec 063): hero loops, case-study clips
  for (const video of pageVideos(item, lookup, { image, description })) json_ld.push(videoObject(video));

  if (s.faq?.length) {
    const questions = s.faq.map((q) => ({
      '@type': 'Question',
      name: q.question,
      acceptedAnswer: { '@type': 'Answer', text: q.answer },
    }));
    // A page that is itself an FAQPage carries the questions; otherwise add an FAQPage node
    if (mainNode && mainType === 'FAQPage') mainNode.mainEntity = questions;
    else json_ld.push({ '@context': CONTEXT, '@type': 'FAQPage', mainEntity: questions });
  }
  if (s.howto?.steps?.length) {
    const howto: Record<string, unknown> = { '@context': CONTEXT, '@type': 'HowTo', name: str(s.howto.name) ?? item.title };
    if (str(s.howto.description)) howto.description = s.howto.description;
    if (str(s.howto.total_time)) howto.totalTime = s.howto.total_time;
    howto.step = s.howto.steps.map((step, i) => {
      const out: Record<string, unknown> = { '@type': 'HowToStep', position: i + 1 };
      if (str(step.name)) out.name = step.name;
      out.text = step.text;
      if (str(step.image)) out.image = step.image;
      return out;
    });
    json_ld.push(howto);
  }
  if (s.json_ld_extra) {
    const extra = Array.isArray(s.json_ld_extra) ? s.json_ld_extra : [s.json_ld_extra];
    json_ld.push(...extra.filter((n) => n && typeof n === 'object'));
  }

  // --- ready-made tags -----------------------------------------------------------------
  const meta_tags: MetaTag[] = [];
  const meta = (key: 'name' | 'property', k: string, v: string | null | undefined) => {
    if (v !== null && v !== undefined && v !== '') meta_tags.push({ [key]: k, content: v });
  };
  meta('name', 'description', description);
  meta('name', 'robots', robots);
  meta('property', 'og:title', open_graph.title);
  meta('property', 'og:description', open_graph.description);
  meta('property', 'og:url', open_graph.url);
  meta('property', 'og:type', open_graph.type);
  meta('property', 'og:image', open_graph.image);
  meta('property', 'og:image:alt', open_graph.image_alt);
  meta('property', 'og:site_name', open_graph.site_name);
  meta('property', 'og:locale', open_graph.locale);
  if (open_graph.article) {
    meta('property', 'article:published_time', open_graph.article.published_time);
    meta('property', 'article:modified_time', open_graph.article.modified_time);
    meta('property', 'article:author', open_graph.article.author);
    meta('property', 'article:section', open_graph.article.section);
    for (const tag of open_graph.article.tags ?? []) meta('property', 'article:tag', tag);
  }
  if (open_graph.product) {
    meta('property', 'product:price:amount', open_graph.product.price_amount);
    meta('property', 'product:price:currency', open_graph.product.price_currency);
  }
  meta('name', 'twitter:card', twitter.card);
  meta('name', 'twitter:site', twitter.site);
  meta('name', 'twitter:title', twitter.title);
  meta('name', 'twitter:description', twitter.description);
  meta('name', 'twitter:image', twitter.image);
  meta('name', 'twitter:image:alt', twitter.image_alt);

  const link_tags: LinkTag[] = [];
  if (canonical) link_tags.push({ rel: 'canonical', href: canonical });
  for (const a of alternateList) link_tags.push({ rel: 'alternate', hreflang: a.hreflang, href: a.href });

  return {
    title,
    description,
    url,
    canonical,
    robots,
    answer: str(s.answer),
    open_graph,
    twitter,
    alternates: alternateList,
    json_ld,
    meta_tags,
    link_tags,
  };
}
