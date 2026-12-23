/**
 * Granular restore (spec 064 §7.5): what a package holds, item by item, compared with the environment as it is
 * now, and a package cut down to the items someone picked.
 *
 * Browsing is made for large backups: one kind at a time, searched and filtered on the server, a page of rows
 * per request, and "every selector that matches" for selecting all without loading all.
 */
import { componentsFor } from './components.js';
import { ApiError } from '../../shared/errors/api-error.js';
import { exportPackage } from './export.service.js';
import { canonicalJson } from './manifest.js';
import { CONTENT_KINDS, PACKAGE_FORMAT, type ContentKind, type LoomworkPackage } from './package.types.js';

/** The kinds single items can be picked from. The others come along as what picked items need. */
export const PICKABLE_KINDS = ['pages', 'posts', 'collection_items', 'media', 'forms'] as const;
export type PickableKind = (typeof PICKABLE_KINDS)[number];
/** How an item in the package compares with the environment now. */
export type ItemState = 'missing' | 'different' | 'same';

export interface ContentsItem {
  /** What to send back to restore this item */
  selector: string;
  kind: PickableKind;
  title: string;
  detail: string;
  status: string;
  state: ItemState;
}

export interface ContentsQuery {
  kind?: PickableKind | undefined;
  q?: string | undefined;
  state?: ItemState | undefined;
  offset?: number | undefined;
  limit?: number | undefined;
  /** Return every matching selector (for "select all") instead of a page of rows */
  selectorsOnly?: boolean | undefined;
}

export interface ContentsResult {
  kinds: Array<{ kind: PickableKind; total: number; missing: number; different: number; same: number }>;
  items: ContentsItem[];
  selectors?: string[];
  total: number;
  offset: number;
  limit: number;
}

export const MAX_PICK = 5000;

type Entry = ContentsItem & { compare: string };
const firstText = (fields: Record<string, unknown> | undefined): string | null => {
  if (!fields) return null;
  for (const key of ['title', 'name', 'question', 'label', 'heading', 'slug']) if (typeof fields[key] === 'string' && fields[key]) return fields[key];
  const any = Object.values(fields).find((v) => typeof v === 'string' && v.length > 0 && v.length <= 200);
  return (any as string | undefined) ?? null;
};
const bytes = (n: number) => (n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : n >= 1024 ? `${Math.round(n / 1024)} KB` : `${n} B`);

/** Every pickable item of a package, with the text it is compared by. */
function entriesOf(pkg: LoomworkPackage): Array<Omit<Entry, 'state'>> {
  const out: Array<Omit<Entry, 'state'>> = [];
  for (const p of pkg.pages ?? []) {
    const v = p.versions?.find((x) => !x.is_draft) ?? p.versions?.[0];
    out.push({ selector: `page:${p.page_type ?? '*'}/${p.slug}`, kind: 'pages', title: v?.title || p.slug, detail: `${p.page_type ?? 'no type'} · ${p.slug}`, status: p.status, compare: canonicalJson(p) });
  }
  for (const p of pkg.posts ?? []) {
    const v = p.versions?.find((x) => !x.is_draft) ?? p.versions?.[0];
    out.push({ selector: `post:${p.slug}`, kind: 'posts', title: v?.title || p.slug, detail: p.slug, status: p.status, compare: canonicalJson(p) });
  }
  for (const i of pkg.collection_items ?? []) {
    const v = i.versions?.find((x) => !x.is_draft) ?? i.versions?.[0];
    out.push({ selector: `collection_item:${i.collection}/${i.ref}`, kind: 'collection_items', title: firstText(v?.fields) ?? `#${i.ref}`, detail: `${i.collection} · #${i.ref}`, status: i.status, compare: canonicalJson(i) });
  }
  for (const m of pkg.media ?? []) {
    out.push({ selector: `media:${m.ref}`, kind: 'media', title: m.filename, detail: `${m.mime_type} · ${bytes(m.size)}`, status: '', compare: canonicalJson({ filename: m.filename, size: m.size, mime_type: m.mime_type }) });
  }
  for (const f of pkg.forms ?? []) {
    out.push({ selector: `form:${f.key}`, kind: 'forms', title: f.name, detail: f.key, status: f.status, compare: canonicalJson(f) });
  }
  return out;
}

/** What a package holds, compared with the environment now. Changes nothing. */
export async function packageContents(organizationId: string, pkg: LoomworkPackage, query: ContentsQuery = {}): Promise<ContentsResult> {
  const now = new Map(entriesOf(await exportPackage(organizationId, { includeMedia: 'reference' })).map((e) => [e.selector, e.compare]));
  const all: Entry[] = entriesOf(pkg).map((e) => {
    const mine = now.get(e.selector);
    return { ...e, state: mine === undefined ? 'missing' : mine === e.compare ? 'same' : 'different' };
  });

  const kinds = PICKABLE_KINDS.map((kind) => {
    const of = all.filter((e) => e.kind === kind);
    const count = (s: ItemState) => of.filter((e) => e.state === s).length;
    return { kind, total: of.length, missing: count('missing'), different: count('different'), same: count('same') };
  });

  const q = query.q?.trim().toLowerCase();
  const matching = all.filter(
    (e) => (!query.kind || e.kind === query.kind) && (!query.state || e.state === query.state) && (!q || e.title.toLowerCase().includes(q) || e.detail.toLowerCase().includes(q))
  );
  const limit = Math.min(Math.max(Math.trunc(query.limit ?? 50), 1), 200);
  const offset = Math.max(Math.trunc(query.offset ?? 0), 0);
  if (query.selectorsOnly) {
    return { kinds, items: [], selectors: matching.slice(0, MAX_PICK).map((e) => e.selector), total: matching.length, offset: 0, limit: MAX_PICK };
  }
  return { kinds, items: matching.slice(offset, offset + limit).map(({ compare: _c, ...item }) => item), total: matching.length, offset, limit };
}

function collectStrings(value: unknown, out: string[] = []): string[] {
  if (typeof value === 'string') out.push(value);
  else if (Array.isArray(value)) value.forEach((v) => collectStrings(v, out));
  else if (value && typeof value === 'object') Object.values(value).forEach((v) => collectStrings(v, out));
  return out;
}

/**
 * The package cut down to the picked items and what they need: a page's type, an item's collection, a post's
 * author, categories and tags, and the media any of them shows. Nothing else: no settings, no integrations, no
 * history, no encrypted sections. A selector the package does not have is refused, so nobody believes something
 * was restored that was not there.
 */
export function pickFromPackage(pkg: LoomworkPackage, selectors: string[]): LoomworkPackage {
  if (!Array.isArray(selectors) || selectors.length === 0) throw ApiError.validationError({ items: ['Choose at least one item to restore'] });
  if (selectors.length > MAX_PICK) throw ApiError.validationError({ items: [`Choose at most ${MAX_PICK} items at a time`] });
  const wanted = new Set(selectors.map((s) => s.trim()));
  const known = new Set(entriesOf(pkg).map((e) => e.selector));
  const wholeKinds = new Set([...wanted].filter((s) => (CONTENT_KINDS as readonly string[]).includes(s)) as ContentKind[]);
  const unknown = [...wanted].filter((s) => !known.has(s) && !wholeKinds.has(s as ContentKind));
  if (unknown.length) {
    throw ApiError.validationError({ items: [`Not in this package: ${unknown.slice(0, 5).join(', ')}${unknown.length > 5 ? ` and ${unknown.length - 5} more` : ''}`] });
  }
  const has = (kind: ContentKind, selector: string) => wholeKinds.has(kind) || wanted.has(selector);

  const pages = (pkg.pages ?? []).filter((p) => has('pages', `page:${p.page_type ?? '*'}/${p.slug}`));
  const posts = (pkg.posts ?? []).filter((p) => has('posts', `post:${p.slug}`));
  const items = (pkg.collection_items ?? []).filter((i) => has('collection_items', `collection_item:${i.collection}/${i.ref}`));
  const forms = (pkg.forms ?? []).filter((f) => has('forms', `form:${f.key}`));
  const authors = (pkg.authors ?? []).filter((a) => wholeKinds.has('authors') || posts.some((p) => p.author === a.slug));

  const used = collectStrings({ pages, posts, items, authors });
  const media = (pkg.media ?? []).filter((m) => has('media', `media:${m.ref}`) || (m.url.length > 1 && used.some((s) => s.includes(m.url))));

  const page_types = (pkg.page_types ?? []).filter((t) => wholeKinds.has('page_types') || pages.some((p) => p.page_type === t.slug));
  const components = wholeKinds.has('page_types') ? (pkg.components ?? []) : componentsFor(pkg.components, page_types);

  return {
    format: PACKAGE_FORMAT,
    version: 1,
    exported_at: pkg.exported_at,
    source: pkg.source,
    scope: { kind: 'selection', items: [...wanted] },
    page_types,
    ...(components.length > 0 && { components }),
    collections: (pkg.collections ?? []).filter((c) => wholeKinds.has('collections') || items.some((i) => i.collection === c.key)),
    authors,
    categories: (pkg.categories ?? []).filter((c) => wholeKinds.has('categories') || posts.some((p) => p.categories?.includes(c.slug))),
    tags: (pkg.tags ?? []).filter((t) => wholeKinds.has('tags') || posts.some((p) => p.tags?.includes(t.slug))),
    pages,
    posts,
    collection_items: items,
    media,
    redirects: wholeKinds.has('redirects') ? (pkg.redirects ?? []) : [],
    forms,
  };
}
