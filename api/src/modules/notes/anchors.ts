/**
 * What a note is about (spec 071): the whole item, a field, or a position in the list a field holds. Pure.
 */
import type { NoteAnchor } from './notes.types.js';

export type AnchorKind = 'page' | 'post' | 'collection_item';

/** A post's fields are fixed, and always there. */
const POST_FIELDS = new Set(['title', 'slug', 'body', 'summary', 'featured_image']);

function read(source: unknown, path: string[]): unknown {
  let current: unknown = source;
  for (const part of path) {
    if (current === null || typeof current !== 'object' || Array.isArray(current)) return undefined;
    // Own keys only: "fields.constructor" is not a field
    if (!Object.prototype.hasOwnProperty.call(current, part)) return undefined;
    current = (current as Record<string, unknown>)[part];
  }
  return current;
}

/** The keys of the fields a page type or collection defines, or null when it defines none (or there is no type). */
export function schemaKeys(schema: unknown): Set<string> | null {
  const list = schema && typeof schema === 'object' ? (schema as { fields?: unknown }).fields : null;
  if (!Array.isArray(list)) return null;
  const keys = list.map((f) => (f && typeof f === 'object' ? (f as { key?: unknown }).key : null)).filter((k): k is string => typeof k === 'string');
  return keys.length ? new Set(keys) : null;
}

/**
 * Whether the anchor names something the item has.
 *
 * A field exists when its type defines it, filled in or not: "add a subtitle here" is a fair note on an empty
 * field, and a field taken out of the type is gone even while old content still holds a value for it. Without a
 * type to ask (a page with none, a type with no field list) the content decides. A nested key or a position in
 * a list is always looked up in the content.
 *
 * @param fields the `fields` of the item's newest version (pages and collection items)
 * @param defined the keys the item's type defines (see `schemaKeys`)
 */
export function anchorExists(kind: AnchorKind, fields: unknown, anchor: NoteAnchor, defined: Set<string> | null = null): boolean {
  if (kind === 'post') {
    // A post has no lists to point into
    return POST_FIELDS.has(anchor.field) && anchor.block === undefined;
  }
  let value: unknown;
  if (anchor.field === 'title' || anchor.field === 'slug') {
    if (kind !== 'page') return false;
    value = anchor.field;
  } else if (anchor.field.startsWith('fields.')) {
    const path = anchor.field.split('.').slice(1);
    if (defined && !defined.has(path[0]!)) return false;
    value = read(fields, path);
    // The type defines it and nothing deeper is asked for: it exists, whatever the content holds
    if (defined && path.length === 1 && anchor.block === undefined) return true;
    if (value === undefined) return false;
  } else {
    return false;
  }
  if (anchor.block === undefined) return true;
  return Array.isArray(value) && Number(anchor.block) < value.length;
}

/** The stored columns as an anchor, or null for a whole-item note. */
export function anchorOf(row: { anchorField: string | null; anchorBlock: string | null }): NoteAnchor | null {
  if (!row.anchorField) return null;
  return { field: row.anchorField, ...(row.anchorBlock !== null && { block: row.anchorBlock }) };
}
