/**
 * The content model codegen works from: page types and collections (with their field schemas) and
 * published forms. Read from the API or from a JSON file (a sample set's schema.json, an export, or a
 * file you write by hand).
 */

/** Field types of page type and collection schemas (api/src/modules/admin/page-types.routes.ts). */
export const SCHEMA_FIELD_TYPES = [
  'short_text',
  'long_text',
  'wysiwyg',
  'number',
  'date',
  'dropdown',
  'boolean',
  'media',
  'reference',
  'component',
  'component_picker',
  'repeater',
] as const;

export interface SchemaField {
  key: string;
  name?: string;
  type: string;
  required?: boolean;
  multiple?: boolean;
  reference_type?: 'page' | 'collection';
  page_type?: string;
  collection_key?: string;
  options?: Array<string | { label?: string; value: string }>;
  /** Repeater rows, or an inline component's fields. */
  fields?: SchemaField[];
  /** Component field: the name of a component in the schema's `components`. */
  component?: string;
  /** Component picker: which components are allowed (default: all of the schema's). */
  components?: string[];
}

export interface ContentSchema {
  fields?: SchemaField[];
  components?: Record<string, { name?: string; fields?: SchemaField[] }>;
}

export interface PageTypeModel {
  slug: string;
  name: string;
  schema: ContentSchema;
}

export interface CollectionModel {
  key: string;
  name: string;
  schema: ContentSchema;
}

/** A form field (the parts of `@loomwork-cms/forms`' Field that decide the answer's type). */
export interface FormFieldModel {
  key: string;
  type: string;
  label?: string;
  required?: boolean;
  options?: Array<{ value: string; label?: string }>;
  parts?: string[];
  show_if?: unknown;
  admin_only?: boolean;
}

export interface FormModel {
  key: string;
  name: string;
  definition: { fields: FormFieldModel[] };
}

export interface ContentModel {
  pageTypes: PageTypeModel[];
  collections: CollectionModel[];
  forms: FormModel[];
}

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const str = (v: unknown) => (typeof v === 'string' ? v : undefined);
const byKey = <T>(get: (t: T) => string) => (a: T, b: T) => (get(a) < get(b) ? -1 : get(a) > get(b) ? 1 : 0);

function schemaOf(v: unknown): ContentSchema {
  return isObject(v) ? (v as ContentSchema) : {};
}

function formOf(v: unknown): FormModel | null {
  if (!isObject(v)) return null;
  const key = str(v.key);
  if (!key) return null;
  const definition = isObject(v.definition) ? v.definition : {};
  const fields = Array.isArray(definition.fields) ? (definition.fields as FormFieldModel[]) : [];
  return { key, name: str(v.name) ?? key, definition: { fields } };
}

/**
 * Accepts `{ page_types, collections, forms }` (snake case, as a sample set's schema.json), or
 * `{ pageTypes, collections, forms }`. Everything is sorted, so the output does not depend on API order.
 */
export function normalizeModel(input: unknown): ContentModel {
  if (!isObject(input)) throw new Error('Content model must be a JSON object with page_types and collections');
  const rawPageTypes = (input.page_types ?? input.pageTypes ?? []) as unknown[];
  const rawCollections = (input.collections ?? []) as unknown[];
  const rawForms = (input.forms ?? []) as unknown[];
  const pageTypes = rawPageTypes.filter(isObject).flatMap((p) => {
    const slug = str(p.slug);
    return slug ? [{ slug, name: str(p.name) ?? slug, schema: schemaOf(p.schema) }] : [];
  });
  const collections = rawCollections.filter(isObject).flatMap((c) => {
    const key = str(c.key);
    return key ? [{ key, name: str(c.name) ?? key, schema: schemaOf(c.schema) }] : [];
  });
  const forms = rawForms.map(formOf).filter((f): f is FormModel => !!f);
  return {
    pageTypes: pageTypes.sort(byKey((p) => p.slug)),
    collections: collections.sort(byKey((c) => c.key)),
    forms: forms.sort(byKey((f) => f.key)),
  };
}

/** Option values of a dropdown or choice field (strings or `{ value }` objects). */
export function optionValues(options: SchemaField['options'] | FormFieldModel['options']): string[] {
  return (options ?? []).map((o) => (typeof o === 'string' ? o : o.value)).filter((v): v is string => typeof v === 'string');
}

/** Components a component picker allows, sorted, with their definitions when known. */
export function pickerComponents(field: SchemaField, schema: ContentSchema): string[] {
  const names = field.components?.length ? field.components : Object.keys(schema.components ?? {});
  return [...new Set(names)].sort();
}

/** Form fields that produce answers: not display blocks, not Admin-only. */
export const DISPLAY_FORM_TYPES = new Set(['statement', 'heading', 'section']);
export const answerFields = (form: FormModel) =>
  form.definition.fields.filter((f) => f && typeof f.key === 'string' && !DISPLAY_FORM_TYPES.has(f.type) && !f.admin_only);

/** Address parts in the form engine's order (packages/forms/src/engine.ts). */
export const ADDRESS_PARTS = ['line1', 'line2', 'city', 'region', 'postal_code', 'country'];
export const NAME_PARTS = ['prefix', 'first', 'middle', 'last', 'suffix'];
