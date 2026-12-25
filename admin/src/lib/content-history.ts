/**
 * Version history of a page, a post or a collection item (spec 083, step 1): the calls of the History tab, and
 * how a version's values are put into words. A value is shown as lines a person can read and compare: rich text
 * by paragraph, a file by its name, a reference by what it points at, rows and sections by their own fields.
 * Never as JSON.
 */
import { CMSApiError, cmsApi, readableKey, type FieldDefinition } from '@/lib/cms-api';
import { repeaterRowLabel } from '@/components/content/fields/repeater-labels';
import { itemLookup, type ContentPresenceItem } from '@/lib/editing-presence';
import { proxyFetch } from '@/lib/proxy-fetch';
import { itemTitle, pagePath, parsePagePath, referenceTarget, storedList, type ReferenceTarget, type StoredReference } from '@/lib/references';
import { SEO_FIELD_LABELS } from '@/lib/seo';

export type HistoryItem = ContentPresenceItem;

export interface SavedBy {
  type: string;
  name: string;
}
export interface Version {
  version_number: number;
  /** `draft`, `published`, `superseded` or `restored`: how the version came about */
  status: string;
  /** Not on the site: a saved draft, or a version restored as one */
  is_draft: boolean;
  /** What the site shows now */
  live: boolean;
  saved_by: SavedBy | null;
  locale: string;
  change_summary: string | null;
  changed_fields: string[];
  created_at: string;
}
export interface VersionDetail extends Version {
  data: Record<string, unknown>;
  seo: Record<string, unknown> | null;
}
export interface FieldChange {
  field: string;
  type: 'added' | 'modified' | 'removed';
  from: unknown;
  to: unknown;
}
export interface Comparison {
  from_version: number;
  to_version: number;
  changes: FieldChange[];
  summary: { added: number; modified: number; removed: number };
}
export interface VersionPage {
  data: Version[];
  meta: { count: number; current_page: number; total_pages: number };
}
export type RestoreAs = 'draft' | 'published';

export const PAGE_SIZE = 20;

/** A call through the content proxy; a refusal is a `CMSApiError` with what the API said */
export async function ask<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await proxyFetch(url, { credentials: 'include', ...init, headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) } });
  const body = (await response.json().catch(() => ({}))) as Record<string, unknown>;
  if (!response.ok) throw new CMSApiError(response.status, body as ConstructorParameters<typeof CMSApiError>[1]);
  return body as T;
}

/** An item's id, found by its address (versions and schedules are kept by id) */
export async function contentIdOf(item: HistoryItem): Promise<string> {
  const found = await ask<{ data?: Array<{ id: string }> }>(`/api/cms/admin/content-items/?${itemLookup(item)}`);
  const id = found.data?.[0]?.id;
  if (!id) throw new Error('The item could not be found. It may have been deleted.');
  return id;
}

/** Where an item's versions are: found by its address once */
export async function historyPath(item: HistoryItem): Promise<string> {
  return `/api/cms/content/${item.type}/${encodeURIComponent(await contentIdOf(item))}/versions/`;
}

const inLocale = (locale?: string) => (locale ? `&locale=${encodeURIComponent(locale)}` : '');

export const historyApi = {
  list: (base: string, page = 1, locale?: string) => ask<VersionPage>(`${base}?page=${page}&page_size=${PAGE_SIZE}${inLocale(locale)}`),
  version: async (base: string, number: number, locale?: string) => (await ask<{ data: VersionDetail }>(`${base}${number}/${locale ? `?${inLocale(locale).slice(1)}` : ''}`)).data,
  compare: async (base: string, from: number, to: number, locale?: string) => (await ask<{ data: Comparison }>(`${base}compare/?from=${from}&to=${to}${inLocale(locale)}`)).data,
  /** `baseVersion` is the newest version the list showed: a newer one refuses the restore (409 STALE_DRAFT) */
  restore: (base: string, number: number, as: RestoreAs, baseVersion: number, locale?: string) =>
    ask<{ new_version_number: number }>(`${base}${number}/restore/${locale ? `?${inLocale(locale).slice(1)}` : ''}`, { method: 'POST', body: JSON.stringify({ restore_as: as, base_version: baseVersion }) }),
};

// ---------------------------------------------------------------------------------------------------------------
// Values in words

export interface Schema {
  fields: FieldDefinition[];
  components?: Record<string, { name?: string; fields: FieldDefinition[] }>;
  /** The titles of what reference fields point at, once looked up (`referenceNames`); by `referenceKey` */
  names?: ReadonlyMap<string, string>;
  /** For a reader outside the team (the preview page): a reference is "A linked page", never a slug or a number */
  anonymousReferences?: boolean;
}

export interface Line {
  /** How far in: a row's fields are one deeper than the row */
  depth: number;
  label?: string;
  text: string;
  /** The address of a picture, when the line is one */
  media?: string;
  /** The alternative text stored with that picture */
  alt?: string;
  /** A heading inside rich text */
  heading?: boolean;
  /** A picture inside rich text, named ("Image: …") */
  image?: boolean;
  /** The heading of a row of a list, or of a section: what follows one deeper belongs to it */
  row?: boolean;
  /** In a comparison: this line is on this side only */
  changed?: boolean;
  /** What the line is told from another by, when its text carries a position ("Stop 2: Summit") */
  key?: string;
  /** The rows and sections it is inside, by their content: equal lines of different rows are different lines */
  ctx?: string;
  /** In a comparison, when the other side has this line in other words: its text in parts, those that differ marked */
  parts?: Array<{ text: string; changed: boolean }>;
}

/** A post has no content model: these are its versioned fields, as the version routes name them */
export const POST_FIELDS: FieldDefinition[] = [
  { key: 'title', name: 'Title', type: 'short_text' },
  { key: 'summary', name: 'Summary', type: 'long_text' },
  { key: 'body', name: 'Body', type: 'wysiwyg' },
  { key: 'featured_image', name: 'Featured image', type: 'media' },
  { key: 'featured_image_alt', name: 'Featured image alt text', type: 'short_text' },
  { key: 'seo_title', name: 'SEO title', type: 'short_text' },
  { key: 'seo_description', name: 'Meta description', type: 'long_text' },
];

const EMPTY = '(empty)';
const MAX_LINES = 400;
const MAX_DEPTH = 8;
const PICTURE = /\.(avif|gif|jpe?g|png|webp)$/i;

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
const decode = (text: string): string =>
  text.replace(/&(#x?[0-9a-f]{1,8}|[a-z]{1,32});/gi, (whole, name: string) => {
    if (name[0] !== '#') return ENTITIES[name.toLowerCase()] ?? whole;
    const code = name[1]?.toLowerCase() === 'x' ? parseInt(name.slice(2), 16) : parseInt(name.slice(1), 10);
    return Number.isFinite(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : whole;
  });

/**
 * Markup is read in one pass (specs 083, review S2): each `<` is looked at once, and a tag ends at the next `>`.
 * Patterns such as `<[^>]*>` are not used on content: on text with many `<` and no `>` they take time that grows
 * with the square of its length.
 */
const isLetter = (code: number): boolean => (code >= 65 && code <= 90) || (code >= 97 && code <= 122);

/** Where the tag that starts at `at` ends (the index of its `>`), or -1 when `at` does not start a tag */
function tagEnd(html: string, at: number, lastClose: number): number {
  if (at >= lastClose) return -1;
  const next = html.charCodeAt(at + 1);
  if (!(isLetter(next) || (next === 47 && isLetter(html.charCodeAt(at + 2))))) return -1;
  return html.indexOf('>', at + 1);
}

/** Whether text holds markup: a tag that opens and closes */
export function hasMarkup(text: string): boolean {
  const lastClose = text.lastIndexOf('>');
  for (let at = text.indexOf('<'); at !== -1 && at < lastClose; at = text.indexOf('<', at + 1)) if (tagEnd(text, at, lastClose) !== -1) return true;
  return false;
}

/** The value of an attribute of one tag. (A tag is looked at up to a length no real one has.) */
function attribute(tag: string, name: string): string {
  const head = tag.length > 4000 ? tag.slice(0, 4000) : tag;
  return decode(new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, 'i').exec(head)?.slice(1).find((v) => v !== undefined) ?? '');
}

/** The name of a file from its address */
export function fileName(address: string): string {
  const path = address.split(/[?#]/)[0] ?? '';
  const last = path.split('/').filter(Boolean).pop() ?? address;
  try {
    return decodeURIComponent(last);
  } catch {
    return last;
  }
}

const BLOCKS = new Set(['p', 'div', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'ul', 'ol', 'li', 'blockquote', 'pre', 'table', 'tr', 'hr', 'figure', 'figcaption', 'section', 'article', 'br']);

const HEADINGS = new Set(['h1', 'h2', 'h3', 'h4', 'h5', 'h6']);
const HEADING = '\u0001H';
const IMAGE = '\u0001I';

/**
 * Where a link leads, in words: "example.com/terms". Only what is a place to go (a web address, a path on the
 * site, a mail address or a phone number); never returned as something to follow.
 */
function linkTarget(href: string): string {
  const address = href.trim();
  let shown = '';
  if (/^https?:\/\//i.test(address)) shown = address.replace(/^https?:\/\/(www\.)?/i, '').replace(/\/+$/, '');
  else if (/^(mailto|tel):/i.test(address)) shown = address.replace(/^(mailto|tel):/i, '').split('?')[0] ?? '';
  else if (/^\/(?!\/)/.test(address) || address.startsWith('#')) shown = address;
  shown = shown.replace(/[\u0000-\u001f\u007f]/g, '');
  return shown.length > 80 ? `${shown.slice(0, 79)}…` : shown;
}

export interface RichLine {
  text: string;
  heading?: boolean;
  image?: boolean;
}

/**
 * Rich text as the lines a reader sees: a paragraph, a heading, a list item, a picture each on its own. A link
 * keeps its words, followed by where it leads ("terms (→ example.com/terms)"): as text, never as a link.
 */
function richLines(html: string): RichLine[] {
  const out: string[] = [];
  const lastClose = html.lastIndexOf('>');
  let from = 0;
  /** Where the link that is open leads, and where its words begin in `out` */
  let link: { target: string; at: number } | null = null;
  for (let at = html.indexOf('<'); at !== -1; at = html.indexOf('<', at + 1)) {
    const end = tagEnd(html, at, lastClose);
    if (end === -1) continue;
    out.push(html.slice(from, at));
    const closing = html.charCodeAt(at + 1) === 47;
    let nameEnd = at + (closing ? 2 : 1);
    while (nameEnd < end && (isLetter(html.charCodeAt(nameEnd)) || (html.charCodeAt(nameEnd) >= 48 && html.charCodeAt(nameEnd) <= 57))) nameEnd++;
    const name = html.slice(at + (closing ? 2 : 1), nameEnd).toLowerCase();
    if ((name === 'script' || name === 'style') && !closing) {
      // What is inside is not words for a reader: it goes with its tags
      const close = html.toLowerCase().indexOf(`</${name}`, end);
      const closeEnd = close === -1 ? -1 : html.indexOf('>', close);
      from = closeEnd === -1 ? html.length : closeEnd + 1;
      if (closeEnd === -1) break;
      at = closeEnd;
      continue;
    }
    if (name === 'img' && !closing) {
      const tag = html.slice(at, end + 1);
      const alt = attribute(tag, 'alt').trim();
      const file = fileName(attribute(tag, 'src'));
      out.push(`\n${IMAGE}Image: ${alt ? `${alt} (${file})` : file}\n`);
    } else if (name === 'a') {
      if (!closing) link = { target: linkTarget(attribute(html.slice(at, end + 1), 'href')), at: out.length };
      else if (link) {
        const words = decode(out.slice(link.at).join('')).replace(/\s+/g, ' ').trim();
        // (not said twice when the words are the address)
        if (link.target && words.replace(/^https?:\/\/(www\.)?/i, '').replace(/\/+$/, '') !== link.target) out.push(` (→ ${link.target.replace(/&/g, '&amp;').replace(/</g, '&lt;')})`);
        link = null;
      }
    } else if (name === 'li' && !closing) out.push('\n• ');
    else if (HEADINGS.has(name)) out.push(closing ? '\n' : `\n${HEADING}`);
    else if (BLOCKS.has(name)) out.push('\n');
    from = end + 1;
    at = end;
  }
  out.push(html.slice(from));
  return decode(out.join(''))
    .split('\n')
    .map((raw): RichLine => {
      const heading = raw.startsWith(HEADING);
      const image = raw.startsWith(IMAGE);
      const text = raw.replace(/\u0001[HI]/g, '').replace(/\s+/g, ' ').trim();
      return { text, ...(heading && { heading }), ...(image && { image }) };
    })
    .filter((line) => line.text && line.text !== '•');
}

const plainLines = (text: string): string[] => text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);

const isNothing = (value: unknown): boolean =>
  value === undefined || value === null || (typeof value === 'string' && value.trim() === '') || (Array.isArray(value) && value.length === 0) || (typeof value === 'object' && !Array.isArray(value) && Object.keys(value as object).length === 0);

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

function money(value: number, field: FieldDefinition): string {
  const amount = (value / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return field.currency ? `${amount} ${field.currency}` : amount;
}

/**
 * A date as people write it. The date field stores midnight UTC of the day that was picked, so a value without a
 * time of day is that day, wherever it is read; one with a time is shown in the reader's own time.
 */
function dateWords(value: string): string | null {
  const text = value.trim();
  if (!/^\d{4}-\d{2}-\d{2}(T[\d:.]+(Z|[+-]\d{2}:?\d{2})?)?$/.test(text)) return null;
  const date = new Date(text);
  if (Number.isNaN(date.getTime())) return null;
  const dayOnly = text.length === 10 || (date.getUTCHours() === 0 && date.getUTCMinutes() === 0 && date.getUTCSeconds() === 0 && date.getUTCMilliseconds() === 0);
  return dayOnly ? date.toLocaleDateString(undefined, { dateStyle: 'long', timeZone: 'UTC' }) : date.toLocaleString(undefined, { dateStyle: 'long', timeStyle: 'short' });
}

/** What a reference is known by in `Schema.names` */
export function referenceKey(target: ReferenceTarget, stored: StoredReference): string {
  if (target.kind === 'collection') return `c:${target.collection}:${stored}`;
  const page = parsePagePath(String(stored));
  return `p:${page ? pagePath(page.pageType, page.slug) : String(stored)}`;
}

/** What the reference fields of a content model point at, each target once (rows and components included) */
export function referenceTargets(schema: Schema): ReferenceTarget[] {
  const found = new Map<string, ReferenceTarget>();
  const seen = new Set<FieldDefinition[]>();
  const look = (fields: FieldDefinition[]) => {
    if (seen.has(fields)) return;
    seen.add(fields);
    for (const field of fields) {
      if (field.type === 'reference') {
        const target = referenceTarget(field);
        if (target) found.set(target.kind === 'page' ? `p:${target.pageType ?? ''}` : `c:${target.collection}`, target);
      }
      if (field.fields) look(field.fields);
    }
  };
  look(schema.fields);
  for (const component of Object.values(schema.components ?? {})) look(component.fields ?? []);
  return [...found.values()];
}

/**
 * The titles of what a content model's reference fields point at, as the reference picker reads them (an
 * editor's read: drafts too). At most `most` of each; a target that cannot be read is left out, and its
 * references keep their numbers and slugs.
 */
export async function referenceNames(schema: Schema, most = 500): Promise<Map<string, string>> {
  const names = new Map<string, string>();
  await Promise.all(
    referenceTargets(schema).map(async (target) => {
      try {
        for (let page = 1; page <= most / 100; page++) {
          if (target.kind === 'page') {
            const response = await cmsApi.listPages(target.pageType ?? undefined, { page, page_size: 100, preview: 1 });
            for (const p of response.data) {
              const title = (typeof p.fields?.title === 'string' && p.fields.title) || (typeof p.fields?.name === 'string' && p.fields.name) || p.name;
              if (title && title !== p.slug) names.set(referenceKey(target, pagePath(p.page_type ?? target.pageType, p.slug)), String(title));
            }
            if (!response.meta.next_page) break;
          } else {
            const response = await cmsApi.listCollectionItems(target.collection, { page, page_size: 100, preview: 1 });
            for (const item of response.data) {
              const title = itemTitle(item, item.meta.id);
              if (title !== `Item ${item.meta.id}`) names.set(referenceKey(target, item.meta.id), title);
            }
            if (!response.meta.next_page) break;
          }
        }
      } catch {
        // Not readable (a collection that is gone, no connection): its references stay numbers and slugs
      }
    })
  );
  return names;
}

function mediaLine(depth: number, value: unknown): Line {
  const address = typeof value === 'string' ? value.trim() : isRecord(value) && typeof value.url === 'string' ? value.url : '';
  if (!address) return { depth, text: typeof value === 'string' ? value : EMPTY };
  const alt = isRecord(value) && typeof value.alt === 'string' && value.alt.trim() ? { alt: value.alt.trim() } : {};
  const named = fileName(address);
  // Storage names an uploaded file by an id, which says nothing: "Picture 4b29eeb0 (png)" tells two apart
  const id = /^([0-9a-f]{8})-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.([a-z0-9]+)$/i.exec(named);
  const text = id ? `${PICTURE.test(named) ? 'Picture' : 'File'} ${id[1]} (${id[2]!.toLowerCase()})` : named;
  // Only an address a browser loads as a picture, from a site or this one, is offered as a thumbnail
  const picture = /^(https?:\/\/|\/(?!\/))/i.test(address) && PICTURE.test(address.split(/[?#]/)[0] ?? '');
  return picture ? { depth, text, media: address, ...alt } : { depth, text: /^(https?:\/\/|\/)/i.test(address) ? text : address };
}

/** A labelled value under its label: on the label's line when it is one line, under it otherwise */
function under(label: string, lines: Line[], depth: number, ctx: string | undefined): Line[] {
  const [only] = lines;
  if (lines.length === 1 && only && !only.label) return [{ ...only, depth, label, ...(ctx && { ctx }) }];
  return [{ depth, label, text: '', ...(ctx && { ctx }) }, ...lines];
}

function fieldsLines(values: Record<string, unknown>, fields: FieldDefinition[], schema: Schema, depth: number, ctx: string | undefined): Line[] {
  const known = new Set(fields.map((f) => f.key));
  const rest = Object.keys(values).filter((key) => !known.has(key)).map((key): FieldDefinition | string => key);
  return [...fields, ...rest].flatMap((f) => {
    const field = typeof f === 'string' ? undefined : f;
    const key = typeof f === 'string' ? f : f.key;
    return under(field?.name?.trim() || readableKey(key), walk(values[key], field, schema, depth + 1, ctx), depth, ctx);
  });
}

function walk(value: unknown, field: FieldDefinition | undefined, schema: Schema, depth: number, ctx: string | undefined): Line[] {
  const line = (text: string, more: Partial<Line> = {}): Line => ({ depth, text, ...(ctx && { ctx }), ...more });
  if (isNothing(value)) return [line(EMPTY)];
  if (depth > MAX_DEPTH) return [line('…')];
  const inside = (name: string) => (ctx ? `${ctx} > ${name}` : name);

  switch (field?.type) {
    case 'boolean':
      if (typeof value === 'boolean') return [line(value ? 'Yes' : 'No')];
      break;
    case 'number':
      if (typeof value === 'number' && field.format === 'money') return [line(money(value, field))];
      break;
    case 'date': {
      const shown = typeof value === 'string' ? dateWords(value) : null;
      if (shown) return [line(shown)];
      break;
    }
    case 'dropdown': {
      const option = (field.options ?? []).find((o) => typeof o !== 'string' && o.value === value);
      if (option && typeof option !== 'string') return [line(option.label)];
      break;
    }
    case 'media':
      return (Array.isArray(value) ? value : [value]).map((v) => ({ ...mediaLine(depth, v), ...(ctx && { ctx }) }));
    case 'reference': {
      const target = referenceTarget(field);
      if (!target) break;
      const stored = storedList(value, target);
      if (!stored.length) break;
      if (schema.anonymousReferences) return stored.map(() => line(target.kind === 'collection' ? 'A linked item' : 'A linked page'));
      return stored.map((s) => {
        // By its title once that has been looked up (`referenceNames`); by its number or slug until then
        const title = schema.names?.get(referenceKey(target, s));
        if (target.kind === 'collection') return line(title ? `${title} (item ${s} in ${target.collection})` : `Item ${s} in ${target.collection}`);
        const page = parsePagePath(String(s));
        if (!page) return line(String(s));
        const typed = page.pageType && page.pageType !== '*';
        return line(title ? `${title} (page “${page.slug}”${typed ? `, ${page.pageType}` : ''})` : `Page “${page.slug}”${typed ? ` (${page.pageType})` : ''}`);
      });
    }
    case 'repeater': {
      if (!Array.isArray(value)) break;
      const rows = field.fields ?? [];
      const name = field.name?.trim() || readableKey(field.key);
      return value.flatMap((row, index) => {
        const values = isRecord(row) ? row : {};
        const numbered = repeaterRowLabel({}, [], index, name);
        const own = repeaterRowLabel(values, rows, index, name);
        const key = own === numbered ? numbered : own;
        const heading = line(own === numbered ? numbered : `${numbered}: ${own}`, { key, row: true });
        return [heading, ...(isRecord(row) ? fieldsLines(row, rows, schema, depth + 1, inside(key)) : walk(row, undefined, schema, depth + 1, inside(key)))];
      });
    }
    case 'component': {
      if (!isRecord(value)) break;
      const component = field.component ? schema.components?.[field.component] : undefined;
      return fieldsLines(value, component?.fields ?? field.fields ?? [], schema, depth, ctx);
    }
    case 'component_picker': {
      if (!Array.isArray(value)) break;
      return value.flatMap((section, index) => {
        const s = isRecord(section) ? section : {};
        const type = typeof s.type === 'string' ? s.type : '';
        const component = Object.hasOwn(schema.components ?? {}, type) ? schema.components![type] : undefined;
        const named = component?.name?.trim() || type || 'Section';
        const key = `${named} ${index + 1}`;
        const heading = line(`Section ${index + 1}: ${named}`, { key: named, row: true });
        const inner = isRecord(s.fields) ? s.fields : {};
        return [heading, ...(Object.keys(inner).length || component ? fieldsLines(inner, component?.fields ?? [], schema, depth + 1, inside(key)) : [])];
      });
    }
    default:
      break;
  }

  // What the content model does not describe (or describes as something the value is not)
  if (typeof value === 'boolean') return [line(value ? 'Yes' : 'No')];
  if (typeof value === 'number') return [line(String(value))];
  if (typeof value === 'string') {
    const rich = field?.type === 'wysiwyg' || (field?.type !== 'short_text' && field?.type !== 'long_text' && hasMarkup(value));
    if (!rich) {
      const plain = plainLines(value);
      return plain.length ? plain.map((text) => line(text)) : [line(EMPTY)];
    }
    const lines = richLines(value);
    return lines.length ? lines.map((l) => line(l.text, { ...(l.heading && { heading: true }), ...(l.image && { image: true }) })) : [line(EMPTY)];
  }
  if (Array.isArray(value)) {
    return value.flatMap((entry, index) => {
      const lines = walk(entry, undefined, schema, depth + 1, inside(String(index + 1)));
      const [only] = lines;
      if (lines.length === 1 && only && !only.label) return [{ ...only, depth, text: `${index + 1}. ${only.text}`, key: only.text, ...(ctx ? { ctx } : { ctx: undefined }) }];
      return [line(`${index + 1}.`, { key: 'entry' }), ...lines];
    });
  }
  if (isRecord(value)) return fieldsLines(value, [], schema, depth, ctx);
  return [line(String(value))];
}

/** Every line of a value, however many */
function allLines(value: unknown, field: FieldDefinition | undefined, schema: Schema): Line[] {
  return walk(value, field, schema, 0, undefined).map((l) => {
    const { ctx, key, ...rest } = l;
    return { ...rest, ...(ctx && { ctx }), ...(key !== undefined && { key }) };
  });
}

/** A value as the lines a person reads. `field` is its definition in the content model, when it has one. */
export function linesOf(value: unknown, field: FieldDefinition | undefined, schema: Schema): Line[] {
  return shownSide(allLines(value, field, schema));
}

const GONE = ' (no longer in the content model)';

/**
 * The name people know a field by: its label; an SEO field as the SEO tab names it; or its key made readable.
 * With `sayGone`, a field the content model no longer has is said to be one (where its value is shown).
 */
export function fieldLabel(key: string, schema: Schema, sayGone = false): string {
  if (key.startsWith('seo.')) {
    const name = key.slice(4);
    const label = Object.hasOwn(SEO_FIELD_LABELS, name) ? SEO_FIELD_LABELS[name]! : readableKey(name);
    return label.startsWith('SEO') ? label : `SEO: ${label}`;
  }
  const field = schema.fields.find((f) => f.key === key);
  if (field) return field.name?.trim() || readableKey(key);
  // (A page's title is its own; and while the model is not known, nothing is said to be gone)
  return `${readableKey(key)}${sayGone && key !== 'title' && schema.fields.length > 0 ? GONE : ''}`;
}

export interface Difference {
  field: string;
  label: string;
  type: FieldChange['type'];
  before: Line[];
  after: Line[];
  /** A difference is further down than the lines that are shown */
  more: boolean;
}

const identity = (l: Line): string => `${l.ctx ?? ''}|${l.depth}|${l.label ?? ''}|${l.key ?? l.text}|${l.media ?? ''}`;

/**
 * Two lines that say the same thing in other words, each split into what they share (at the start and at the
 * end, by whole words) and what differs. Null when they share nothing: then the whole line is the difference.
 */
export function wordParts(before: string, after: string): [NonNullable<Line['parts']>, NonNullable<Line['parts']>] | null {
  const a = before.split(/(\s+)/);
  const b = after.split(/(\s+)/);
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  let end = 0;
  while (end < a.length - start && end < b.length - start && a[a.length - 1 - end] === b[b.length - 1 - end]) end++;
  const shared = [...a.slice(0, start), ...a.slice(a.length - end)].join('').trim();
  if (!shared) return null;
  const split = (words: string[]) =>
    [
      { text: words.slice(0, start).join(''), changed: false },
      { text: words.slice(start, words.length - end).join(''), changed: true },
      { text: words.slice(words.length - end).join(''), changed: false },
    ].filter((part) => part.text !== '');
  return [split(a), split(b)];
}

/** How many lines of each side a comparison looks at closely (the table it needs grows with their product) */
const COMPARED = 1000;

/**
 * Marks the lines of each side that the other does not have, in order (longest common subsequence). Where one
 * line was removed and one put in its place, the words that differ are marked in both.
 */
function mark(before: Line[], after: Line[]): [Line[], Line[]] {
  const a = before.map(identity);
  const b = after.map(identity);
  const width = b.length + 1;
  const table = new Uint16Array((a.length + 1) * width);
  for (let i = a.length - 1; i >= 0; i--) for (let j = b.length - 1; j >= 0; j--) table[i * width + j] = a[i] === b[j] ? table[(i + 1) * width + j + 1]! + 1 : Math.max(table[(i + 1) * width + j]!, table[i * width + j + 1]!);
  const left: Line[] = before.map((l) => ({ ...l, changed: true }));
  const right: Line[] = after.map((l) => ({ ...l, changed: true }));
  /** The lines between two that both sides have: the first removed pairs with the first put in, and so on */
  const pair = (fromA: number, toA: number, fromB: number, toB: number) => {
    for (let k = 0; fromA + k < toA && fromB + k < toB; k++) {
      const x = left[fromA + k]!;
      const y = right[fromB + k]!;
      if (x.depth !== y.depth || (x.label ?? '') !== (y.label ?? '') || x.media || y.media) continue;
      const parts = wordParts(x.text, y.text);
      if (parts) [x.parts, y.parts] = parts;
    }
  };
  let i = 0;
  let j = 0;
  let gapA = 0;
  let gapB = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      pair(gapA, i, gapB, j);
      left[i] = before[i]!;
      right[j] = after[j]!;
      i++;
      j++;
      gapA = i;
      gapB = j;
    } else if (table[(i + 1) * width + j]! >= table[i * width + j + 1]!) i++;
    else j++;
  }
  pair(gapA, a.length, gapB, b.length);
  return [left, right];
}

/** One side as it is shown: at most `MAX_LINES`, with a last line that says how many more there are */
function shownSide(lines: Line[]): Line[] {
  if (lines.length <= MAX_LINES) return lines;
  return [...lines.slice(0, MAX_LINES), { depth: 0, text: `… and ${(lines.length - MAX_LINES).toLocaleString('en-US')} more lines` }];
}

/** Field keys in the order of the content model, then SEO fields, then what the model no longer has */
function inModelOrder<T>(entries: T[], keyOf: (entry: T) => string, schema: Schema): T[] {
  const order = new Map(schema.fields.map((f, index) => [f.key, index]));
  const rank = (key: string): number => (order.has(key) ? order.get(key)! : key === 'title' ? -1 : key.startsWith('seo.') ? 10_000 : 20_000);
  return entries
    .map((entry, index) => ({ entry, index }))
    .sort((x, y) => rank(keyOf(x.entry)) - rank(keyOf(y.entry)) || x.index - y.index)
    .map(({ entry }) => entry);
}

/** A comparison's changes, in the order of the content model (then SEO, then what the model no longer has) */
export function differences(changes: FieldChange[], schema: Schema): Difference[] {
  return inModelOrder(changes, (change) => change.field, schema).map((change) => {
    const field = schema.fields.find((f) => f.key === change.field);
    const from = allLines(change.from, field, schema);
    const to = allLines(change.to, field, schema);
    const [before, after] = mark(from.slice(0, COMPARED), to.slice(0, COMPARED));
    // A difference that is not among the lines shown: marked further down, or in what was too far down to compare
    const beyond = (lines: Line[]) => lines.slice(COMPARED).map(identity).join('\n');
    const more = before.slice(MAX_LINES).some((l) => l.changed) || after.slice(MAX_LINES).some((l) => l.changed) || beyond(from) !== beyond(to);
    return { field: change.field, label: fieldLabel(change.field, schema, true), type: change.type, before: shownSide([...before, ...from.slice(COMPARED)]), after: shownSide([...after, ...to.slice(COMPARED)]), more };
  });
}

/** Every field of a version, in the order of the content model, then its SEO fields */
export function versionFields(version: VersionDetail, schema: Schema): Array<{ field: string; label: string; lines: Line[] }> {
  const known = new Set(schema.fields.map((f) => f.key));
  const data = version.data ?? {};
  const keys = [...(known.has('title') || !('title' in data) ? [] : ['title']), ...schema.fields.map((f) => f.key), ...Object.keys(data).filter((k) => !known.has(k) && k !== 'title')];
  const seo = Object.entries(version.seo ?? {}).filter(([, value]) => !isNothing(value));
  return [
    ...keys.map((key) => ({ field: key, label: fieldLabel(key, schema, true), lines: linesOf(data[key], schema.fields.find((f) => f.key === key), schema) })),
    ...seo.map(([key, value]) => ({ field: `seo.${key}`, label: fieldLabel(`seo.${key}`, schema), lines: linesOf(value, undefined, schema) })),
  ];
}

// ---------------------------------------------------------------------------------------------------------------
// The words of the list

/** "Changed from version 3: Body, Price and 2 more" (`from`: the version before it, when the list knows it) */
export function changedWords(fields: string[], schema: Schema, from?: number | null, most = 6): string {
  if (!fields.length) return '';
  const labels = inModelOrder(fields, (f) => f, schema).map((f) => fieldLabel(f, schema));
  return `Changed${from ? ` from version ${from}` : ''}: ${labels.slice(0, most).join(', ')}${labels.length > most ? ` and ${labels.length - most} more` : ''}`;
}

/**
 * What a version is to the site. `newest`: the number of the newest version; only that one is "the draft", a
 * draft under it is an earlier one. (How a version came about, by a restore for one, is in its summary.)
 */
export function statusWords(version: Pick<Version, 'version_number' | 'is_draft' | 'live'>, newest: number): string {
  if (version.live) return 'On the site';
  if (!version.is_draft) return 'Was on the site';
  return version.version_number === newest ? 'Draft' : 'Earlier draft';
}

export function whoWords(savedBy: SavedBy | null): string {
  if (!savedBy) return '';
  return savedBy.type === 'api_key' ? `API key ${savedBy.name}` : savedBy.name;
}

/** A summary that says more than the names of the fields (those are shown from `changed_fields`, by label) */
export function summaryWords(summary: string | null): string {
  if (!summary || /^(Updated |No changes$|Initial version$)/.test(summary)) return '';
  return summary;
}

/** When a version was saved; with seconds where minutes do not tell two versions apart */
export const when = (iso: string, seconds = false): string => new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: seconds ? 'medium' : 'short' });
/** The versions that were saved in the same minute as another one in the list: their times are shown to the second */
export function sharedMinutes(versions: ReadonlyArray<Pick<Version, 'version_number' | 'created_at'>>): Set<number> {
  const byMinute = new Map<string, number[]>();
  for (const v of versions) {
    const minute = v.created_at.slice(0, 16);
    byMinute.set(minute, [...(byMinute.get(minute) ?? []), v.version_number]);
  }
  return new Set([...byMinute.values()].filter((numbers) => numbers.length > 1).flat());
}

/** What went wrong, in words a person can act on. `forbidden`: what a 403 means on this screen */
export function problemWords(error: unknown, fallback: string, forbidden = 'You do not have permission to see this. Ask an Admin.'): string {
  // (`fetch` fails with a TypeError when the server cannot be reached at all)
  if (error instanceof TypeError) return 'Could not reach the server. Check your connection and try again.';
  if (error instanceof CMSApiError && error.status === 403) return forbidden;
  return error instanceof Error && error.message ? error.message : fallback;
}
