/**
 * Copy and sync between environments (spec 078): what an environment holds, as a list of things with
 * checksums, and how two such lists compare. Pure: no database, no request.
 *
 * A checksum must come out the same for the same thing in two environments, so everything that belongs to an
 * environment is taken out before hashing:
 *  - a file's address becomes `media:<origin key>` (each environment stores its own copy);
 *  - a reference to a collection item becomes `item:<origin key>` (each environment numbers its own);
 *  - a product's stock is left out (stock never moves, see §6 of the spec);
 *  - version numbers, dates and ids are not part of it.
 * Only names and hashes leave this module: never a field's value.
 */
import { createHash } from 'node:crypto';
import { PRODUCTS_KEY } from '../commerce/catalog-template.js';
import { canonicalJson } from '../transfer/manifest.js';
import { remapFieldReferences, type RefMaps } from '../transfer/remap-references.js';
import type { Schema } from '../content-model/groups.js';
import { componentsOf, definitionOf, namesIn, sameDefinition, usedBy } from '../content-model/library.js';
import type { LoomworkPackage } from '../transfer/package.types.js';

export const SYNC_KINDS = ['page', 'post', 'item', 'media', 'form', 'component', 'page_type', 'collection', 'author', 'redirect', 'banner', 'theme'] as const;
export type SyncKind = (typeof SYNC_KINDS)[number];
/** Kinds a person works on: the others are what those need, or settings */
export const CONTENT_SYNC_KINDS: readonly SyncKind[] = ['page', 'post', 'item'];

export interface SyncEntry {
  /** `<kind>:<origin key>` for pages, posts, items and files; `<kind>:<name>` for the rest; `theme` */
  key: string;
  kind: SyncKind;
  title: string;
  detail: string;
  status: string;
  /** What to pair by when the two sides do not share a key yet (things made before origin keys, or by hand) */
  natural: string | null;
  checksum: string;
  /** Hash of the published text, and of the draft over it */
  live: string | null;
  draft: string | null;
  /** Name of each part -> hash, to say which parts differ */
  parts: Record<string, string>;
  /** Collection key, for items */
  collection?: string;
  /** Keys of the things this one shows or refers to */
  uses: string[];
}

export interface SyncEnvironment {
  slug: string;
  name: string;
  /** Admin UI environment id */
  id: string | null;
  tenant: string | null;
  installation: string;
}

export interface SyncManifest {
  format: 'loomwork-sync-manifest';
  version: 1;
  made_at: string;
  environment: SyncEnvironment;
  entries: SyncEntry[];
}

const hash = (text: string) => createHash('sha256').update(text).digest('hex').slice(0, 24);
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const ORIGIN = /^[A-Za-z0-9_-]{8,64}$/;
const keyOf = (kind: SyncKind, name: unknown): string | null => (typeof name === 'string' && name.length > 0 && name.length <= 300 ? `${kind}:${name}` : null);

/** Everything a package's checksums need to know about the environment it describes */
export interface Lookups {
  /** File address -> media key */
  media: Map<string, string>;
  /** Collection key -> the item's number there -> item key */
  items: Map<string, Map<number, string>>;
  /** `<page type or *>/<slug>` -> page key */
  pages: Map<string, string>;
  schemas: { pageTypes: Map<string, unknown>; collections: Map<string, unknown> };
}

export function lookupsOf(pkg: LoomworkPackage): Lookups {
  const media = new Map<string, string>();
  for (const m of pkg.media ?? []) if (typeof m.origin_key === 'string' && ORIGIN.test(m.origin_key) && m.url.length > 8) media.set(m.url, `media:${m.origin_key}`);
  const items = new Map<string, Map<number, string>>();
  for (const i of pkg.collection_items ?? []) {
    if (typeof i.origin_key !== 'string' || !ORIGIN.test(i.origin_key)) continue;
    if (!items.has(i.collection)) items.set(i.collection, new Map());
    items.get(i.collection)!.set(i.ref, `item:${i.origin_key}`);
  }
  const pages = new Map<string, string>();
  for (const p of pkg.pages ?? []) if (typeof p.origin_key === 'string' && ORIGIN.test(p.origin_key)) pages.set(`${p.page_type ?? '*'}/${p.slug}`, `page:${p.origin_key}`);
  return {
    media,
    items,
    pages,
    schemas: {
      pageTypes: new Map((pkg.page_types ?? []).map((t) => [t.slug, t.schema])),
      collections: new Map((pkg.collections ?? []).map((c) => [c.key, c.schema])),
    },
  };
}

const URL_LIKE = /https?:\/\/[^\s"'\\<>]+/g;
const PAGE_PATH = /\/v2\/pages\/([A-Za-z0-9_*-]+)\/([A-Za-z0-9_-]+)\//g;

/**
 * The text a thing is hashed by: canonical JSON with file addresses replaced. One pass over the text, whatever
 * the number of files (a replace per file would be the number of files times the size of the content).
 */
function portable(value: unknown, lookups: Lookups, uses: Set<string>): string {
  const text = canonicalJson(value);
  for (const m of text.matchAll(PAGE_PATH)) {
    const page = lookups.pages.get(`${m[1]}/${m[2]}`);
    if (page) uses.add(page);
  }
  if (lookups.media.size === 0) return text;
  return text.replace(URL_LIKE, (found) => {
    // The address may be followed by punctuation of the text around it: try it shorter until it is a file
    for (let end = found.length; end > 8; end--) {
      const key = lookups.media.get(found.slice(0, end));
      if (key) {
        uses.add(key);
        return key + found.slice(end);
      }
      if (found.length - end > 80) break;
    }
    return found;
  });
}

/** A Map that answers with item keys and remembers what was asked: references become keys in one walk */
function referenceMaps(lookups: Lookups, uses: Set<string>): RefMaps {
  const maps = new Map<string, Map<number, number>>();
  for (const [collection, numbers] of lookups.items) {
    const recording = new Map<number, string>(numbers);
    const get = recording.get.bind(recording);
    recording.get = (n: number): string | undefined => {
      const key: string | undefined = get(n);
      if (key) uses.add(key);
      return key;
    };
    // remapFieldReferences only passes values through: it never does arithmetic on what the map answers
    maps.set(collection, recording as unknown as Map<number, number>);
  }
  return maps;
}

/** A product without its stock: stock belongs to the environment (spec 078 §6) */
export function withoutStock(fields: Record<string, unknown>): Record<string, unknown> {
  const { stock: _stock, ...rest } = fields;
  if (Array.isArray(rest.variants)) {
    rest.variants = (rest.variants as unknown[]).map((v): unknown => {
      if (!isObj(v)) return v;
      const { stock: _s, ...variant } = v;
      return variant;
    });
  }
  return rest;
}

interface Version { locale: string; is_draft: boolean; [k: string]: unknown }

function contentEntry(
  base: Pick<SyncEntry, 'key' | 'kind' | 'detail' | 'status' | 'natural'> & { collection?: string },
  meta: Record<string, unknown>,
  versions: Version[],
  schema: unknown,
  lookups: Lookups,
  titleOf: (v: Version | undefined) => string
): SyncEntry {
  const uses = new Set<string>();
  const maps = referenceMaps(lookups, uses);
  const parts: Record<string, string> = {};
  const text = (v: unknown) => hash(portable(v, lookups, uses));
  for (const [name, value] of Object.entries(meta)) parts[name] = text(value ?? null);

  const sides: Record<'live' | 'draft', Record<string, unknown>> = { live: {}, draft: {} };
  // Per language, what is newest: the draft when there is one. Its parts are what a person would see differ.
  const newest = new Map<string, Record<string, unknown>>();
  for (const v of [...versions].sort((a, b) => Number(a.is_draft) - Number(b.is_draft))) {
    const { locale, is_draft, ...content } = v;
    if (isObj(content.fields)) {
      let fields = remapFieldReferences(content.fields, schema, maps);
      if (base.collection === PRODUCTS_KEY) fields = withoutStock(fields);
      content.fields = fields;
    }
    if (content.seo === null || content.seo === undefined) delete content.seo;
    sides[is_draft ? 'draft' : 'live'][locale] = content;
    newest.set(locale, content);
  }
  for (const [locale, content] of newest) {
    for (const [name, value] of Object.entries(content)) {
      if (name === 'fields' && isObj(value)) for (const [field, x] of Object.entries(value)) parts[`${locale}.fields.${field}`] = text(x);
      else parts[`${locale}.${name}`] = text(value ?? null);
    }
  }
  const live = Object.keys(sides.live).length ? text(sides.live) : null;
  const draft = Object.keys(sides.draft).length ? text(sides.draft) : null;
  const shown = versions.find((v) => !v.is_draft) ?? versions[0];
  return {
    ...base,
    title: titleOf(shown).slice(0, 200),
    checksum: hash(canonicalJson({ meta: Object.fromEntries(Object.keys(meta).map((k) => [k, parts[k]])), live, draft })),
    live,
    draft,
    parts,
    uses: [...uses].sort(),
  };
}

const firstText = (fields: unknown): string | null => {
  if (!isObj(fields)) return null;
  for (const key of ['title', 'name', 'question', 'label', 'heading', 'slug']) if (typeof fields[key] === 'string' && fields[key]) return fields[key];
  const any = Object.values(fields).find((v) => typeof v === 'string' && v.length > 0 && v.length <= 200);
  return (any as string | undefined) ?? null;
};

function simple(kind: SyncKind, name: string, title: string, detail: string, value: unknown, lookups: Lookups, status = ''): SyncEntry {
  const uses = new Set<string>();
  const checksum = hash(portable(value, lookups, uses));
  const parts: Record<string, string> = {};
  if (isObj(value)) for (const [part, x] of Object.entries(value)) parts[part] = hash(portable(x ?? null, lookups, uses));
  return { key: kind === 'theme' ? 'theme' : `${kind}:${name}`, kind, title: title.slice(0, 200), detail, status, natural: null, checksum, live: null, draft: null, parts, uses: [...uses].sort() };
}

/**
 * Every thing of a package that a sync can show. `lookups` are those of the whole environment: a package cut
 * down to a selection cannot say what its references point at.
 */
export function entriesOf(pkg: LoomworkPackage, lookups: Lookups = lookupsOf(pkg)): SyncEntry[] {
  const out: SyncEntry[] = [];
  for (const p of pkg.pages ?? []) {
    const key = keyOf('page', p.origin_key);
    if (!key) continue;
    // (Paired by address alone: an environment has one page per slug, whatever its type)
    out.push(contentEntry(
      { key, kind: 'page', detail: p.doc ? `docs · ${p.doc.workspace} ${p.doc.version} · ${p.doc.slug}` : `${p.page_type ?? 'no type'} · ${p.slug}`, status: p.status, natural: p.doc ? `doc:${p.doc.workspace}/${p.doc.version}/${p.doc.slug}` : p.slug },
      { status: p.status, access: p.access ?? null, slug: p.doc ? null : p.slug, page_type: p.page_type, doc: p.doc ?? null },
      p.versions, lookups.schemas.pageTypes.get(p.page_type ?? ''), lookups,
      (v) => (typeof v?.title === 'string' && v.title) || p.slug
    ));
  }
  for (const p of pkg.posts ?? []) {
    const key = keyOf('post', p.origin_key);
    if (!key) continue;
    out.push(contentEntry(
      { key, kind: 'post', detail: p.slug, status: p.status, natural: p.slug },
      { status: p.status, access: p.access ?? null, slug: p.slug, author: p.author, categories: p.categories, tags: p.tags },
      p.versions, undefined, lookups,
      (v) => (typeof v?.title === 'string' && v.title) || p.slug
    ));
    const entry = out[out.length - 1]!;
    entry.uses = [...new Set([...entry.uses, `author:${p.author}`])].sort();
  }
  for (const i of pkg.collection_items ?? []) {
    const key = keyOf('item', i.origin_key);
    if (!key) continue;
    const slug = i.versions.map((v) => v.fields?.slug).find((x): x is string => typeof x === 'string' && x.trim() !== '');
    const entry = contentEntry(
      { key, kind: 'item', detail: `${i.collection} · #${i.ref}`, status: i.status, natural: slug ? `${i.collection}/${slug}` : null, collection: i.collection },
      { status: i.status, access: i.access ?? null, collection: i.collection },
      i.versions, lookups.schemas.collections.get(i.collection), lookups,
      (v) => firstText(v?.fields) ?? `#${i.ref}`
    );
    out.push(entry);
  }
  for (const m of pkg.media ?? []) {
    const key = keyOf('media', m.origin_key);
    if (!key) continue;
    const facts = { filename: m.filename, size: m.size, mime_type: m.mime_type, credit: m.credit ?? null, creator: m.creator ?? null, creator_url: m.creator_url ?? null, license: m.license ?? null, license_url: m.license_url ?? null, acquire_license_page: m.acquire_license_page ?? null };
    const entry = simple('media', m.origin_key!, m.filename, `${m.mime_type} · ${m.size} bytes`, facts, { ...lookups, media: new Map() });
    entry.natural = `${m.filename}|${m.size}`;
    out.push(entry);
  }
  // A form's version counter is its environment's: the definitions are what is compared
  for (const f of pkg.forms ?? []) out.push(simple('form', f.key, f.name, f.key, { name: f.name, description: f.description, status: f.status, definition: f.definition, settings: f.settings, published: f.published?.definition ?? null }, lookups, f.status));
  const library = new Map((pkg.components ?? []).map((c) => [c.key, definitionOf(c)]));
  for (const [key, c] of library) {
    out.push(simple('component', key, c.name ?? key, key, { name: c.name ?? null, description: c.description ?? null, fields: c.fields }, lookups));
    out.at(-1)!.uses = [...namesIn(c.fields)].filter((k) => library.has(k)).map((k) => `component:${k}`).sort();
  }
  for (const t of pkg.page_types ?? []) {
    // The library's components are things of their own: a type differs only by definitions that are its alone
    const own = Object.entries(componentsOf(t.schema)).filter(([key, c]) => !library.has(key) || !sameDefinition(c, library.get(key)));
    const { components: _copies, ...schema } = (isObj(t.schema) ? t.schema : {}) as Schema;
    out.push(simple('page_type', t.slug, t.name, t.slug, { name: t.name, schema: { ...schema, ...(own.length && { components: Object.fromEntries(own) }) } }, lookups));
    out.at(-1)!.uses = [...usedBy(t.schema)].filter((k) => library.has(k)).map((k) => `component:${k}`).sort();
  }
  for (const c of pkg.collections ?? []) out.push(simple('collection', c.key, c.name, c.key, { name: c.name, schema: c.schema }, lookups));
  for (const a of pkg.authors ?? []) out.push(simple('author', a.slug, `${a.first_name} ${a.last_name}`.trim() || a.slug, a.slug, { ...a }, lookups));
  for (const r of pkg.redirects ?? []) out.push(simple('redirect', r.from, r.from, `to ${r.to}`, { to: r.to, status: r.status }, lookups));
  for (const b of pkg.site?.banners ?? []) if (isObj(b) && typeof b.id === 'string') out.push(simple('banner', b.id, (typeof b.title === 'string' && b.title) || b.message.slice(0, 80), b.id, b, lookups));
  if (pkg.site?.theme && Object.keys(pkg.site.theme).length) out.push(simple('theme', 'theme', 'Theme', 'colours, fonts and layout', pkg.site.theme, lookups));
  return out;
}

// ---------------------------------------------------------------- compare

export type SyncState =
  /** In the source, not here */
  | 'only_source'
  /** Here, not in the source */
  | 'only_target'
  | 'same'
  /** The source's text is here as a draft, waiting to be published */
  | 'pending'
  /** Changed in the source since the last sync; not here */
  | 'source_changed'
  /** Changed here since the last sync; not in the source: syncing would put the older text back */
  | 'target_changed'
  /** Changed on both sides since the last sync */
  | 'conflict'
  /** They differ and there was no sync to tell who changed */
  | 'different';

export interface Baseline { key: string; mine: string; theirs: string }

export interface ComparedThing {
  /** The key in the source (in the target for `only_target`) */
  key: string;
  /** The thing here, when it is known by another key: running a sync pairs the two for good */
  target_key?: string;
  paired_by?: 'name' | 'content';
  kind: SyncKind;
  title: string;
  detail: string;
  state: SyncState;
  /** Names of the parts that differ. Never their values. */
  changed: string[];
  source?: { status: string; title: string };
  target?: { status: string; title: string };
  collection?: string;
  uses?: string[];
}

function stateOf(source: SyncEntry, target: SyncEntry, baseline: Baseline | undefined): SyncState {
  if (source.checksum === target.checksum) return 'same';
  const arrived = source.live ?? source.draft;
  // (A thing that arrived new, with its history, has the same text among its earlier versions too)
  if (arrived && target.draft === arrived) return 'pending';
  if (!baseline) return 'different';
  const sourceChanged = baseline.theirs !== source.checksum;
  const targetChanged = baseline.mine !== target.checksum;
  if (sourceChanged && targetChanged) return 'conflict';
  if (sourceChanged) return 'source_changed';
  if (targetChanged) return 'target_changed';
  return 'different';
}

/**
 * How the source's things compare with the target's. Things are matched by key; what is left on both sides is
 * paired by name (a page's type and slug, a post's slug, an item's `slug` field, a file's name and size) and
 * then, for collection items that have no name, by identical content when exactly one on each side has it.
 */
export function compareEntries(source: SyncEntry[], target: SyncEntry[], baselines: Baseline[] = []): ComparedThing[] {
  const base = new Map(baselines.map((b) => [b.key, b]));
  const here = new Map(target.map((e) => [e.key, e]));
  const out: ComparedThing[] = [];
  const matched = new Set<string>();
  const loose: SyncEntry[] = [];

  const row = (s: SyncEntry, t: SyncEntry, pairedBy?: 'name' | 'content'): ComparedThing => {
    const state = stateOf(s, t, base.get(s.key));
    const changed = state === 'same' ? [] : [...new Set([...Object.keys(s.parts), ...Object.keys(t.parts)])].filter((name) => s.parts[name] !== t.parts[name]).sort();
    return {
      key: s.key, ...(t.key !== s.key && { target_key: t.key }), ...(pairedBy && { paired_by: pairedBy }), kind: s.kind, title: s.title, detail: s.detail, state, changed,
      source: { status: s.status, title: s.title }, target: { status: t.status, title: t.title },
      ...(s.collection && { collection: s.collection }), uses: s.uses,
    };
  };

  for (const s of source) {
    const t = here.get(s.key);
    if (t && t.kind === s.kind) {
      matched.add(t.key);
      out.push(row(s, t));
    } else loose.push(s);
  }

  const free = target.filter((t) => !matched.has(t.key));
  const index = (entries: SyncEntry[], by: (e: SyncEntry) => string | null) => {
    const map = new Map<string, SyncEntry[]>();
    for (const e of entries) {
      const name = by(e);
      if (name === null) continue;
      const id = `${e.kind}\n${name}`;
      map.set(id, [...(map.get(id) ?? []), e]);
    }
    return map;
  };
  const pair = (candidates: SyncEntry[], by: (e: SyncEntry) => string | null, how: 'name' | 'content'): SyncEntry[] => {
    const theirs = index(candidates, by);
    const mine = index(free.filter((t) => !matched.has(t.key)), by);
    const left: SyncEntry[] = [];
    for (const s of candidates) {
      const name = by(s);
      const id = `${s.kind}\n${name}`;
      const t = name !== null && theirs.get(id)?.length === 1 && mine.get(id)?.length === 1 ? mine.get(id)![0]! : null;
      if (t && !matched.has(t.key)) {
        matched.add(t.key);
        out.push(row(s, t, how));
      } else left.push(s);
    }
    return left;
  };
  let rest = pair(loose, (e) => e.natural, 'name');
  rest = pair(rest, (e) => (e.kind === 'item' && e.natural === null ? `${e.collection}\n${e.checksum}` : null), 'content');

  for (const s of rest) out.push({ key: s.key, kind: s.kind, title: s.title, detail: s.detail, state: 'only_source', changed: [], source: { status: s.status, title: s.title }, ...(s.collection && { collection: s.collection }), uses: s.uses });
  for (const t of target) {
    if (matched.has(t.key)) continue;
    out.push({ key: t.key, kind: t.kind, title: t.title, detail: t.detail, state: 'only_target', changed: [], target: { status: t.status, title: t.title }, ...(t.collection && { collection: t.collection }) });
  }
  return out;
}
