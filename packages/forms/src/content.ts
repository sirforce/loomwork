/**
 * Whether content fits its page type or collection (spec 079). One implementation for the API and the Admin UI,
 * so that the two cannot disagree. It looks at the content alone: whether a reference's target exists is the
 * caller's question, and `contentReferences` lists what to ask about.
 */

export interface ContentFieldDefinition {
  key: string;
  type: string;
  name?: string;
  required?: boolean;
  multiple?: boolean;
  min?: number;
  max?: number;
  options?: Array<string | { label: string; value: string }>;
  reference_type?: string;
  page_type?: string;
  collection_key?: string;
  component?: string;
  components?: string[];
  fields?: ContentFieldDefinition[];
  [property: string]: unknown;
}

export interface ContentSchema {
  fields?: ContentFieldDefinition[];
  components?: Record<string, { fields?: ContentFieldDefinition[] }>;
  [property: string]: unknown;
}

export type ContentProblemCode =
  | 'unknown_field' | 'required' | 'not_a_number' | 'below_min' | 'above_max' | 'not_a_choice'
  | 'wrong_shape' | 'unknown_component' | 'missing_target' | 'wrong_target';

export interface ContentProblem {
  /** Where: `days[1].stops[0].place` */
  path: string;
  code: ContentProblemCode;
  /** For people. Never repeats the value */
  message: string;
}

export type ContentReference =
  | { path: string; kind: 'page'; page_type: string; slug: string; /** The page type the field asks for */ wants: string | null }
  | { path: string; kind: 'collection_item'; id: number; /** The collection the field asks for */ wants: string | null };

type Values = Record<string, unknown>;
const isObject = (v: unknown): v is Values => typeof v === 'object' && v !== null && !Array.isArray(v);
const own = <T>(record: Record<string, T> | undefined, key: string): T | undefined => (record && Object.prototype.hasOwnProperty.call(record, key) ? record[key] : undefined);

/** How content names a page: `/v2/pages/<page type>/<slug>/` (a single page's type is `*`). An ending's `page` is read with it too. */
export const PAGE_PATH = /^\/v2\/pages\/([^/]+)\/([^/]+)\/$/;
/** Longer markup than this is not an empty editor. It also bounds the work below */
const EMPTY_HTML_MAX = 500;

function isEmpty(value: unknown, type: string): boolean {
  if (value === undefined || value === null) return true;
  if (Array.isArray(value)) return value.length === 0;
  if (typeof value !== 'string') return false;
  if (!value.trim()) return true;
  // What a rich text editor leaves behind when everything is deleted
  if (type !== 'wysiwyg' || value.length > EMPTY_HTML_MAX || /<(img|video|audio|iframe|hr|table)\b/i.test(value)) return false;
  return !value.replace(/<[^<>]*>|&nbsp;/g, '').trim();
}

/** A section as `{ type, fields }`; also reads the older `{ hero: { … } }` */
function sectionOf(entry: unknown): { type: string; fields: Values } | null {
  if (!isObject(entry)) return null;
  if (typeof entry.type === 'string') return { type: entry.type, fields: isObject(entry.fields) ? entry.fields : {} };
  const [key, ...more] = Object.keys(entry);
  return key !== undefined && !more.length && isObject(entry[key]) ? { type: key, fields: entry[key] } : null;
}

/** The same for the same value, in whatever order an object's keys come (a database may keep its own) */
const stable = (v: unknown): string =>
  Array.isArray(v) ? `[${v.map(stable).join()}]` : isObject(v) ? `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${stable(v[k])}`).join()}}` : (JSON.stringify(v) ?? 'null');

function walk(fields: Values, schema: ContentSchema, builtIn: string[]): { problems: ContentProblem[]; references: ContentReference[]; unknown: Map<ContentProblem, string> } {
  const problems: ContentProblem[] = [];
  /** Each unknown field with what it holds, wherever in a list it stands */
  const unknown = new Map<ContentProblem, string>();
  const references: ContentReference[] = [];
  const problem = (path: string, code: ContentProblemCode, message: string) => problems.push({ path, code, message });

  const reference = (def: ContentFieldDefinition, value: unknown, path: string, label: string) => {
    if (def.reference_type === 'collection') {
      if (typeof value === 'number' && Number.isInteger(value)) references.push({ path, kind: 'collection_item', id: value, wants: def.collection_key || null });
      else problem(path, 'wrong_shape', `${label} is not the id of a collection item`);
      return;
    }
    const page = typeof value === 'string' ? PAGE_PATH.exec(value) : null;
    if (page) references.push({ path, kind: 'page', page_type: page[1]!, slug: page[2]!, wants: def.page_type && def.page_type !== '*' ? def.page_type : null });
    else problem(path, 'wrong_shape', `${label} is not a reference to a page`);
  };

  const one = (def: ContentFieldDefinition, value: unknown, path: string) => {
    const label = def.name?.trim() || def.key;
    if (isEmpty(value, def.type)) {
      // A box nobody ticked is an answer
      if (def.required && def.type !== 'boolean') problem(path, 'required', `${label} is required`);
      return;
    }
    switch (def.type) {
      case 'number':
        if (typeof value !== 'number' || !Number.isFinite(value)) problem(path, 'not_a_number', `${label} is not a number`);
        else if (typeof def.min === 'number' && value < def.min) problem(path, 'below_min', `${label} is below ${def.min}`);
        else if (typeof def.max === 'number' && value > def.max) problem(path, 'above_max', `${label} is above ${def.max}`);
        return;
      case 'dropdown':
        if (def.options && !def.options.some((o) => (typeof o === 'string' ? o : o.value) === value)) problem(path, 'not_a_choice', `${label} is not one of the choices`);
        return;
      case 'reference':
        if (Array.isArray(value)) value.forEach((v, i) => reference(def, v, `${path}[${i}]`, label));
        else reference(def, value, path, label);
        return;
      case 'repeater':
        if (!Array.isArray(value)) return void problem(path, 'wrong_shape', `${label} is not a list`);
        value.forEach((row, i) => (isObject(row) ? group(row, def.fields ?? [], `${path}[${i}].`) : problem(`${path}[${i}]`, 'wrong_shape', `An entry of ${label} is not a group of fields`)));
        return;
      case 'component':
        if (!isObject(value)) return void problem(path, 'wrong_shape', `${label} is not a group of fields`);
        return group(value, (def.component ? own(schema.components, def.component)?.fields : undefined) ?? def.fields ?? own(schema.components, def.key)?.fields ?? [], `${path}.`);
      case 'component_picker':
        if (!Array.isArray(value)) return void problem(path, 'wrong_shape', `${label} is not a list of sections`);
        value.forEach((entry, i) => {
          const at = `${path}[${i}]`;
          const section = sectionOf(entry);
          if (!section) return problem(at, 'wrong_shape', `An entry of ${label} is not a section`);
          const component = own(schema.components, section.type);
          if (!component || (def.components && !def.components.includes(section.type))) return problem(at, 'unknown_component', `${label} does not offer this section`);
          return group(section.fields, component.fields ?? [], `${at}.`);
        });
    }
  };

  const group = (values: Values, defs: ContentFieldDefinition[], at: string, allowed: string[] = []): void => {
    for (const def of defs) one(def, own(values, def.key), `${at}${def.key}`);
    const known = new Set([...defs.map((d) => d.key), ...allowed]);
    for (const key of Object.keys(values)) if (!known.has(key)) {
      problem(`${at}${key}`, 'unknown_field', `${key} is not a field here`);
      unknown.set(problems.at(-1)!, `${`${at}${key}`.replace(/\[\d+\]/g, '[]')}=${stable(values[key])}`);
    }
  };

  group(fields, schema.fields ?? [], '', builtIn);
  return { problems, references, unknown };
}

/**
 * Everything about this content that does not fit its schema. `builtIn` are top-level keys every item may have.
 * `stored` is what is saved now: a field the type has lost since passes while its value stays as it was, so
 * that taking a field out of a type does not lock every item that holds one.
 */
export function checkContent(fields: Values, schema: ContentSchema, options: { builtIn?: string[]; stored?: Values } = {}): ContentProblem[] {
  const { problems, unknown } = walk(fields, schema, options.builtIn ?? []);
  if (!options.stored || !unknown.size) return problems;
  const before = new Set(walk(options.stored, schema, options.builtIn ?? []).unknown.values());
  return problems.filter((p) => !unknown.has(p) || !before.has(unknown.get(p)!));
}

/** What this content points at, through its reference fields at any depth. */
export function contentReferences(fields: Values, schema: ContentSchema): ContentReference[] {
  return walk(fields, schema, []).references;
}
