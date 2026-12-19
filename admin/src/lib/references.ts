/**
 * Reference fields in the editors: what a schema says a field points at, how a value is stored, and how it is
 * shown.
 *
 * Stored as the content API reads it (api: expand-references): a page is its path, `/v2/pages/<type>/<slug>/`;
 * a collection item is its numeric id. A field with `multiple` holds a list of them.
 */
export type ReferenceTarget = { kind: 'page'; pageType: string | null } | { kind: 'collection'; collection: string };

export interface ReferenceFieldLike {
  reference_type?: unknown;
  page_type?: unknown;
  collection_key?: unknown;
  /** The older way to say it: "pages", or a collection's key */
  reference?: unknown;
  multiple?: unknown;
}

export type StoredReference = string | number;

export interface ReferenceOption {
  value: StoredReference;
  title: string;
  /** A second line: the slug, or the item's number */
  detail: string;
}

const text = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null);

/** What a field points at, or null when its schema does not say */
export function referenceTarget(field: ReferenceFieldLike): ReferenceTarget | null {
  const type = text(field.reference_type);
  if (type === 'page') return { kind: 'page', pageType: text(field.page_type) };
  if (type === 'collection') {
    const collection = text(field.collection_key);
    return collection ? { kind: 'collection', collection } : null;
  }
  const older = text(field.reference);
  if (!older || older === 'pages' || older === 'page') return older || !type ? { kind: 'page', pageType: null } : null;
  return { kind: 'collection', collection: older };
}

export const pagePath = (pageType: string | null | undefined, slug: string): string => `/v2/pages/${pageType || '*'}/${slug}/`;

/** `/v2/pages/<type>/<slug>/` → its parts */
export function parsePagePath(value: string): { pageType: string; slug: string } | null {
  const match = /^\/v2\/pages\/([^/]+)\/([^/]+)\/?$/.exec(value.trim());
  return match ? { pageType: decodeURIComponent(match[1]!), slug: decodeURIComponent(match[2]!) } : null;
}

/**
 * One stored value from whatever is in the field: a path or an id as they are; an object an earlier editor may
 * have written (`{ slug }`, `{ id }`) as what it meant; an expanded reference (a read with `levels`) as its path
 * or id. Anything else is not a reference.
 */
export function toStored(value: unknown, target: ReferenceTarget): StoredReference | null {
  if (typeof value === 'number' && Number.isInteger(value)) return value;
  if (typeof value === 'string') {
    const v = value.trim();
    if (!v) return null;
    if (target.kind === 'collection' && /^\d+$/.test(v)) return Number(v);
    return v;
  }
  if (!value || typeof value !== 'object') return null;
  const o = value as { slug?: unknown; id?: unknown; page_type?: unknown; meta?: { id?: unknown } };
  if (target.kind === 'collection') {
    const id = typeof o.meta?.id === 'number' ? o.meta.id : typeof o.id === 'number' ? o.id : null;
    return id;
  }
  const slug = text(o.slug);
  return slug ? pagePath(text(o.page_type) ?? target.pageType, slug) : null;
}

/** The field's value as a list of stored references, whether it holds one or many */
export function storedList(value: unknown, target: ReferenceTarget): StoredReference[] {
  const list = Array.isArray(value) ? value : value === null || value === undefined || value === '' ? [] : [value];
  const out: StoredReference[] = [];
  for (const entry of list) {
    const stored = toStored(entry, target);
    if (stored !== null && !out.includes(stored)) out.push(stored);
  }
  return out;
}

/** What to save: a list for a `multiple` field, one value (or null) otherwise */
export function fieldValue(list: StoredReference[], multiple: boolean): StoredReference[] | StoredReference | null {
  return multiple ? list : (list[0] ?? null);
}

/** How a reference reads when its target is not among the options (deleted, or not loaded): never blank */
export function fallbackLabel(value: StoredReference): { title: string; detail: string } {
  if (typeof value === 'number') return { title: `Item ${value}`, detail: 'Not found in this collection' };
  const page = parsePagePath(value);
  return page ? { title: page.slug, detail: `${page.pageType === '*' ? 'page' : page.pageType} (not found)` } : { title: value, detail: 'Not a page of this site' };
}

const TITLE_KEYS = ['name', 'title', 'question', 'headline', 'label'];
/** A name for a collection item from its own fields */
export function itemTitle(item: Record<string, unknown>, id: number): string {
  for (const key of TITLE_KEYS) {
    const found = text(item[key]);
    if (found) return found;
  }
  const first = Object.entries(item).find(([key, v]) => key !== 'meta' && text(v));
  return first ? String(first[1]).slice(0, 80) : `Item ${id}`;
}

/** "Select a page", "Select brew-guide pages", "Select products" */
export function pickerWords(target: ReferenceTarget, multiple: boolean): string {
  if (target.kind === 'collection') return multiple ? `Add from ${target.collection}` : `Select from ${target.collection}`;
  const what = target.pageType ? `${target.pageType} page` : 'page';
  return multiple ? `Add a ${what}` : `Select a ${what}`;
}
