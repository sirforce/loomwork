/**
 * What a page type or collection may be made of (spec 079): one definition of a field for page types,
 * collections and the components of a page type.
 *
 * A schema is kept whole or refused. Nothing in it is dropped: a property nobody knows is an error that names
 * it, and nothing is added either, so what is read back is what was sent.
 */
import { z } from 'zod';
import type { Prisma } from '@prisma/client';
import { prisma } from '../../shared/database/client.js';
import { ApiError } from '../../shared/errors/api-error.js';
import { strictTypeSeoConfigSchema } from '../seo/seo.schemas.js';

const COLLECTION_FIELD_TYPES = ['short_text', 'long_text', 'wysiwyg', 'number', 'date', 'dropdown', 'boolean', 'media', 'reference', 'repeater'] as const;
const PAGE_FIELD_TYPES = [...COLLECTION_FIELD_TYPES, 'component', 'component_picker'] as const;

export const componentKey = z.string().min(1).max(100).regex(/^[a-z][a-z0-9_-]*$/);

export interface FieldDefinition {
  key: string;
  type: (typeof PAGE_FIELD_TYPES)[number];
  collection_key?: string | undefined;
  page_type?: string | undefined;
  component?: string | undefined;
  components?: string[] | undefined;
  fields?: FieldDefinition[] | undefined;
  [property: string]: unknown;
}

const fieldBase = z.strictObject({
  key: z.string().min(1).max(100).regex(/^[a-z][a-z0-9_]*$/),
  /** What editors see above the field. Left out: the key, made readable. */
  name: z.string().trim().max(200).optional(),
  description: z.string().max(1000).optional(),
  placeholder: z.string().max(200).optional(),
  required: z.boolean().optional(),
  default: z.unknown().optional(),
  /** Text: the most characters the editor takes */
  maxLength: z.number().int().positive().optional(),
  /** Numbers */
  min: z.number().optional(),
  max: z.number().optional(),
  /** Display hint: "money" is an integer in minor units (spec 057), with `currency` as its default */
  format: z.string().max(50).optional(),
  currency: z.string().max(10).optional(),
  /** Dropdown choices */
  options: z.array(z.union([z.string(), z.strictObject({ label: z.string(), value: z.string() })])).optional(),
  /** Media and references: a list */
  multiple: z.boolean().optional(),
  allowedTypes: z.array(z.string()).optional(),
  reference_type: z.enum(['page', 'collection']).optional(),
  collection_key: z.string().optional(),
  page_type: z.string().optional(),
  /** Older schemas: "pages" or a collection key */
  reference: z.string().optional(),
});

/** Lists inside lists: more than any editor can show, and what the database can store has an end too */
export const MAX_FIELD_DEPTH = 10;
function tooDeep(fields: unknown, left = MAX_FIELD_DEPTH): boolean {
  if (!Array.isArray(fields)) return false;
  if (left === 0) return true;
  return fields.some((f) => typeof f === 'object' && f !== null && tooDeep((f as { fields?: unknown }).fields, left - 1));
}
/** A list of fields, looked at for depth before anything walks all of it */
const fieldList = <T extends z.ZodType>(field: T) =>
  z.unknown()
    .transform((value, ctx) => {
      if (!tooDeep(value)) return value;
      ctx.issues.push({ code: 'custom', message: `Fields can be nested ${MAX_FIELD_DEPTH} levels deep at most`, input: undefined });
      return z.NEVER;
    })
    .pipe(z.array(field));

const collectionField: z.ZodType<FieldDefinition> = fieldBase.extend({
  type: z.enum(COLLECTION_FIELD_TYPES),
  /** What each entry of a repeater holds */
  fields: z.lazy(() => z.array(collectionField)).optional(),
});

const pageField: z.ZodType<FieldDefinition> = fieldBase.extend({
  type: z.enum(PAGE_FIELD_TYPES),
  /** What each entry of a repeater, or an unnamed component, holds */
  fields: z.lazy(() => z.array(pageField)).optional(),
  /** Component fields: the component, by its key in the schema's `components` */
  component: componentKey.optional(),
  /** Component pickers: the components it offers, by key */
  components: z.array(componentKey).optional(),
});

export const componentDefinition = z.strictObject({
  name: z.string().trim().max(200).optional(),
  description: z.string().max(1000).optional(),
  fields: fieldList(pageField),
});

/** Collections have no components. */
/** Which version of each library component a page type's copies were read at */
export const componentVersionsSchema = z.record(componentKey, z.number().int().min(0).max(1_000_000));

export const collectionSchemaDefinition = z.strictObject({
  fields: fieldList(collectionField),
  /** SEO defaults for this type (spec 039) */
  seo: strictTypeSeoConfigSchema.optional(),
});

export const pageTypeSchemaDefinition = z.strictObject({
  fields: fieldList(pageField),
  /** The blocks its component fields and pickers use, by key */
  components: z.record(componentKey, componentDefinition).optional(),
  /** SEO defaults for this type (spec 039) */
  seo: strictTypeSeoConfigSchema.optional(),
});

type AnySchema = { fields: FieldDefinition[]; components?: Record<string, { fields: FieldDefinition[] }> | undefined };

/** ["schema", "fields", 2, "colour"] → "schema.fields[2].colour" */
function pathOf(path: ReadonlyArray<PropertyKey>): string {
  return path.reduce<string>((out, part) => (typeof part === 'number' ? `${out}[${part}]` : out ? `${out}.${String(part)}` : String(part)), '');
}

/** What is wrong with a request body, by the path of each thing that is wrong. */
export function problemsByPath(error: z.ZodError): Record<string, string[]> {
  const errors: Record<string, string[]> = {};
  const add = (path: ReadonlyArray<PropertyKey>, message: string) => (errors[pathOf(path) || 'body'] ??= []).push(message);
  for (const issue of error.issues) {
    if (issue.code === 'unrecognized_keys') for (const key of issue.keys) add([...issue.path, key], 'Unknown property');
    else add(issue.path, issue.message);
  }
  return errors;
}

type Kind = 'component' | 'collection' | 'page_type';
interface Reference {
  path: string;
  kind: Kind;
  name: string;
}

function referencesIn(schema: Partial<AnySchema> | null | undefined): Reference[] {
  const found: Reference[] = [];
  const walk = (fields: unknown, at: string) => {
    if (!Array.isArray(fields)) return;
    (fields as Array<Partial<FieldDefinition> | null>).forEach((f, i) => {
      if (!f) return;
      const path = `${at}[${i}]`;
      if (f.collection_key) found.push({ path: `${path}.collection_key`, kind: 'collection', name: f.collection_key });
      // "*" is pages of any type
      if (f.page_type && f.page_type !== '*') found.push({ path: `${path}.page_type`, kind: 'page_type', name: f.page_type });
      if (f.component) found.push({ path: `${path}.component`, kind: 'component', name: f.component });
      if (Array.isArray(f.components)) f.components.forEach((name, n) => found.push({ path: `${path}.components[${n}]`, kind: 'component', name }));
      walk(f.fields, `${path}.fields`);
    });
  };
  walk(schema?.fields, 'schema.fields');
  for (const [key, component] of Object.entries(schema?.components ?? {})) walk(component?.fields, `schema.components.${key}.fields`);
  return found;
}

const LABEL: Record<Kind, string> = { component: 'component', collection: 'collection', page_type: 'page type' };

/**
 * Refuse a schema that names a component, collection or page type that does not exist in this environment.
 *
 * One the stored schema already named is let through: what it pointed at was deleted since, and a save of
 * something else must not be refused for it. A component is not: its definition is in the same schema.
 */
export async function assertReferencesExist(
  organizationId: string,
  self: { kind: 'collection' | 'page_type'; name: string },
  schema: AnySchema,
  stored: unknown = null,
  db: Pick<Prisma.TransactionClient, 'collection' | 'pageType'> = prisma
): Promise<void> {
  const references = referencesIn(schema);
  if (!references.length) return;
  const named = (kind: Kind) => [...new Set(references.filter((r) => r.kind === kind).map((r) => r.name))];
  const [collections, pageTypes] = await Promise.all([
    named('collection').length ? db.collection.findMany({ where: { organizationId, key: { in: named('collection') } }, select: { key: true } }) : [],
    named('page_type').length ? db.pageType.findMany({ where: { organizationId, slug: { in: named('page_type') } }, select: { slug: true } }) : [],
  ]);
  const known: Record<Kind, Set<string>> = {
    component: new Set(Object.keys(schema.components ?? {})),
    collection: new Set(collections.map((c) => c.key)),
    page_type: new Set(pageTypes.map((t) => t.slug)),
  };
  known[self.kind].add(self.name);
  for (const r of referencesIn(stored as Partial<AnySchema> | null)) if (r.kind !== 'component') known[r.kind].add(r.name);

  const errors: Record<string, string[]> = {};
  for (const r of references) if (!known[r.kind].has(r.name)) errors[r.path] = [`There is no ${LABEL[r.kind]} "${r.name}"`];
  if (Object.keys(errors).length) throw ApiError.validationError(errors);
}
