/**
 * Putting references back where copies of content were saved over them.
 *
 * A read of content expands references by default (`content/expand-references.ts`). A client that saves such a
 * read back stores the copy: it no longer follows its original, and it may hold text of a draft or a
 * members-only item. The editors of the Admin UI did this until December 2026.
 *
 * Versions are corrected in place, all of them: a restore of an older one must not bring the copies back, and a
 * draft waiting over a live item stays a draft. No hooks run, as for the other maintenance jobs.
 */
import { Prisma } from '@prisma/client';
import { prisma } from '../../shared/database/client.js';
import { emitContentEvent } from '../webhooks/content-events.js';
import { requestShareCards } from '../share-cards/request.js';

type Json = Record<string, unknown>;
type FieldDef = { key?: unknown; type?: unknown; reference_type?: unknown; collection_key?: unknown; component?: unknown; fields?: FieldDef[] };
interface SchemaLike { fields?: FieldDef[]; components?: Record<string, { fields?: FieldDef[] }> }
type Reference = string | number;
type PageCopy = Json & { slug: string; page_type: string | null };
type ItemCopy = Json & { meta: { id: number; collection: string } };

const isObject = (v: unknown): v is Json => !!v && typeof v === 'object' && !Array.isArray(v);
/** The two shapes the expander writes, and nothing looser: what only resembles one is somebody's content */
const isPageCopy = (v: unknown): v is PageCopy =>
  isObject(v) && typeof v.slug === 'string' && isObject(v.fields) && typeof v.locale === 'string' && 'title' in v && (v.page_type === null || typeof v.page_type === 'string');
const isItemCopy = (v: unknown): v is ItemCopy =>
  isObject(v) && isObject(v.meta) && Number.isInteger(v.meta.id) && typeof v.meta.collection === 'string' && typeof v.meta.locale === 'string';

/** Copies `fields`, giving each copy found where a reference belongs to `swap`; its answer takes the place. */
function walk(fields: Json, schema: SchemaLike | null, swap: (copy: Json, path: string) => unknown): Json {
  const list = (value: unknown, path: string, one: (v: unknown, path: string) => unknown) => (Array.isArray(value) ? value.map((v: unknown, i) => one(v, `${path}[${i}]`)) : one(value, path));
  const group = (obj: Json, defs: FieldDef[] | null, at: string): Json =>
    Object.fromEntries(Object.entries(obj).map(([key, value]) => {
      const def = defs?.find((d) => d.key === key);
      return [key, def ? typed(value, def, `${at}${key}`) : untyped(value, `${at}${key}`)];
    }));
  // Where no schema says what a value is, the expander replaces page paths only
  const untyped = (value: unknown, path: string): unknown => {
    if (isPageCopy(value)) return swap(value, path);
    if (Array.isArray(value)) return value.map((v: unknown, i) => untyped(v, `${path}[${i}]`));
    return isObject(value) ? group(value, null, `${path}.`) : value;
  };
  const typed = (value: unknown, def: FieldDef, path: string): unknown => {
    switch (def.type) {
      case 'reference':
        return list(value, path, (v, p) => ((def.reference_type === 'collection' ? isItemCopy(v) : isPageCopy(v)) ? swap(v as Json, p) : v));
      case 'repeater':
        return Array.isArray(value) ? value.map((row: unknown, i) => (isObject(row) ? group(row, def.fields ?? [], `${path}[${i}].`) : row)) : value;
      case 'component':
        return isObject(value) ? group(value, (typeof def.component === 'string' ? schema?.components?.[def.component]?.fields : undefined) ?? def.fields ?? [], `${path}.`) : value;
      case 'component_picker':
        return Array.isArray(value)
          ? value.map((entry: unknown, i) => (isObject(entry) && typeof entry.type === 'string' && isObject(entry.fields) ? { ...entry, fields: group(entry.fields, schema?.components?.[entry.type]?.fields ?? [], `${path}[${i}].`) } : entry))
          : value;
      default:
        return value;
    }
  };
  return group(fields, schema?.fields ?? null, '');
}

const NAMES = ['name', 'title', 'question', 'headline', 'label'];
const same = (a: Json, b: Json, key: string) => typeof a[key] === 'string' && a[key] !== '' && a[key] === b[key];
/** Whether a copy was made of an item with these fields: by its slug or SKU when both have one, else by a name */
function isCopyOf(copy: Json, fields: Json): boolean {
  for (const key of ['slug', 'sku']) if (typeof copy[key] === 'string' && typeof fields[key] === 'string') return same(copy, fields, key);
  return NAMES.some((key) => same(copy, fields, key));
}

/** Tells what copies were made of, in one environment. Remembers what it looked up. */
class Resolver {
  private pages = new Map<string, Promise<Reference | null>>();
  private items = new Map<string, Promise<Array<{ id: number; versions: Json[] }>>>();
  constructor(private organizationId: string) {}

  resolve(copy: Json): Promise<Reference | null> {
    return isItemCopy(copy) ? this.item(copy) : this.page(copy as PageCopy);
  }

  private page({ slug, page_type }: PageCopy): Promise<Reference | null> {
    const path = `/v2/pages/${page_type ?? '*'}/${slug}/`;
    let found = this.pages.get(path);
    if (!found) {
      found = prisma.page
        .findFirst({ where: { organizationId: this.organizationId, slug, deletedAt: null, docVersionId: null, ...(page_type === null ? { pageTypeId: null } : { pageType: { slug: page_type } }) }, select: { id: true } })
        .then((p) => (p ? path : null));
      this.pages.set(path, found);
    }
    return found;
  }

  /**
   * The number in a copy is right unless the copy came from another environment, where items have other numbers.
   * So the item with that number must also look like the copy, in any of its versions (it may have been renamed
   * since); otherwise the one item of the collection that does.
   */
  private async item(copy: ItemCopy): Promise<Reference | null> {
    const { id, collection } = copy.meta;
    let loaded = this.items.get(collection);
    if (!loaded) {
      loaded = prisma.collectionItem
        .findMany({ where: { organizationId: this.organizationId, deletedAt: null, collection: { key: collection } }, select: { numericId: true, versions: { select: { fields: true } } } })
        .then((rows) => rows.map((r) => ({ id: r.numericId, versions: r.versions.map((v) => (v.fields ?? {}) as Json) })));
      this.items.set(collection, loaded);
    }
    const alike = (await loaded).filter((i) => i.versions.some((fields) => isCopyOf(copy, fields)));
    if (alike.some((i) => i.id === id)) return id;
    return alike.length === 1 ? alike[0]!.id : null;
  }
}

interface VersionRow { id: string; locale: string; fields: Json }
interface Change {
  versions: number;
  /** Of the newest version with copies, per language */
  references: Array<{ locale: string; path: string; to: Reference }>;
  unresolved: Array<{ locale: string; path: string }>;
  status: string;
  id: string;
}
export type ItemChange = Change & ({ type: 'page'; page_type: string | null; slug: string } | { type: 'collection_item'; collection: string; item: number });

const BATCH = 200;

export async function repairReferences(organizationId: string, apply: boolean) {
  const resolver = new Resolver(organizationId);
  const counts = { applied: apply, items: 0, versions: 0, references: 0, unresolved: 0 };
  const changes: ItemChange[] = [];

  /** `versions`: newest first */
  async function mend(versions: VersionRow[], schema: unknown): Promise<{ change: Omit<Change, 'id' | 'status'>; updates: Array<{ id: string; fields: Json }> } | null> {
    const change: Omit<Change, 'id' | 'status'> = { versions: 0, references: [], unresolved: [] };
    const updates: Array<{ id: string; fields: Json }> = [];
    const told = new Set<string>();
    for (const v of versions) {
      const copies: Json[] = [];
      walk(v.fields, schema as SchemaLike | null, (copy) => (copies.push(copy), copy));
      if (!copies.length) continue;
      const to = new Map<Json, Reference | null>();
      for (const copy of copies) to.set(copy, await resolver.resolve(copy));
      const tell = !told.has(v.locale);
      told.add(v.locale);
      const fields = walk(v.fields, schema as SchemaLike | null, (copy, path) => {
        const reference = to.get(copy) ?? null;
        if (tell) {
          if (reference === null) change.unresolved.push({ locale: v.locale, path });
          else change.references.push({ locale: v.locale, path, to: reference });
        }
        return reference ?? copy;
      });
      const mended = [...to.values()].filter((r) => r !== null).length;
      counts.references += mended;
      counts.unresolved += copies.length - mended;
      if (mended) updates.push({ id: v.id, fields });
    }
    if (!told.size) return null;
    change.versions = updates.length;
    counts.items += 1;
    counts.versions += updates.length;
    return { change, updates };
  }

  const newestFirst = { select: { id: true, locale: true, fields: true }, orderBy: { versionNumber: 'desc' as const } };
  const rows = (versions: Array<{ id: string; locale: string; fields: unknown }>) => versions.map((v) => ({ ...v, fields: (v.fields ?? {}) as Json }));

  for (let after = ''; ; ) {
    const pages = await prisma.page.findMany({
      where: { organizationId, deletedAt: null, id: { gt: after } },
      select: { id: true, slug: true, status: true, pageType: { select: { slug: true, schema: true } }, versions: newestFirst },
      orderBy: { id: 'asc' }, take: BATCH,
    });
    for (const p of pages) {
      const done = await mend(rows(p.versions), p.pageType?.schema ?? null);
      if (!done) continue;
      if (apply && done.updates.length) {
        await prisma.$transaction(done.updates.map((u) => prisma.pageVersion.update({ where: { id: u.id }, data: { fields: u.fields as Prisma.InputJsonValue } })));
        if (p.status === 'PUBLISHED') await emitContentEvent(organizationId, 'page', { action: 'updated', status: 'published' }, { slug: p.slug, page_type: p.pageType?.slug ?? null });
      }
      changes.push({ type: 'page', id: p.id, page_type: p.pageType?.slug ?? null, slug: p.slug, status: p.status.toLowerCase(), ...done.change });
    }
    if (pages.length < BATCH) break;
    after = pages.at(-1)!.id;
  }

  for (let after = ''; ; ) {
    const items = await prisma.collectionItem.findMany({
      where: { organizationId, deletedAt: null, id: { gt: after } },
      select: { id: true, numericId: true, status: true, collection: { select: { key: true, schema: true } }, versions: newestFirst },
      orderBy: { id: 'asc' }, take: BATCH,
    });
    for (const i of items) {
      const done = await mend(rows(i.versions), i.collection.schema);
      if (!done) continue;
      if (apply && done.updates.length) {
        await prisma.$transaction(done.updates.map((u) => prisma.collectionItemVersion.update({ where: { id: u.id }, data: { fields: u.fields as Prisma.InputJsonValue } })));
        if (i.status === 'PUBLISHED') await emitContentEvent(organizationId, 'collection_item', { action: 'updated', status: 'published' }, { collection: i.collection.key, id: i.numericId });
      }
      changes.push({ type: 'collection_item', id: i.id, collection: i.collection.key, item: i.numericId, status: i.status.toLowerCase(), ...done.change });
    }
    if (items.length < BATCH) break;
    after = items.at(-1)!.id;
  }

  if (apply && counts.versions) void requestShareCards(organizationId);
  return { ...counts, changes };
}
