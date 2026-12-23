/**
 * Schema-driven view models. Framework-neutral: both starters render these.
 *
 * Read keys can't see page type or collection schemas, so field types are inferred from
 * values, following the value shapes of the field types (see samples/README.md):
 * media → image URL, wysiwyg → HTML, date → ISO string, reference → numeric item id,
 * "/v2/pages/<type>/<slug>/" or an expanded { slug, fields }, repeater → list of objects,
 * component → object, component_picker → list of { type, fields }.
 */
import { defaultLocaleOnly, isInternalHref, localizePath, normalizePath, parsePageRef, toLocalPath } from './paths';
import {
  fieldsImage,
  fieldsSummary,
  fieldsTitle,
  findItem,
  findPage,
  humanize,
  isImageUrl,
  itemFields,
  itemSeo,
  stripHtml,
  type SiteIndex,
} from './site-index';
import { motionSectionView, type MotionSectionView } from './motion';
import { galleryCaption } from './lightbox';
import { socialLinks, type SocialLink } from './social';
import { sanitizeCmsHtml } from './html';
import { safeUrl } from './urls';

export type Img = { src: string; alt: string; width?: number; height?: number };
export type Link = { href: string; label: string };
/** `fit`: show the image whole in a bounded box (an icon in a square, a logo at a fixed height) instead of cropping it. */
export type Card = { title: string; href: string | null; summary: string | null; image: Img | null; anchor?: string | null; fit?: ImageFit };
export type ImageFit = 'icon' | 'logo';

type Base = { key: string; label: string };
export type FieldView =
  | (Base & { kind: 'text'; text: string })
  | (Base & { kind: 'html'; html: string })
  | (Base & { kind: 'image'; image: Img; caption?: string })
  /** `captions`: one per image, never empty (`galleryCaption`); `logos`: a logo grid, never enlarged. */
  | (Base & { kind: 'gallery'; images: Img[]; captions: string[]; caption?: string; logos?: boolean })
  | (Base & { kind: 'number'; text: string })
  | (Base & { kind: 'boolean'; value: boolean })
  | (Base & { kind: 'date'; iso: string; text: string })
  | (Base & { kind: 'link'; link: Link })
  | (Base & { kind: 'list'; items: string[] })
  | (Base & { kind: 'cards'; cards: Card[] })
  | (Base & { kind: 'repeater'; ordered: boolean; items: RepeaterItem[] })
  | (Base & { kind: 'group'; fields: FieldView[] })
  | (Base & { kind: 'sections'; sections: SectionView[] });

export type RepeaterItem = { title: string | null; text: string | null; html: string | null; image: Img | null; fields: FieldView[] };

/** A section; `demoNotice` is set on demo sites when it shows products, prices, menus, bookings or plans. */
export type SectionView = (SectionBase | MotionSectionView) & { demoNotice?: boolean };
type SectionBase =
  | { type: 'rich_text'; heading: string | null; html: string; extra: FieldView[] }
  | { type: 'feature_grid'; heading: string | null; intro: string | null; columns: number; items: Array<{ icon: Img | null; title: string; text: string | null; href: string | null }>; extra: FieldView[] }
  | { type: 'image_text'; heading: string | null; html: string | null; image: Img | null; position: 'left' | 'right'; cta: Link | null; extra: FieldView[] }
  | { type: 'gallery'; heading: string | null; images: Img[]; captions: string[]; caption: string | null; extra: FieldView[] }
  | { type: 'stats'; heading: string | null; items: Array<{ value: string; label: string }>; extra: FieldView[] }
  | { type: 'quote'; quote: string; attribution: string | null; role: string | null; image: Img | null; extra: FieldView[] }
  | { type: 'cta_banner'; heading: string | null; text: string | null; button: Link | null; background: string; extra: FieldView[] }
  | { type: 'faq_list'; heading: string | null; intro: string | null; faqs: Faq[]; extra: FieldView[] }
  /** The site's social profiles, or the section's own list (spec 062). `anchor` is a safe element id. */
  | { type: 'social_links'; heading: string | null; intro: string | null; anchor: string | null; links: SocialLink[] }
  | {
      type: 'generic';
      component: string;
      eyebrow: string | null;
      heading: string | null;
      intro: string | null;
      cta: Link | null;
      fields: FieldView[];
      /** A caption with no image to sit under. */
      caption: string | null;
      /** Presentation settings (columns, layout, …) for `data-*` attributes; never shown as content. */
      settings: Record<string, string>;
    };

export type Faq = { id: string; question: string; html: string; topic: string | null };

export const CORE_SECTIONS = ['rich_text', 'feature_grid', 'image_text', 'gallery', 'stats', 'quote', 'cta_banner', 'faq_list'] as const;

export interface RenderContext {
  index: SiteIndex;
  locale: string;
}

const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v : null);
const isHtml = (s: string) => /<\/?[a-z][a-z0-9]*[\s>/]/i.test(s);
const ISO_DATE = /^\d{4}-\d{2}-\d{2}(T[\d:.]+(Z|[+-]\d{2}:?\d{2})?)?$/;
const NUMERIC_KEY =
  /(price|count|minutes|hours|days|grams|_c$|_m$|_km$|km|year|weeks|rating|limit|sites|size|^number$|capacity|latitude|longitude|servings|order|altitude|seconds|distance|total|max|min|percent|duration|seat|amount|quantity|weight|height|width|length|level|value)/i;
const SKIP_KEYS = new Set(['slug', 'sort_order', 'seo', 'seo_fields', 'meta']);

/**
 * Internal / CMS-only fields that must never reach a visitor page: fallbacks for maps, billing copy keys,
 * availability enums meant for machines, and other editor scaffolding.
 */
export const INTERNAL_CONTENT_KEYS = new Set([
  'fallback_image',
  'fallback_image_alt',
  'billing_note',
  'annual_discount_label',
  'timezone',
  'time_zone',
  'event_timezone',
  'schema_type',
  'offers',
  // the value a colour or size sends to the shop's variant picker
  'option_value',
]);

/** Settings of a form a section stands for (its input's placeholder): never text on the page. */
const FORM_SETTING_KEY = /(^|_)placeholder$/i;
/** A button's label is the text of its link (`<x>_url`); without one there is nothing to press. */
const BUTTON_LABEL_KEY = /^(button|cta|submit|link)_label$/i;
/** A colour code (a swatch for a picker) is for the stylesheet, not for reading. */
const HEX_COLOUR = /^#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i;
/** A picture under one of these keys needs no heading that names its field. */
const PLAIN_IMAGE_KEY = /^(?:(?:hero|cover|featured|main)_)?(?:image|photo|picture)$/i;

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

const imageFit = (src: string, fields: Record<string, unknown>): ImageFit | undefined =>
  fields.logo === src ? 'logo' : fields.icon === src || /\.svg(\?|#|$)/i.test(src) ? 'icon' : undefined;

/** The alt texts of a gallery: its `<key>_alt` list, index by index ('' where missing). */
export function altList(fields: Record<string, unknown>, key: string): string[] {
  const list = fields[`${key}_alt`];
  return Array.isArray(list) ? list.map((a) => (typeof a === 'string' ? a.trim() : '')) : [];
}

/** A gallery's images (alt texts from `<key>_alt`) and their captions; `title` names the photos without one. */
function galleryImages(ctx: RenderContext, srcs: string[], alts: string[], title: string | null, fallbackAlt = ''): { images: Img[]; captions: string[] } {
  const images = srcs.map((src, i) => img(ctx, src, alts[i] || fallbackAlt));
  return { images, captions: srcs.map((_, i) => galleryCaption(alts[i], title, i, srcs.length)) };
}

/** Image with known dimensions from the media library. Refuses unsafe src URLs. */
export function img(ctx: RenderContext, src: string, alt: unknown): Img {
  const safe = safeUrl(src) ?? (isImageUrl(src) ? src : '');
  const dims = safe ? ctx.index.media[safe] : undefined;
  return { src: safe, alt: typeof alt === 'string' ? alt : '', ...(dims && { width: dims.width, height: dims.height }) };
}

/**
 * Local href for content links: internal paths get the locale prefix for non-default locales (including when the
 * page falls back to the default-locale content), except the pages that exist in the default locale only
 * (`defaultLocaleOnly`), and every URL passes through `safeUrl`.
 */
export function href(ctx: RenderContext, raw: string): string {
  const { index, locale } = ctx;
  const local = toLocalPath(raw, index.baseUrl) ?? raw;
  const safe = safeUrl(local);
  if (!safe) return '#';
  if (!isInternalHref(safe) || locale === index.defaultLocale) return safe;
  // The site's own pages and the shop exist in the default locale only
  if (defaultLocaleOnly(safe, !!index.commerce)) return safe;
  // Keep the visitor in the chosen locale: untranslated pages still render under the prefix (routing falls back).
  return localizePath(safe, locale, index.defaultLocale);
}

/** Sanitize CMS HTML once when building the view model (server). */
export function cmsHtml(value: string): string {
  return sanitizeCmsHtml(value);
}

/**
 * Format a date or date-time. Date-only values (`YYYY-MM-DD`) and values without a zone stay as calendar dates in
 * UTC so they are not shifted. Values with an offset or `Z` use `timeZone` when given (an event's own zone), else the
 * locale's local zone — never "UTC shown as if local".
 */
export function formatDate(iso: string, locale: string, timeZone?: string | null): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const dateOnly = /^\d{4}-\d{2}-\d{2}$/.test(iso);
  const hasZone = /(Z|[+-]\d{2}:?\d{2})$/.test(iso);
  if (dateOnly || !hasZone) {
    return new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeZone: 'UTC' }).format(d);
  }
  const opts: Intl.DateTimeFormatOptions = { dateStyle: 'medium', timeStyle: 'short' };
  if (timeZone) opts.timeZone = timeZone;
  return new Intl.DateTimeFormat(locale, opts).format(d);
}

/** Keys that hold a calendar year: "2025", never "2,025". */
const YEAR_KEY = /(^|_)(year|since|founded|established|joined|opened|vintage)(_|$)/i;

function formatNumber(key: string, n: number, fields: Record<string, unknown>, locale: string): string {
  if (Number.isInteger(n) && n >= 1000 && n <= 2999 && YEAR_KEY.test(key)) return String(n);
  if (/price/i.test(key)) {
    const currency = str(fields.currency) ?? 'USD';
    try {
      return new Intl.NumberFormat(locale, { style: 'currency', currency, maximumFractionDigits: n % 1 ? 2 : 0 }).format(n);
    } catch {
      /* unknown currency code */
    }
  }
  return new Intl.NumberFormat(locale).format(n);
}

/** A card for a collection item. */
export function itemCard(ctx: RenderContext, item: Record<string, unknown>): Card {
  const fields = itemFields(item);
  const image = fieldsImage(fields);
  const url = toLocalPath(itemSeo(item)?.url ?? null, ctx.index.baseUrl);
  const hash = url?.includes('#') ? url.split('#')[1]! : null;
  return {
    title: fieldsTitle(fields, 'Untitled'),
    href: url ? href(ctx, url) : null,
    summary: fieldsSummary(fields),
    image: image ? img(ctx, image.src, image.alt) : null,
    anchor: hash,
    ...(image && imageFit(image.src, fields) && { fit: imageFit(image.src, fields) }),
  };
}

/** A card for a page in the index. */
export function pageCard(ctx: RenderContext, type: string | null, slug: string, fields?: Record<string, unknown>): Card | null {
  const entry = type ? findPage(ctx.index, type, slug) : ctx.index.pages.find((p) => p.slug === slug) ?? null;
  const f = entry?.fields ?? fields;
  if (!entry && !f) return null;
  const image = entry?.image ? { src: entry.image, alt: entry.imageAlt ?? '' } : f ? fieldsImage(f) : null;
  return {
    title: entry?.title ?? fieldsTitle(f ?? {}, humanize(slug)),
    href: entry?.path ? href(ctx, entry.path) : null,
    summary: entry?.summary ?? (f ? fieldsSummary(f) : null),
    image: image ? img(ctx, image.src, image.alt) : null,
    ...(image && imageFit(image.src, f ?? {}) && { fit: imageFit(image.src, f ?? {}) }),
  };
}

/** Resolve reference values (numeric item ids, page refs, expanded pages) to cards. */
export function refCards(ctx: RenderContext, values: unknown[]): Card[] {
  const cards: Card[] = [];
  for (const v of values) {
    if (typeof v === 'number') {
      const found = findItem(ctx.index, v);
      if (found) cards.push(itemCard(ctx, found.item as Record<string, unknown>));
    } else if (typeof v === 'string') {
      const ref = parsePageRef(v);
      const card = ref && pageCard(ctx, ref.type, ref.slug);
      if (card) cards.push(card);
    } else if (isItemObject(v)) {
      // A collection item the API already expanded (levels >= 2)
      const item = v as { meta: { id: number } } & Record<string, unknown>;
      const found = findItem(ctx.index, item.meta.id);
      cards.push(itemCard(ctx, (found?.item as Record<string, unknown>) ?? item));
    } else if (v && typeof v === 'object' && 'slug' in v && 'fields' in v) {
      const p = v as { slug: string; page_type?: string; fields: Record<string, unknown> };
      const card = pageCard(ctx, p.page_type ?? null, p.slug, p.fields);
      if (card) cards.push(card);
    }
  }
  return cards;
}

const isPageObject = (v: unknown) => !!v && typeof v === 'object' && !Array.isArray(v) && 'slug' in v && 'fields' in v;
/** An expanded collection item: { meta: { id }, ...fields } */
const isItemObject = (v: unknown) =>
  !!v && typeof v === 'object' && !Array.isArray(v) && typeof (v as { meta?: { id?: unknown } }).meta?.id === 'number';
const isReference = (v: unknown) => isPageObject(v) || isItemObject(v);
/**
 * True when a field key names one of the site's collections (`products`, `product`, `related_product`). The delivery
 * API leaves the id in place when a reference's target is deleted or restricted, and there is no schema here to tell
 * that id from a number field, so the key decides: under such a key a number that resolves to no item is a dead
 * reference and is not shown.
 */
function namesCollection(index: SiteIndex, key: string): boolean {
  const k = key.toLowerCase();
  return index.collections.some((c) => {
    const name = c.key.toLowerCase().replace(/-/g, '_');
    const singular = name.replace(/ies$/, 'y').replace(/s$/, '');
    return [name, singular].some((n) => n.length > 1 && (k === n || k.endsWith(`_${n}`)));
  });
}
/** A section with nothing to show (its main field was retired from the model) is left out of the page. */
function sectionHasContent(s: SectionView): boolean {
  if (s.type === 'quote') return !!s.quote.trim();
  if (s.type === 'rich_text') return !!(s.heading || s.html.trim() || s.extra.length);
  return true;
}
const isSectionObject = (v: unknown) => !!v && typeof v === 'object' && 'type' in v && 'fields' in v && typeof (v as { type: unknown }).type === 'string';

/** Describe one field value. Returns null for empty values. */
export function describeField(ctx: RenderContext, key: string, value: unknown, fields: Record<string, unknown>, owner?: string | null): FieldView | null {
  const label = humanize(key);
  const base = { key, label };
  if (value === null || value === undefined || value === '') return null;

  if (typeof value === 'boolean') return { ...base, kind: 'boolean', value };

  if (typeof value === 'number') {
    const m = measure(key, value, ctx.locale);
    if (m) return { key, label: m.label, kind: 'number', text: m.text };
  }

  if (typeof value === 'number' && UNIT_SUFFIX.test(key)) {
    // "ideal_length_days: 8" reads "Ideal length: 8 days"
    const unit = key.match(UNIT_SUFFIX)![1]!;
    const n = new Intl.NumberFormat(ctx.locale).format(value);
    return { key, label: humanize(key.replace(UNIT_SUFFIX, '')), kind: 'number', text: `${n} ${value === 1 ? unit.replace(/s$/, '') : unit}` };
  }

  if (typeof value === 'number') {
    if (!NUMERIC_KEY.test(key)) {
      const cards = refCards(ctx, [value]);
      if (cards.length) return { ...base, kind: 'cards', cards };
      if (namesCollection(ctx.index, key)) return null;
    }
    return { ...base, kind: 'number', text: formatNumber(key, value, fields, ctx.locale) };
  }

  if (typeof value === 'string') {
    if (isImageUrl(value as unknown)) return { ...base, label: PLAIN_IMAGE_KEY.test(key) ? '' : label, kind: 'image', image: img(ctx, value, fields[`${key}_alt`]) };
    if (HEX_COLOUR.test(value)) return null;
    if (parsePageRef(value)) {
      const cards = refCards(ctx, [value]);
      return cards.length ? { ...base, kind: 'cards', cards } : null;
    }
    if (isHtml(value)) {
      // Body-like HTML: no redundant "Description" heading (the prose is the content).
      const bare = /^(description|body|content|html|answer)$/i.test(key);
      return { ...base, label: bare ? '' : label, kind: 'html', html: cmsHtml(value) };
    }
    if (ISO_DATE.test(value)) {
      const tz = str(fields.timezone) ?? str(fields.time_zone) ?? str(fields.event_timezone);
      return { ...base, kind: 'date', iso: value, text: formatDate(value, ctx.locale, tz) };
    }
    if (/(^|_)url$|website|link$/i.test(key) || /^(https?:\/\/|mailto:|tel:)/.test(value)) {
      const labelKey = key.replace(/_url$/, '_label');
      const text = labelKey !== key ? str(fields[labelKey]) : null;
      const safe = href(ctx, value);
      if (safe === '#') return null;
      return { ...base, kind: 'link', link: { href: safe, label: text ?? value.replace(/^https?:\/\//, '') } };
    }
    // Machine-only schema.org / availability enums: never show as visitor text
    if (isMachineEnum(key, value)) return null;
    return { ...base, kind: 'text', text: choiceLabel(key, value) };
  }

  if (Array.isArray(value)) {
    const items = value.filter((v) => v !== null && v !== undefined && v !== '');
    if (!items.length) return null;
    if (items.every(isImageUrl)) {
      const logos = /logo/i.test(key);
      const g = galleryImages(ctx, items as string[], altList(fields, key), owner || fieldsTitle(fields) || label);
      return { ...base, kind: 'gallery', ...g, ...(logos && { logos }) };
    }
    if (items.every((v) => typeof v === 'number')) {
      const cards = refCards(ctx, items);
      if (cards.length) return { ...base, kind: 'cards', cards };
      if (!NUMERIC_KEY.test(key) && namesCollection(ctx.index, key)) return null;
      return { ...base, kind: 'list', items: items.map((n) => formatNumber(key, n as number, fields, ctx.locale)) };
    }
    if (items.every((v) => typeof v === 'string')) {
      if (items.every((v) => parsePageRef(v))) {
        const cards = refCards(ctx, items);
        return cards.length ? { ...base, kind: 'cards', cards } : null;
      }
      return { ...base, kind: 'list', items: items as string[] };
    }
    if (items.every(isSectionObject)) {
      const sections = items.map((s, i) => sectionView(ctx, s as { type: string; fields: Record<string, unknown> }, i + 1)).filter(sectionHasContent);
      return sections.length ? { ...base, kind: 'sections', sections } : null;
    }
    if (items.some(isReference)) {
      // A partly expanded list: the API leaves the raw id where a target is deleted or restricted. Show the rest.
      const cards = refCards(ctx, items.filter(isReference));
      return cards.length ? { ...base, kind: 'cards', cards } : null;
    }
    if (items.every((v) => typeof v === 'object')) {
      return { ...base, kind: 'repeater', ordered: /steps|days|process/i.test(key), items: items.map((o) => repeaterItem(ctx, o as Record<string, unknown>)) };
    }
    const plain = items.filter((v) => typeof v === 'string' || typeof v === 'number').map(String);
    return plain.length ? { ...base, kind: 'list', items: plain } : null;
  }

  if (typeof value === 'object') {
    if (isPageObject(value) || isItemObject(value)) {
      const cards = refCards(ctx, [value]);
      return cards.length ? { ...base, kind: 'cards', cards } : null;
    }
    const nested = describeFields(ctx, value as Record<string, unknown>, [], owner);
    return nested.length ? { ...base, kind: 'group', fields: nested } : null;
  }
  return { ...base, kind: 'text', text: String(value) };
}

/** Editorial switches (a featured or pinned flag): they decide where an item appears, they aren't facts about it. */
export const INTERNAL_FLAG_KEYS = new Set(['featured', 'is_featured', 'pinned', 'sticky', 'hidden', 'draft', 'published', 'show_in_menu', 'priority']);

/** Keys that hold identifiers, codes or addresses: their values are shown exactly as stored. */
const LITERAL_KEY = /(^|_)(slug|sku|id|code|handle|email|key|ref|token|username|hex|color|colour)$/i;

/** schema.org / Offer availability and event status tokens editors sometimes store as bare enums. */
const SCHEMA_ENUM: Record<string, string> = {
  InStock: 'In stock',
  OutOfStock: 'Out of stock',
  LimitedAvailability: 'Limited availability',
  PreOrder: 'Pre-order',
  BackOrder: 'Back order',
  Discontinued: 'Discontinued',
  SoldOut: 'Sold out',
  OnlineOnly: 'Online only',
  InStoreOnly: 'In store only',
  EventScheduled: 'Scheduled',
  EventCancelled: 'Cancelled',
  EventPostponed: 'Postponed',
  EventRescheduled: 'Rescheduled',
  EventMovedOnline: 'Moved online',
  OfflineEventAttendanceMode: 'In person',
  OnlineEventAttendanceMode: 'Online',
  MixedEventAttendanceMode: 'In person and online',
};

/** Keys whose value is one of a fixed set of kinds. */
const ENUM_KEY = /(^|_)(type|unit|kind|mode|status|level|interval|period)$/i;

const MACHINE_ENUM_KEY = /(^|_)(availability|event_status|attendance_mode|offer_availability|schema)$/i;

/**
 * True when a string is a machine-only value that should not appear as a visitor-facing fact
 * (schema.org URLs, or enums under availability / event_status / attendance_mode keys — those keys
 * are for machines; the same tokens under a human "status" label are humanized by `choiceLabel`).
 */
export function isMachineEnum(key: string, value: string): boolean {
  if (/^https?:\/\/schema\.org\//i.test(value)) return true;
  if (MACHINE_ENUM_KEY.test(key) && (SCHEMA_ENUM[value] || /^[A-Z][A-Za-z]+$/.test(value))) return true;
  return false;
}

/** "north-america" → "North America"; schema.org enums → plain words. */
export function choiceLabel(key: string, value: string): string {
  const fromSchema = SCHEMA_ENUM[value] ?? (value.startsWith('https://schema.org/') ? SCHEMA_ENUM[value.slice('https://schema.org/'.length)] : undefined);
  if (fromSchema) return fromSchema;
  // Machine constants: FULL_TIME reads "Full time"; one word only under a key that names a kind (a unit, a type),
  // so codes such as USD stay as they are
  if (!LITERAL_KEY.test(key) && (/^[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+$/.test(value) || (/^[A-Z]{3,}$/.test(value) && ENUM_KEY.test(key)))) {
    const words = value.toLowerCase().replace(/_/g, ' ');
    return words.charAt(0).toUpperCase() + words.slice(1);
  }
  if (LITERAL_KEY.test(key) || value.length > 40 || !/^[a-z][a-z0-9]*(?:[-_][a-z0-9]+)*$/.test(value)) return value;
  // PascalCase enums without separators (InStock) — humanize by inserting spaces
  if (/^[A-Z][a-z]+(?:[A-Z][a-z]+)+$/.test(value) && SCHEMA_ENUM[value]) return SCHEMA_ENUM[value]!;
  if (/^[A-Z][a-z]+(?:[A-Z][a-z]+)+$/.test(value)) {
    return value.replace(/([a-z])([A-Z])/g, '$1 $2');
  }
  return value.split(/[-_]/).map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');
}

const UNIT_SUFFIX = /_(days|nights|hours|minutes|weeks|months|years|km|miles|kg|people|guests)$/;

/** "1 min 30 s" from 90 seconds. */
function duration(seconds: number): string {
  if (seconds < 60 || !Number.isInteger(seconds)) return `${seconds} s`;
  const min = Math.floor(seconds / 60);
  const s = seconds % 60;
  return s ? `${min} min ${s} s` : `${min} min`;
}

/**
 * A number whose key says what it measures: `water_temp_c: 94` reads "Water temperature: 94 °C", `coffee_grams: 20`
 * "Coffee: 20 g", `seconds: 90` "Time: 1 min 30 s". Null for any other key.
 */
function measure(key: string, value: number, locale: string): { label: string; text: string } | null {
  const n = () => new Intl.NumberFormat(locale).format(value);
  const temp = /^(.*?)_?temp(?:erature)?_(c|f)$/i.exec(key);
  if (temp) return { label: humanize(`${temp[1]} temperature`), text: `${n()} °${temp[2]!.toUpperCase()}` };
  const time = /^(?:(.+)_)?(?:seconds|secs)$/i.exec(key);
  if (time) return { label: time[1] ? humanize(time[1]) : 'Time', text: duration(value) };
  const unit = /^(.+)_(grams|g|ml|mm|cm)$/i.exec(key);
  if (unit) return { label: humanize(unit[1]!), text: `${n()} ${unit[2]!.toLowerCase() === 'grams' ? 'g' : unit[2]!.toLowerCase()}` };
  return null;
}

/** Latitude and longitude of an item (not a map section's centre, which sits beside a zoom). */
function locationView(fields: Record<string, unknown>): FieldView | null {
  const lat = Number(fields.latitude);
  const lon = Number(fields.longitude);
  if (fields.zoom !== undefined || fields.latitude === undefined || fields.longitude === undefined || !Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  const label = `${Math.abs(lat).toFixed(2)}° ${lat < 0 ? 'S' : 'N'}, ${Math.abs(lon).toFixed(2)}° ${lon < 0 ? 'W' : 'E'}`;
  return { key: 'location', label: 'Location', kind: 'link', link: { href: `https://www.openstreetmap.org/?mlat=${lat}&mlon=${lon}#map=9/${lat}/${lon}`, label } };
}

/** Prefer body/description prose before galleries and related cards so guides read in order. */
function fieldOrder(a: FieldView, b: FieldView): number {
  const rank = (f: FieldView) =>
    f.kind === 'html' && /^(description|body|content)$/i.test(f.key) ? 0
    : f.kind === 'html' || f.kind === 'text' ? 1
    : f.kind === 'date' || f.kind === 'number' || f.kind === 'boolean' || f.kind === 'link' ? 2
    : f.kind === 'image' || f.kind === 'gallery' ? 3
    : f.kind === 'cards' || f.kind === 'list' || f.kind === 'repeater' ? 4
    : 5;
  return rank(a) - rank(b);
}

/** Describe every field of an object, skipping alt texts, slugs and the given keys. */
export function describeFields(ctx: RenderContext, fields: Record<string, unknown>, skip: Iterable<string> = [], owner?: string | null): FieldView[] {
  const skipped = new Set(skip);
  const out: FieldView[] = [];
  const location = locationView(fields);
  for (const [key, value] of Object.entries(fields)) {
    if (skipped.has(key) || SKIP_KEYS.has(key) || INTERNAL_CONTENT_KEYS.has(key) || key.endsWith('_alt') || isSetting(key, value)) continue;
    if (INTERNAL_FLAG_KEYS.has(key) && typeof value === 'boolean') continue;
    if (location && (key === 'latitude' || key === 'longitude')) {
      if (key === 'latitude') out.push(location);
      continue;
    }
    // "<x>_label" is shown as the text of the "<x>_url" link
    if (key.endsWith('_label') && typeof fields[key.replace(/_label$/, '_url')] === 'string') continue;
    if (FORM_SETTING_KEY.test(key) || (BUTTON_LABEL_KEY.test(key) && typeof value === 'string')) continue;
    const view = describeField(ctx, key, value, fields, owner);
    if (view) out.push(view);
  }
  return out.sort(fieldOrder);
}

const ITEM_TITLE_KEYS = ['title', 'name', 'label', 'item', 'question', 'heading', 'value'];
const ITEM_TEXT_KEYS = ['text', 'description', 'body', 'note', 'answer', 'summary', 'detail'];

export function repeaterItem(ctx: RenderContext, o: Record<string, unknown>): RepeaterItem {
  const titleKey = ITEM_TITLE_KEYS.find((k) => str(o[k]));
  const textKey = ITEM_TEXT_KEYS.find((k) => str(o[k]));
  const text = textKey ? (o[textKey] as string) : null;
  const image = fieldsImage(o);
  const imageKey = image ? Object.keys(o).find((k) => o[k] === image.src) : undefined;
  return {
    title: titleKey ? String(o[titleKey]) : null,
    text: text && !isHtml(text) ? text : null,
    html: text && isHtml(text) ? cmsHtml(text) : null,
    image: image ? img(ctx, image.src, image.alt) : null,
    fields: describeFields(ctx, o, [titleKey, textKey, imageKey].filter(Boolean) as string[]),
  };
}

function link(ctx: RenderContext, url: unknown, label: unknown): Link | null {
  const u = str(url);
  if (!u) return null;
  return { href: href(ctx, u), label: str(label) ?? 'Learn more' };
}

/** The view for one component_picker entry. */
export function sectionView(ctx: RenderContext, section: { type: string; fields: Record<string, unknown> }, position = 0): SectionView {
  const f = section.fields ?? {};
  const motion = motionSectionView(ctx, section, { img, link, href }, position);
  if (motion) return motion;
  const extra = (used: string[]) => describeFields(ctx, f, used);
  switch (section.type) {
    case 'rich_text':
      return { type: 'rich_text', heading: str(f.heading), html: cmsHtml(String(f.body ?? '')), extra: extra(['heading', 'body']) };
    case 'feature_grid': {
      const items = (Array.isArray(f.items) ? f.items : []) as Array<Record<string, unknown>>;
      return {
        type: 'feature_grid',
        heading: str(f.heading),
        intro: str(f.intro),
        columns: Math.min(4, Math.max(2, Number(f.columns) || 3)),
        items: items.map((i) => ({
          icon: isImageUrl(i.icon) ? img(ctx, i.icon, '') : null,
          title: String(i.title ?? ''),
          text: str(i.text),
          href: str(i.link_url) ? href(ctx, i.link_url as string) : null,
        })),
        extra: extra(['heading', 'intro', 'columns', 'items']),
      };
    }
    case 'image_text':
      return {
        type: 'image_text',
        heading: str(f.heading),
        html: str(f.body) ? cmsHtml(str(f.body)!) : null,
        image: isImageUrl(f.image) ? img(ctx, f.image, f.image_alt) : null,
        position: f.image_position === 'left' ? 'left' : 'right',
        cta: link(ctx, f.cta_url, f.cta_label),
        extra: extra(['heading', 'body', 'image', 'image_position', 'cta_url', 'cta_label']),
      };
    case 'gallery': {
      const srcs = Array.isArray(f.images) ? f.images : [f.images];
      const alts = altList(f, 'images');
      const kept = srcs.map((src, i) => [src, alts[i] ?? ''] as const).filter(([src]) => isImageUrl(src));
      const g = galleryImages(ctx, kept.map(([src]) => src as string), kept.map(([, a]) => a), str(f.heading) ?? str(f.caption), str(f.caption) ?? '');
      return {
        type: 'gallery',
        heading: str(f.heading),
        ...g,
        caption: str(f.caption),
        extra: extra(['heading', 'images', 'caption']),
      };
    }
    case 'stats': {
      const items = (Array.isArray(f.items) ? f.items : []) as Array<Record<string, unknown>>;
      return {
        type: 'stats',
        heading: str(f.heading),
        items: items.map((i) => ({ value: String(i.value ?? ''), label: String(i.label ?? '') })),
        extra: extra(['heading', 'items']),
      };
    }
    case 'quote':
      return {
        type: 'quote',
        quote: String(f.quote ?? ''),
        attribution: str(f.attribution),
        role: str(f.role),
        image: isImageUrl(f.image) ? img(ctx, f.image, str(f.attribution) ?? '') : null,
        extra: extra(['quote', 'attribution', 'role', 'image']),
      };
    case 'cta_banner':
      return {
        type: 'cta_banner',
        heading: str(f.heading),
        text: str(f.text),
        button: link(ctx, f.button_url, f.button_label),
        background: str(f.background) ?? 'primary',
        extra: extra(['heading', 'text', 'button_url', 'button_label', 'background']),
      };
    case 'faq_list': {
      const refs = (Array.isArray(f.faqs) ? f.faqs : [f.faqs]).filter((v) => v !== null && v !== undefined);
      const faqs: Faq[] = [];
      for (const ref of refs) {
        const found = typeof ref === 'number' ? findItem(ctx.index, ref) : null;
        const item = found ? itemFields(found.item) : ref && typeof ref === 'object' ? (ref as Record<string, unknown>) : null;
        const faq = item && faqView(item);
        if (faq && faq.question.trim()) faqs.push(faq);
      }
      return { type: 'faq_list', heading: str(f.heading), intro: str(f.intro), faqs, extra: extra(['heading', 'intro', 'faqs']) };
    }
    case 'social_links': {
      // The section's own list (older sections call the network `platform`), else the site's profiles
      const own = socialLinks(f.links, { allowPaths: true });
      const anchor = str(f.anchor)?.trim().replace(/^#/, '') ?? null;
      return {
        type: 'social_links',
        heading: str(f.heading),
        intro: str(f.intro),
        anchor: anchor && /^[A-Za-z][\w-]{0,63}$/.test(anchor) ? anchor : null,
        links: own.length ? own : socialLinks((ctx.index.site as { social?: unknown }).social),
      };
    }
    default: {
      const ctaPair = (['cta', 'button', 'link'] as const).find((p) => str(f[`${p}_url`]));
      const used = ['heading', 'title', 'intro', 'text', 'subheading', 'eyebrow', 'caption', ...mapCentreKeys(f), ...(ctaPair ? [`${ctaPair}_url`, `${ctaPair}_label`] : [])];
      const fields = describeFields(ctx, f, used);
      // The caption belongs under the section's (last) image or gallery; without one it closes the section.
      let caption = str(f.caption);
      const figure = [...fields].reverse().find((v) => v.kind === 'image' || v.kind === 'gallery');
      if (caption && figure && (figure.kind === 'image' || figure.kind === 'gallery')) {
        figure.caption = caption;
        caption = null;
      }
      return {
        type: 'generic',
        component: section.type,
        eyebrow: str(f.eyebrow),
        heading: str(f.heading) ?? str(f.title),
        intro: str(f.intro) ?? str(f.text) ?? str(f.subheading),
        cta: ctaPair ? link(ctx, f[`${ctaPair}_url`], f[`${ctaPair}_label`]) : null,
        fields,
        caption,
        settings: sectionSettings(f),
      };
    }
  }
}

export function faqView(fields: Record<string, unknown>): Faq {
  const question = String(fields.question ?? fields.title ?? '');
  const slug = str(fields.slug) ?? question.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  const answer = String(fields.answer ?? fields.description ?? '');
  const raw = isHtml(answer)
    ? answer
    : `<p>${answer.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')}</p>`;
  return { id: slug, question, html: cmsHtml(raw), topic: str(fields.topic) };
}

/** Sections of a page (the `sections` component_picker). */
export function sectionsOf(ctx: RenderContext, fields: Record<string, unknown>, key = 'sections'): SectionView[] {
  const list = fields[key];
  if (!Array.isArray(list)) return [];
  return list
    .filter(isSectionObject)
    .map((s, i) => sectionView(ctx, s as { type: string; fields: Record<string, unknown> }, i))
    .filter(sectionHasContent);
}

/** The hero of home and landing pages. */
export interface HeroView {
  eyebrow: string | null;
  headline: string;
  subheadline: string | null;
  image: Img | null;
  primary: Link | null;
  secondary: Link | null;
  announcement: string | null;
}

export const HERO_KEYS = [
  'eyebrow', 'hero_eyebrow', 'headline', 'subheadline', 'hero_image', 'hero_image_alt', 'primary_cta_label', 'primary_cta_url',
  'secondary_cta_label', 'secondary_cta_url', 'announcement', 'sections',
];

export function heroView(ctx: RenderContext, fields: Record<string, unknown>, fallbackTitle: string): HeroView {
  return {
    eyebrow: str(fields.eyebrow) ?? str(fields.hero_eyebrow),
    headline: str(fields.headline) ?? fallbackTitle,
    subheadline: str(fields.subheadline),
    image: isImageUrl(fields.hero_image) ? img(ctx, fields.hero_image, fields.hero_image_alt) : null,
    primary: link(ctx, fields.primary_cta_url, fields.primary_cta_label),
    secondary: link(ctx, fields.secondary_cta_url, fields.secondary_cta_label),
    announcement: str(fields.announcement),
  };
}

/** The contact page's details block. */
export interface ContactView {
  headline: string;
  intro: string | null;
  email: string | null;
  phone: string | null;
  address: string | null;
  hours: string | null;
  map: Img | null;
  form: { heading: string; intro: string | null; topics: string[] } | null;
  extra: FieldView[];
}

export const CONTACT_KEYS = [
  'headline', 'intro', 'email', 'phone', 'address', 'hours', 'map_image', 'map_image_alt', 'form_heading', 'form_intro', 'form_topics', 'sections',
];

export function contactView(ctx: RenderContext, fields: Record<string, unknown>, fallbackTitle: string): ContactView {
  const topics = str(fields.form_topics)?.split(/[,;|]/).map((t) => t.trim()).filter(Boolean) ?? [];
  return {
    headline: str(fields.headline) ?? fallbackTitle,
    intro: str(fields.intro),
    email: str(fields.email),
    phone: str(fields.phone),
    address: str(fields.address),
    hours: str(fields.hours),
    map: isImageUrl(fields.map_image) ? img(ctx, fields.map_image, fields.map_image_alt) : null,
    form: str(fields.form_heading) || topics.length ? { heading: str(fields.form_heading) ?? 'Send us a message', intro: str(fields.form_intro), topics } : null,
    extra: describeFields(ctx, fields, CONTACT_KEYS),
  };
}

/** Any other page type or a collection item: title, summary, main image, then every other field. */
export interface DetailView {
  title: string;
  /** Demo sites: something a real business would sell or book (see demo.ts). */
  demoNotice?: boolean;
  summary: string | null;
  image: Img | null;
  fields: FieldView[];
}

const DETAIL_TITLE_KEYS = ['headline', 'name', 'title', 'question'];
const DETAIL_SUMMARY_KEYS = ['summary', 'tagline', 'subheadline', 'intro'];

export function detailView(ctx: RenderContext, fields: Record<string, unknown>, fallbackTitle: string): DetailView {
  const titleKey = DETAIL_TITLE_KEYS.find((k) => str(fields[k]));
  const summaryKey = DETAIL_SUMMARY_KEYS.find((k) => str(fields[k]) && !isHtml(fields[k] as string));
  const image = fieldsImage(fields);
  const imageKey = image ? Object.keys(fields).find((k) => fields[k] === image.src) : undefined;
  const skip = [titleKey, summaryKey, imageKey, 'name', 'title'].filter(Boolean) as string[];
  return {
    title: titleKey ? (fields[titleKey] as string) : fallbackTitle,
    summary: summaryKey ? (fields[summaryKey] as string) : null,
    image: image ? img(ctx, image.src, image.alt) : null,
    fields: describeFields(ctx, fields, skip, titleKey ? (fields[titleKey] as string) : fallbackTitle),
  };
}

/** Plain text of a field view (for tests and summaries). */
export function fieldText(view: FieldView): string {
  switch (view.kind) {
    case 'html':
      return stripHtml(view.html);
    case 'text':
    case 'number':
    case 'date':
      return view.text;
    case 'link':
      return view.link.label;
    case 'list':
      return view.items.join(', ');
    case 'cards':
      return view.cards.map((c) => c.title).join(', ');
    default:
      return '';
  }
}
