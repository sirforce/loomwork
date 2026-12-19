/**
 * References to restricted items (spec 073). A public page that points at a members-only item must not say so:
 * the stored form of a page reference is its address, slug included. So before any fields leave the API, the
 * references in them to items this reader may not see are taken out: a single reference becomes null, an entry
 * in a list of references is dropped. This runs whether or not references are expanded (`levels=1` too), and on
 * the fields of every item the expander loads, which is what makes it hold at every depth.
 *
 * References to items that are merely unpublished are left as they are, as before.
 */
import { prisma } from '../../shared/database/client.js';
import { mayRead } from '../visitor-access/access.js';

interface FieldDef {
  key: string;
  type: string;
  reference_type?: string;
  collection_key?: string;
  component?: string;
  fields?: FieldDef[];
}
interface SchemaLike {
  fields?: FieldDef[];
  components?: Record<string, { fields?: FieldDef[] }>;
}

const PAGE_PATH = /^\/v2\/pages\/([^/]+)\/([^/]+)\/$/;
const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

type Ref = { kind: 'page'; slug: string } | { kind: 'item'; collection: string; id: number };
type Decide = (ref: Ref) => boolean; // true: keep

const pageRef = (v: unknown): Ref | null => {
  const m = typeof v === 'string' ? PAGE_PATH.exec(v) : null;
  return m ? { kind: 'page', slug: m[2]! } : null;
};

/** One walk, used twice: to collect the references (keeping all), then to take the hidden ones out. */
function walkObject(obj: Record<string, unknown>, defs: FieldDef[] | null, schema: SchemaLike, keep: Decide): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(obj)) {
    const def = defs?.find((d) => d.key === key);
    out[key] = def ? walkTyped(value, def, schema, keep) : walkUntyped(value, schema, keep);
  }
  return out;
}

function oneOrMany(value: unknown, refOf: (v: unknown) => Ref | null, keep: Decide): unknown {
  if (Array.isArray(value)) {
    return value.filter((v) => {
      const ref = refOf(v);
      return !ref || keep(ref);
    });
  }
  const ref = refOf(value);
  return ref && !keep(ref) ? null : value;
}

function walkUntyped(value: unknown, schema: SchemaLike, keep: Decide): unknown {
  if (typeof value === 'string') {
    const ref = pageRef(value);
    return ref && !keep(ref) ? null : value;
  }
  if (Array.isArray(value)) {
    const out: unknown[] = [];
    for (const v of value) {
      const ref = pageRef(v);
      if (ref) {
        if (keep(ref)) out.push(v);
      } else out.push(walkUntyped(v, schema, keep));
    }
    return out;
  }
  if (isObject(value)) return walkObject(value, null, schema, keep);
  return value;
}

function walkTyped(value: unknown, def: FieldDef, schema: SchemaLike, keep: Decide): unknown {
  switch (def.type) {
    case 'reference':
      if (def.reference_type === 'collection') {
        const collection = String(def.collection_key ?? '');
        return oneOrMany(value, (v) => (typeof v === 'number' && Number.isInteger(v) ? { kind: 'item', collection, id: v } : null), keep);
      }
      return oneOrMany(value, pageRef, keep);
    case 'repeater':
      return Array.isArray(value) ? value.map((row: unknown) => (isObject(row) ? walkObject(row, def.fields ?? [], schema, keep) : row)) : value;
    case 'component': {
      const fields = (typeof def.component === 'string' ? schema.components?.[def.component]?.fields : undefined) ?? def.fields ?? [];
      return isObject(value) ? walkObject(value, fields, schema, keep) : value;
    }
    case 'component_picker':
      return Array.isArray(value)
        ? value.map((entry: unknown) => {
            if (!isObject(entry) || typeof entry.type !== 'string' || !isObject(entry.fields)) return entry;
            return { ...entry, fields: walkObject(entry.fields, schema.components?.[entry.type]?.fields ?? [], schema, keep) };
          })
        : value;
    default:
      return value;
  }
}

const walk = (fields: Record<string, unknown>, schema: unknown, keep: Decide) => {
  const s = (schema ?? {}) as SchemaLike;
  return walkObject(fields, s.fields ?? null, s, keep);
};

export interface FieldsWithSchema {
  fields: Record<string, unknown>;
  schema: unknown;
}

/**
 * The fields of several items of one environment, with references to restricted items this reader may not see
 * taken out. At most two queries for the whole batch, none when there are no references. `preview` (a write key
 * with `preview=1`) sees everything and gets the fields back as they are.
 */
export async function hideRestrictedReferences<T extends FieldsWithSchema>(organizationId: string, entries: T[], preview: boolean): Promise<Array<Record<string, unknown>>> {
  if (preview) return entries.map((e) => e.fields);
  const slugs = new Set<string>();
  const items = new Map<string, Set<number>>();
  for (const entry of entries) {
    walk(entry.fields, entry.schema, (ref) => {
      if (ref.kind === 'page') slugs.add(ref.slug);
      else {
        if (!items.has(ref.collection)) items.set(ref.collection, new Set());
        items.get(ref.collection)!.add(ref.id);
      }
      return true;
    });
  }
  if (slugs.size === 0 && items.size === 0) return entries.map((e) => e.fields);

  const [pages, rows] = await Promise.all([
    slugs.size
      ? prisma.page.findMany({ where: { organizationId, slug: { in: [...slugs] }, accessMode: 'RESTRICTED' }, select: { slug: true, accessMode: true, accessTags: true } })
      : [],
    items.size
      ? prisma.collectionItem.findMany({
          where: { organizationId, accessMode: 'RESTRICTED', OR: [...items].map(([key, ids]) => ({ collection: { key }, numericId: { in: [...ids] } })) },
          select: { numericId: true, accessMode: true, accessTags: true, collection: { select: { key: true } } },
        })
      : [],
  ]);
  const hidden = new Set<string>();
  for (const page of pages) if (!mayRead(page, false)) hidden.add(`page:${page.slug}`);
  for (const row of rows) if (!mayRead(row, false)) hidden.add(`item:${row.collection.key}#${row.numericId}`);
  if (hidden.size === 0) return entries.map((e) => e.fields);

  const keep: Decide = (ref) => !hidden.has(ref.kind === 'page' ? `page:${ref.slug}` : `item:${ref.collection}#${ref.id}`);
  return entries.map((entry) => walk(entry.fields, entry.schema, keep));
}

/** As `hideRestrictedReferences`, for one item */
export async function hideRestrictedReferencesIn(organizationId: string, fields: Record<string, unknown>, schema: unknown, preview: boolean): Promise<Record<string, unknown>> {
  return (await hideRestrictedReferences(organizationId, [{ fields, schema }], preview))[0]!;
}

/**
 * Whether the environment has any restricted page or collection item (the two kinds a reference can point at).
 * One cheap query. Callers that would otherwise do work per item (the reference expander, search) ask once and
 * skip it all when the answer is no, which it is for every site that does not use members-only content.
 */
export async function hasRestrictedTargets(organizationId: string): Promise<boolean> {
  const rows = await prisma.$queryRaw<Array<{ any: boolean }>>`
    SELECT (EXISTS (SELECT 1 FROM "Page" WHERE "organizationId" = ${organizationId} AND "accessMode" = 'RESTRICTED')
         OR EXISTS (SELECT 1 FROM "CollectionItem" WHERE "organizationId" = ${organizationId} AND "accessMode" = 'RESTRICTED')) AS "any"`;
  return rows[0]?.any === true;
}

/**
 * Whether the text of these fields still holds `query`, as a search would see it: case-insensitive, anywhere in
 * the values. For search results whose fields had references taken out: a match that was only in what the reader
 * is not shown is not a match.
 */
export function fieldsHoldText(fields: Record<string, unknown>, query: string): boolean {
  const needle = JSON.stringify(query).slice(1, -1).toLowerCase();
  return needle === '' || JSON.stringify(fields).toLowerCase().includes(needle);
}
