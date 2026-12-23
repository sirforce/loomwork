/**
 * Schema-driven content: resolve references and media, describe fields for the
 * generic renderer, and turn items into cards. Pure functions, no I/O: callers
 * pass a `Lookup` with the collection items, pages and media they have loaded.
 */
import { fillPattern, getPath, localizeHref, splitFragment } from './routing';
import { galleryCaption } from './lightbox';
import { sanitizeCmsHtml } from './sanitize';
import { isShowcaseSection, mediaKind } from './showcase';
import { isUrlKey, safeUrl } from './url';
import type { Card, ComponentDef, FieldDef, FieldView, Img, Resolved, SectionView } from './types';

/** The eight section components every sample set shares. */
export const CORE_SECTIONS = ['rich_text', 'feature_grid', 'image_text', 'gallery', 'stats', 'quote', 'cta_banner', 'faq_list'] as const;

export interface Lookup {
  /** collection key → items (with meta.id) */
  items: (key: string) => Array<Record<string, any>> | undefined;
  /** page type → pages ({ slug, fields }) */
  pages: (pageType: string) => Array<Record<string, any>> | undefined;
  /** media URL → intrinsic size */
  media: (url: string) => { width?: number; height?: number } | undefined;
  /** collection key → its schema */
  collection: (key: string) => { fields: FieldDef[]; seo?: { url_pattern?: string } } | undefined;
  /** page type → its schema */
  pageType: (slug: string) => { fields: FieldDef[]; seo?: { url_pattern?: string } } | undefined;
  locale: string;
  defaultLocale: string;
  locales: string[];
}

const TITLE_KEYS = ['name', 'title', 'headline', 'question', 'label', 'heading'];
const SUMMARY_KEYS = ['summary', 'subheadline', 'intro', 'excerpt', 'tagline', 'role', 'text', 'description', 'answer', 'body', 'bio'];
const IMAGE_KEYS = ['image', 'hero_image', 'photo', 'cover_image', 'portrait', 'logo', 'featured_image', 'icon'];
/** Keys that are plumbing rather than content. */
const HIDDEN = new Set(['slug', 'sort_order', 'seo', 'meta']);

/** Keys that configure how a section looks (a grid's columns, a layout, a frame), not content to show. */
export const SETTING_KEYS = ['columns', 'layout', 'variant', 'style', 'align', 'alignment', 'theme', 'frame', 'image_position', 'background', 'size', 'limit', 'zoom'];

/** A presentation setting: a scalar value under a setting key, or a `show_*` switch. Never rendered as a fact. */
export function isSetting(key: string, value: unknown): boolean {
  if (/^show_/.test(key) && typeof value === 'boolean') return true;
  return SETTING_KEYS.includes(key) && (typeof value === 'string' || typeof value === 'number');
}

/** A map section's centre: `latitude` and `longitude` beside a `zoom` set the view (elsewhere they are content). */
export function mapCentreKeys(fields: Record<string, unknown>): string[] {
  const num = (v: unknown) => typeof v === 'number' || (typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v)));
  return fields.zoom !== undefined && num(fields.latitude) && num(fields.longitude) ? ['latitude', 'longitude'] : [];
}

/** The settings of a section, as values safe for `data-*` attributes (`data-columns="3"`, `data-layout="grid"`). */
export function sectionSettings(fields: Record<string, unknown>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const key of mapCentreKeys(fields)) out[key] = String(fields[key]);
  for (const key of SETTING_KEYS) {
    const v = fields[key];
    if (!isSetting(key, v)) continue;
    const clean = String(v).toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    if (clean) out[key.replace(/_/g, '-')] = clean;
  }
  return out;
}

/** `data-*` attributes for section settings. */
export function settingAttrs(settings: Record<string, string> | undefined): Record<string, string> {
  return Object.fromEntries(Object.entries(settings ?? {}).map(([k, v]) => [`data-${k}`, v]));
}

export const humanize = (key: string) => {
  const s = key.replace(/[_-]+/g, ' ').trim();
  return s.charAt(0).toUpperCase() + s.slice(1);
};

export const stripHtml = (html: string) =>
  html
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/\s+/g, ' ')
    .trim();

export function truncate(text: string, max = 160): string {
  if (text.length <= max) return text;
  const cut = text.slice(0, max);
  return `${cut.slice(0, Math.max(cut.lastIndexOf(' '), max - 20)).replace(/[\s,.;:]+$/, '')}…`;
}

/** A field's public label: its name without an editor's hint in brackets ("Currency (ISO 4217)" → "Currency"). */
const label = (f: FieldDef) => (f.name ?? humanize(f.key)).replace(/\s*\([^)]*\)\s*$/, '') || humanize(f.key);

/** Alt text for a media field: a sibling "<key>_alt", "image_alt" or "alt" field. */
export function altFor(fields: Record<string, unknown>, key: string): string {
  for (const k of [`${key}_alt`, key === 'image' ? 'image_alt' : '', 'alt', 'image_alt']) {
    if (k && typeof fields[k] === 'string') return fields[k] as string;
  }
  return '';
}

/**
 * Alt texts for a list of images: a sibling "<key>_alt" list, matched by position (a blank or non-text entry is
 * no alt text). `null` when there is no such list.
 */
export function altList(fields: Record<string, unknown>, key: string): string[] | null {
  const list = fields[`${key}_alt`];
  return Array.isArray(list) ? list.map((a) => (typeof a === 'string' ? a.trim() : '')) : null;
}

/** The images of a media list with their alt texts: from a "<key>_alt" list by position, else the shared alt text. */
function imgList(value: unknown[], fields: Record<string, unknown>, key: string, lookup: Pick<Lookup, 'media'>): Img[] {
  const alts = altList(fields, key);
  // without a list, only "<key>_alt" itself: the owner's image_alt describes its own image, not the gallery's
  const own = fields[`${key}_alt`];
  const alt = alts ? '' : typeof own === 'string' ? own : '';
  return value
    .map((v, i) => {
      const a = alts ? alts[i] ?? '' : alt;
      if (v && typeof v === 'object' && 'src' in v) return alts && !(v as Img).alt?.trim() ? { ...(v as Img), alt: a } : (v as Img);
      return toImg(v, a, lookup);
    })
    .filter((x): x is Img => !!x);
}

/** The title that names a gallery's photos in their captions: the owner's title, name or heading. */
export function galleryTitle(fields: Record<string, unknown>): string | undefined {
  for (const k of ['title', 'name', 'headline', 'heading']) if (typeof fields[k] === 'string' && (fields[k] as string).trim()) return fields[k] as string;
  return undefined;
}

export function toImg(url: unknown, alt: string, lookup: Pick<Lookup, 'media'>): Img | undefined {
  if (typeof url !== 'string' || !url) return undefined;
  const src = safeUrl(url);
  if (!src || !/^https?:\/\//i.test(src) && !src.startsWith('/')) return undefined;
  const size = lookup.media(src);
  return { src, alt, ...(size?.width && { width: size.width }), ...(size?.height && { height: size.height }) };
}

/** A page reference value: an expanded page, or "/v2/pages/<type>/<slug>/". */
function pageFromRef(value: unknown, def: FieldDef, lookup: Lookup): Record<string, any> | null {
  if (value && typeof value === 'object') {
    // Prefer the listed page (it carries the seo block, and with it the title).
    const v = value as Record<string, any>;
    const listed = def.page_type ? lookup.pages(def.page_type)?.find((p) => p.slug === v.slug) : undefined;
    return listed ?? v;
  }
  if (typeof value !== 'string') return null;
  const m = /\/pages\/([^/]+)\/([^/]+)\/?$/.exec(value);
  const pageType = m?.[1] ?? def.page_type;
  const slug = m?.[2];
  if (!pageType || !slug) return null;
  return lookup.pages(pageType)?.find((p) => p.slug === slug) ?? null;
}

function hrefFor(pattern: string | undefined, item: Record<string, unknown>, lookup: Lookup): string | null {
  if (!pattern) return null;
  const url = fillPattern(pattern, item);
  const href = url ? localizeHref(url, lookup.locale, lookup.defaultLocale, lookup.locales) : null;
  return href ? safeUrl(href) : null;
}

/** Schema.org / Offer enums → short human text. Unknown values fall back to humanize(). */
const ENUM_LABELS: Record<string, string> = {
  InStock: 'Available',
  SoldOut: 'Sold out',
  PreOrder: 'On sale soon',
  LimitedAvailability: 'Limited seats',
  OnlineOnly: 'Online only',
  InStoreOnly: 'In store only',
  EventScheduled: 'Scheduled',
  EventPostponed: 'Postponed',
  EventCancelled: 'Cancelled',
  EventRescheduled: 'Rescheduled',
  OfflineEventAttendanceMode: 'In person',
  OnlineEventAttendanceMode: 'Online',
  MixedEventAttendanceMode: 'In person and online',
};

/** A resolved media value as one image: the image itself, or the first image of a multiple media field. */
export function firstImage(value: unknown): Img | undefined {
  const isImg = (v: unknown): v is Img => !!v && typeof v === 'object' && typeof (v as Img).src === 'string';
  return Array.isArray(value) ? value.find(isImg) : isImg(value) ? value : undefined;
}

/** Describe any item as a card: title, summary, image and link. */
export function cardFor(item: Record<string, any>, href: string | null, lookup: Pick<Lookup, 'media'>, fieldsDefs?: FieldDef[]): Card {
  const f: Record<string, any> = item.fields && typeof item.fields === 'object' ? { ...item, ...item.fields } : item;
  const firstOfType = (t: string) => fieldsDefs?.find((d) => d.type === t && typeof f[d.key] === 'string' && f[d.key])?.key;
  const titleKey = TITLE_KEYS.find((k) => typeof f[k] === 'string' && f[k]) ?? firstOfType('short_text');
  const title = titleKey ? String(f[titleKey]) : humanize(String(f.slug ?? ''));
  const summaryKey = SUMMARY_KEYS.find((k) => k !== titleKey && typeof f[k] === 'string' && f[k]);
  const summary = summaryKey ? truncate(stripHtml(String(f[summaryKey])), 180) : undefined;
  const imgVal = IMAGE_KEYS.map((k) => [k, f[k]] as const).find(([, v]) => v);
  let image: Img | undefined;
  if (imgVal) {
    const v = imgVal[1];
    // Resolved fields hold image objects (a multiple media field: a list of them); raw items hold URLs
    image = firstImage(v) ?? toImg(Array.isArray(v) ? v[0] : v, altFor(f, imgVal[0]), lookup);
  }
  const badges = (fieldsDefs ?? [])
    .filter((d) => d.type === 'dropdown' && typeof f[d.key] === 'string' && !HIDDEN.has(d.key))
    .slice(0, 2)
    .map((d) => ENUM_LABELS[String(f[d.key])] ?? humanize(String(f[d.key])));
  const fit = image ? (imgVal![0] === 'logo' ? 'logo' : imgVal![0] === 'icon' || /\.svg(\?|#|$)/i.test(image.src) ? 'icon' : undefined) : undefined;
  return { href, title, ...(summary && { summary }), ...(image && { image }), ...(badges.length && { badges }), ...(fit && { fit }) };
}

/**
 * Resolve one field value: media → Img, references → Resolved items (with a
 * `__card`), repeaters and components recursively, component pickers into
 * sections. `depth` limits how deep references are followed.
 */
export function resolveValue(
  value: unknown,
  def: FieldDef,
  parent: Record<string, unknown>,
  lookup: Lookup,
  components: Record<string, ComponentDef> | undefined,
  depth: number
): unknown {
  if (value == null) return value;
  switch (def.type) {
    case 'media': {
      if (Array.isArray(value)) return imgList(value, parent, def.key, lookup);
      return toImg(value, altFor(parent, def.key), lookup);
    }
    case 'reference': {
      const one = (v: unknown) => resolveReference(v, def, lookup, depth);
      return Array.isArray(value) ? value.map(one).filter(Boolean) : one(value);
    }
    case 'repeater':
      return Array.isArray(value)
        ? value.map((row) => resolveFields((row ?? {}) as Record<string, unknown>, def.fields ?? [], lookup, components, depth))
        : value;
    case 'component': {
      const comp = components?.[def.key];
      return value && typeof value === 'object'
        ? resolveFields(value as Record<string, unknown>, comp?.fields ?? def.fields ?? [], lookup, components, depth)
        : value;
    }
    case 'component_picker':
      return Array.isArray(value) ? value.map((s) => resolveSection(s, lookup, components, depth)) : value;
      default: {
      if (typeof value === 'string' && isUrlKey(def.key)) {
        const safe = safeUrl(localizeHref(value, lookup.locale, lookup.defaultLocale, lookup.locales));
        return safe ?? undefined;
      }
      if (typeof value === 'string' && def.type === 'wysiwyg') return sanitizeCmsHtml(value);
      if (def.multiple && !Array.isArray(value)) return [value];
      return value;
    }
  }
}

function resolveReference(value: unknown, def: FieldDef, lookup: Lookup, depth: number): Resolved | null {
  if (def.reference_type === 'page' || (typeof value === 'string' && value.includes('/pages/'))) {
    const page = pageFromRef(value, def, lookup);
    if (!page) return null;
    const pageType = page.page_type ?? def.page_type ?? (typeof value === 'string' ? /\/pages\/([^/]+)\//.exec(value)?.[1] : undefined);
    const schema = pageType ? lookup.pageType(pageType) : undefined;
    const href = hrefFor(schema?.seo?.url_pattern, page, lookup);
    const fields = depth > 0 ? resolveFields(page.fields ?? {}, schema?.fields ?? [], lookup, undefined, depth - 1) : page.fields ?? {};
    const { seo: _seo, seo_fields: _sf, ...rest } = page;
    const resolved: Resolved = { ...rest, fields };
    resolved.__card = { ...cardFor({ ...page, fields }, href, lookup, schema?.fields), title: pageTitle(page) };
    return resolved;
  }
  // Collection reference: a numeric id (or an already expanded item).
  const key = def.collection_key;
  if (!key) return null;
  const schema = lookup.collection(key);
  const item =
    value && typeof value === 'object' ? (value as Record<string, any>) : lookup.items(key)?.find((i) => i.meta?.id === Number(value));
  if (!item) return null;
  const fields = depth > 0 ? resolveFields(item, schema?.fields ?? [], lookup, undefined, depth - 1) : item;
  const href = hrefFor(schema?.seo?.url_pattern, item, lookup);
  // Keep the id, drop the item's own seo block: it isn't rendered here and is large.
  const resolved: Resolved = { ...item, ...fields, meta: { id: item.meta?.id } };
  resolved.__card = cardFor(resolved, href, lookup, schema?.fields);
  resolved.__anchor = anchorFor(schema?.seo?.url_pattern, item);
  return resolved;
}

/** The fragment of an anchored item ("/faq#{fields.slug}" → "shipping"), or a stable id. */
export function anchorFor(pattern: string | undefined, item: Record<string, any>): string {
  if (pattern) {
    const url = fillPattern(pattern, item);
    const frag = url ? splitFragment(url).fragment : null;
    if (frag) return decodeURIComponent(frag);
  }
  return item.slug ? String(item.slug) : `item-${item.meta?.id ?? ''}`;
}

/** Resolve every field of an object against its field definitions. Unknown keys pass through. */
export function resolveFields(
  fields: Record<string, unknown>,
  defs: FieldDef[],
  lookup: Lookup,
  components: Record<string, ComponentDef> | undefined,
  depth = 2
): Record<string, any> {
  const out: Record<string, any> = { ...fields };
  for (const def of defs) {
    if (def.key in fields) out[def.key] = resolveValue(fields[def.key], def, fields, lookup, components, depth);
  }
  return out;
}

/**
 * Sections beyond the core eight and the showcase set that have a component of their own and so read `fields`:
 * the plan grid and the comparison table.
 */
export const LAYOUT_SECTIONS = ['pricing_table', 'comparison_table'] as const;

/**
 * The id of each section of a page, for in-page links: its `anchor` field, or else its heading as a slug
 * ("Careers" → `careers`). A heading gives no id when another section already has it, or when it would not start
 * with a letter.
 */
export function sectionIds(sections: Array<Pick<SectionView, 'fields'>>): Array<string | undefined> {
  const ok = (v: unknown) => (typeof v === 'string' && /^[A-Za-z][\w-]{0,60}$/.test(v.trim()) ? v.trim() : undefined);
  const ids = sections.map((s) => ok(s.fields.anchor));
  const taken = new Set(ids.filter(Boolean));
  return sections.map((s, i) => {
    if (ids[i]) return ids[i];
    const heading = typeof s.fields.heading === 'string' ? s.fields.heading : '';
    const slug = ok(
      heading
        .normalize('NFKD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
    );
    if (!slug || taken.has(slug)) return undefined;
    taken.add(slug);
    return slug;
  });
}

export function resolveSection(
  section: unknown,
  lookup: Lookup,
  components: Record<string, ComponentDef> | undefined,
  depth = 2
): SectionView {
  const s = (section ?? {}) as { type?: string; fields?: Record<string, unknown> };
  const type = s.type ?? 'unknown';
  const defs = components?.[type]?.fields ?? [];
  const core = (CORE_SECTIONS as readonly string[]).includes(type);
  // Showcase sections (spec 059) follow references one level deeper: a theme night's sample mix, an event's theme.
  const showcase = isShowcaseSection(type);
  const laidOut = (LAYOUT_SECTIONS as readonly string[]).includes(type);
  const fields = resolveFields(s.fields ?? {}, defs, lookup, components, showcase ? Math.max(depth, 2) : depth);
  // Core, showcase and laid-out sections render from `fields`, others from `views`; send only what is used.
  const views = core || laidOut ? [] : describeFields(fields, defs.length ? defs : inferDefs(fields), lookup).filter((v) => v.key !== 'eyebrow' && v.key !== 'caption' && !mapCentreKeys(fields).includes(v.key));
  // A caption belongs under the section's (last) image or gallery; without one it closes the section.
  let caption = !core && typeof fields.caption === 'string' && fields.caption ? (fields.caption as string) : undefined;
  const figure = [...views].reverse().find((v) => v.type === 'image' || v.type === 'gallery');
  if (caption && figure && (figure.type === 'image' || figure.type === 'gallery')) {
    figure.caption = caption;
    caption = undefined;
  }
  const settings = sectionSettings(fields);
  return {
    type,
    core,
    fields: core || showcase || laidOut ? fields : { heading: fields.heading, intro: fields.intro, ...(fields.eyebrow && { eyebrow: fields.eyebrow }), ...(caption && { caption }) },
    views,
    ...(Object.keys(settings).length && { settings }),
  };
}

/** Field definitions guessed from values, for content without a schema. */
export function inferDefs(fields: Record<string, unknown>): FieldDef[] {
  return Object.entries(fields)
    .filter(([k]) => !HIDDEN.has(k) && !k.startsWith('__'))
    .map(([key, v]): FieldDef => {
      if (typeof v === 'number') return { key, type: 'number' };
      if (typeof v === 'boolean') return { key, type: 'boolean' };
      if (typeof v === 'string' && /^<\w/.test(v.trim())) return { key, type: 'wysiwyg' };
      if (typeof v === 'string' && /^https?:\/\/\S+\.(jpe?g|png|webp|gif|svg|avif)$/i.test(v)) return { key, type: 'media' };
      if (typeof v === 'string') return { key, type: v.length > 120 ? 'long_text' : 'short_text' };
      if (Array.isArray(v)) return { key, type: 'short_text', multiple: true };
      return { key, type: 'component' };
    });
}

/**
 * Format a date/time for display. When the string carries an offset (`2027-01-23T18:30:00-05:00`), show that
 * wall-clock time (the venue's own clock), not the visitor's local zone and not a UTC shift of the instant.
 * A bare date or a `Z` / offset-less value is shown in UTC so the printed day does not jump.
 */
export function formatDateTime(value: string, locale: string): string | null {
  const offset = /([+-]\d{2}):?(\d{2})$/.exec(value);
  const hasTime = /T\d{2}:\d{2}/.test(value) && !/T00:00(:00(\.000)?)?(Z|[+-]\d{2}:?\d{2})?$/.test(value);
  if (offset && hasTime) {
    const m = /T(\d{2}):(\d{2})/.exec(value);
    const datePart = value.slice(0, 10);
    if (!m || !/^\d{4}-\d{2}-\d{2}$/.test(datePart)) return null;
    const day = new Intl.DateTimeFormat(locale, { dateStyle: 'long', timeZone: 'UTC' }).format(new Date(`${datePart}T00:00:00Z`));
    const clock = new Intl.DateTimeFormat(locale, { hour: 'numeric', minute: '2-digit', timeZone: 'UTC' }).format(
      new Date(Date.UTC(2000, 0, 1, Number(m[1]), Number(m[2])))
    );
    return `${day} at ${clock}`;
  }
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return null;
  return new Intl.DateTimeFormat(locale, { dateStyle: 'long', timeZone: 'UTC', ...(hasTime && { timeStyle: 'short' }) }).format(d);
}

function formatScalar(def: FieldDef, v: unknown, locale: string, fields?: Record<string, any>): string {
  if (def.type === 'boolean') return v ? 'Yes' : 'No';
  if (def.type === 'number' && typeof v === 'number') {
    // Price next to a currency code: "$110" (or "110 USD" when the code is unknown to Intl)
    if (PRICE_KEY.test(def.key) && fields) {
      const cur = typeof fields.currency === 'string' ? fields.currency : typeof fields.price_currency === 'string' ? fields.price_currency : null;
      if (cur && /^[A-Z]{3}$/.test(cur)) {
        try {
          return new Intl.NumberFormat(locale, { style: 'currency', currency: cur, maximumFractionDigits: Number.isInteger(v) ? 0 : 2 }).format(v);
        } catch {
          return `${new Intl.NumberFormat(locale).format(v)} ${cur}`;
        }
      }
    }
    // A year is not a quantity: "2018", never "2,018"
    if (YEAR_KEY.test(def.key) && Number.isInteger(v) && v >= 1000 && v <= 2999) return String(v);
    return new Intl.NumberFormat(locale).format(v);
  }
  if (def.type === 'date' && typeof v === 'string') return formatDateTime(v, locale) ?? String(v);
  if (typeof v === 'string' && ENUM_LABELS[v]) return ENUM_LABELS[v]!;
  if (def.type === 'dropdown' && typeof v === 'string') return humanize(v);
  return String(v);
}

/** Editorial switches (a featured or pinned flag): they decide where an item appears, they aren't facts about it. */
export const INTERNAL_FLAG_KEYS = new Set(['featured', 'is_featured', 'highlighted', 'pinned', 'sticky', 'hidden', 'draft', 'published', 'show_in_menu', 'priority']);

/** A number under one of these keys is a year. */
const YEAR_KEY = /(^|_)(year|since|founded|established|joined|opened|vintage)(_|$)/i;
/** A number under one of these keys is an amount of money, shown in the item's currency. */
const PRICE_KEY = /(^|_)price(_|$)/;
/** How a form is set up (its placeholder, its button's text): settings of a component, not facts for a reader. */
const FORM_SETTING_KEY = /^(placeholder|.+_placeholder|button_label|submit_label)$/;
const sentence = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

const UNIT_SUFFIX = /_(days|nights|hours|minutes|weeks|months|years|km|miles|kg|people|guests)$/;

/** Latitude and longitude of an item, as one "Location" link (not a map section's centre, which sits beside a zoom). */
function locationView(fields: Record<string, any>): FieldView | null {
  const lat = Number(fields.latitude);
  const lon = Number(fields.longitude);
  if (fields.zoom !== undefined || fields.latitude == null || fields.longitude == null || !Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  const text = `${Math.abs(lat).toFixed(2)}° ${lat < 0 ? 'S' : 'N'}, ${Math.abs(lon).toFixed(2)}° ${lon < 0 ? 'W' : 'E'}`;
  return { type: 'link', key: 'location', label: 'Location', href: `https://www.openstreetmap.org/?mlat=${lat}&mlon=${lon}#map=9/${lat}/${lon}`, text };
}

/**
 * Describe resolved fields for the generic renderer. Alt-text fields are folded
 * into their images, button labels into their links, and plumbing (slug,
 * sort order) is left out.
 */
export function describeFields(fields: Record<string, any>, defs: FieldDef[], lookup: Pick<Lookup, 'locale' | 'defaultLocale' | 'locales' | 'media'>): FieldView[] {
  const views: FieldView[] = [];
  const keys = new Set(defs.map((d) => d.key));
  const location = locationView(fields);
  const hasPrice = Object.entries(fields).some(([k, x]) => typeof x === 'number' && PRICE_KEY.test(k));
  const text = (k: string) => (typeof fields[k] === 'string' && fields[k].trim() ? (fields[k] as string).trim() : null);
  for (const def of defs) {
    const { key } = def;
    const v = fields[key];
    if (HIDDEN.has(key) || v == null || v === '' || (Array.isArray(v) && v.length === 0) || isSetting(key, v)) continue;
    if (INTERNAL_FLAG_KEYS.has(key) && typeof v === 'boolean') continue;
    // Currency rides with the price; schema.org status/mode/availability become human text or are folded into badges.
    if (key === 'currency' || key === 'price_currency') {
      if (hasPrice) continue;
    }
    // Internal authoring labels (billing note, annual discount label, tagline, category) are not facts for visitors.
    if (key === 'billing_note' || key === 'annual_discount_label' || key === 'tagline') continue;
    if (location && (key === 'latitude' || key === 'longitude')) {
      if (key === 'latitude') views.push(location);
      continue;
    }
    if (typeof v === 'number' && UNIT_SUFFIX.test(key)) {
      // "ideal_length_days: 8" reads "Ideal length: 8 days"
      const unit = key.match(UNIT_SUFFIX)![1]!;
      const base = humanize(key.replace(UNIT_SUFFIX, ''));
      views.push({ type: 'text', key, label: base, text: `${new Intl.NumberFormat(lookup.locale).format(v)} ${v === 1 ? unit.replace(/s$/, '') : unit}` });
      continue;
    }
    if (key === 'capacity' && typeof v === 'number') {
      views.push({ type: 'text', key, label: 'Capacity', text: `${new Intl.NumberFormat(lookup.locale).format(v)} ${v === 1 ? 'seat' : 'seats'}` });
      continue;
    }
    // "<x>_alt" belongs to the media field "<x>"; "<x>_label" to the link "<x>_url".
    if (/_alt$/.test(key) || key === 'alt') continue;
    if (/_label$/.test(key) && keys.has(key.replace(/_label$/, '_url'))) continue;
    if (FORM_SETTING_KEY.test(key) && typeof v === 'string') continue;
    // "<x>_role" is said with the person it describes: "Renata Oduya, Clinic operations manager"
    if (/_role$/.test(key) && typeof v === 'string') {
      const stem = key.replace(/_role$/, '');
      if ([`${stem}_person`, `${stem}_name`, `${stem}_by`, `${stem}_author`].some((k) => text(k))) continue;
    }
    const role = /_(person|name|by|author)$/.test(key) && typeof v === 'string' ? text(key.replace(/_(person|name|by|author)$/, '_role')) : null;
    if (role) {
      views.push({ type: 'text', key, label: label(def), text: `${v}, ${role}` });
      continue;
    }
    // "<x>_label" names the figure in "<x>_metric" or "<x>_value": one fact, "Fewer short-staffed shifts: 41%"
    if (/_label$/.test(key) && typeof v === 'string' && [key.replace(/_label$/, '_metric'), key.replace(/_label$/, '_value')].some((k) => fields[k] != null && fields[k] !== '')) continue;
    const named = /_(metric|value)$/.test(key) && (typeof v === 'string' || typeof v === 'number') ? text(key.replace(/_(metric|value)$/, '_label')) : null;
    if (named) {
      views.push({ type: 'text', key, label: sentence(named), text: formatScalar(def, v, lookup.locale, fields) });
      continue;
    }
    // Location name + address → one "Location" fact (or just the address when there is no name).
    if (key === 'location_name' || key === 'location_address') {
      if (key === 'location_name' || (key === 'location_address' && !fields.location_name)) {
        const name = typeof fields.location_name === 'string' ? fields.location_name : '';
        const address = typeof fields.location_address === 'string' ? fields.location_address : '';
        const text = [name, address].filter(Boolean).join(' · ');
        if (text) views.push({ type: 'text', key: 'location', label: 'Location', text });
      }
      continue;
    }
    const l =
      key === 'price' || key === 'price_per_person'
        ? 'Price'
        : key === 'start_date'
          ? 'Starts'
          : key === 'end_date'
            ? 'Ends'
            : key === 'event_status'
              ? 'Status'
              : key === 'attendance_mode'
                ? 'Attendance'
                : key === 'availability'
                  ? 'Availability'
                  : label(def);
    // Skip "Scheduled" / "In person" when they are the boring defaults and the page already has richer facts.
    if (key === 'event_status' && v === 'EventScheduled') continue;
    if (key === 'attendance_mode' && v === 'OfflineEventAttendanceMode') continue;
    switch (def.type) {
      case 'wysiwyg':
        views.push({ type: 'html', key, label: l, html: sanitizeCmsHtml(String(v)) });
        break;
      case 'long_text':
        views.push({ type: 'paragraph', key, label: l, text: String(v) });
        break;
      case 'media': {
        // Video, audio and downloads are links, not images.
        const url = (x: unknown) => (typeof x === 'string' ? x : x && typeof x === 'object' ? (x as Img).src : undefined);
        const first = url(Array.isArray(v) ? v[0] : v);
        if (first && mediaKind(first) !== 'image') {
          for (const [i, x] of (Array.isArray(v) ? v : [v]).entries()) {
            const href = url(x);
            if (href) views.push({ type: 'link', key: i ? `${key}_${i}` : key, label: l, href, text: l });
          }
          break;
        }
        if (Array.isArray(v)) {
          const images = imgList(v, fields, key, lookup);
          const logos = /logo/i.test(key);
          const title = galleryTitle(fields) ?? l;
          views.push({ type: 'gallery', key, label: l, images, ...(logos ? { logos: true } : { captions: images.map((img, i) => galleryCaption(img.alt, title, i, images.length)) }) });
        }
        else views.push({ type: 'image', key, label: l, image: typeof v === 'string' ? toImg(v, altFor(fields, key), lookup)! : v });
        break;
      }
      case 'reference': {
        const list = (Array.isArray(v) ? v : [v]).filter((x) => x && typeof x === 'object' && x.__card);
        if (list.length) views.push({ type: 'cards', key, label: l, cards: list.map((x: Resolved) => x.__card!) });
        break;
      }
      case 'repeater': {
        const sub = def.fields ?? [];
        const ordered = /step|day|stage|phase/.test(key);
        // A row's short title/name/heading is its heading line, not a "Title" fact
        const titleKey = ['title', 'name', 'heading'].find((k) => sub.some((d) => d.key === k && d.type === 'short_text'));
        const rows = (v as any[]).map((row) => row ?? {});
        const titles = rows.map((row) => (titleKey && typeof row[titleKey] === 'string' && row[titleKey].trim() ? (row[titleKey] as string) : null));
        const items = rows.map((row, i) => describeFields(row, titles[i] ? sub.filter((d) => d.key !== titleKey) : sub, lookup));
        views.push({ type: 'list', key, label: l, ordered, items, ...(titles.some(Boolean) && { titles }) });
        break;
      }
      case 'component':
        views.push({ type: 'group', key, label: l, fields: describeFields(v, def.fields ?? inferDefs(v), lookup) });
        break;
      case 'component_picker':
        views.push({ type: 'sections', key, label: l, sections: v as SectionView[] });
        break;
      default: {
        if (Array.isArray(v)) {
          views.push({ type: 'tags', key, label: l, items: v.map((x) => formatScalar(def, x, lookup.locale, fields)) });
        } else if (typeof v === 'string' && isUrlKey(key)) {
          const href = safeUrl(localizeHref(v, lookup.locale, lookup.defaultLocale, lookup.locales));
          if (!href) break;
          const labelKey = key.replace(/_url$/, '_label');
          // Without a "<x>_label", the link says what it is for, not the field's name: "Tickets URL" → "Tickets"
          const text = typeof fields[labelKey] === 'string' && fields[labelKey] ? fields[labelKey] : l.replace(/\s+(url|link)$/i, '') || l;
          views.push({ type: 'link', key, label: l, href, text });
        } else if (typeof v === 'object') {
          views.push({ type: 'group', key, label: l, fields: describeFields(v, inferDefs(v), lookup) });
        } else {
          views.push({ type: 'text', key, label: l, text: formatScalar(def, v, lookup.locale, fields) });
        }
      }
    }
  }
  return views;
}

/** The main schema.org node of a resolved seo block (its @id ends in "#main"). */
export function mainNode(seo: { json_ld?: Array<Record<string, unknown>> | null } | undefined): Record<string, unknown> | undefined {
  return seo?.json_ld?.find((n) => typeof n['@id'] === 'string' && (n['@id'] as string).endsWith('#main'));
}

/** A page's title: the main JSON-LD node's name, then common title fields, then the slug. */
export function pageTitle(page: { slug?: string; fields?: Record<string, unknown>; seo?: any; name?: string; title?: string }): string {
  const node = mainNode(page.seo);
  const fromNode = node?.name ?? node?.headline;
  if (typeof fromNode === 'string' && fromNode) return fromNode;
  if (page.title) return page.title;
  if (page.name) return page.name;
  const f = page.fields ?? {};
  for (const k of ['title', 'name', 'headline']) if (typeof f[k] === 'string' && f[k]) return f[k] as string;
  return page.slug === 'home' ? 'Home' : humanize(page.slug ?? '');
}

/** Pull a nested value with a dotted path (re-exported for templates). */
export { getPath };
