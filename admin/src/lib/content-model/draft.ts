/**
 * A page type, collection or component while it is edited (spec 079, 4.3). Pure: every function gives a new draft.
 *
 * Each field remembers the path it was loaded from (`was`). That is what tells a renamed field, whose content has to
 * move, from one that was removed and another that was added.
 */
export type FieldKind = 'short_text' | 'long_text' | 'wysiwyg' | 'number' | 'date' | 'dropdown' | 'boolean' | 'media' | 'reference' | 'repeater' | 'component' | 'component_picker';
/** `follows`: a choice added here, whose value is its label until someone types one. Never sent */
export type FieldOption = string | { label: string; value: string; follows?: boolean };
export interface FieldDef {
  key: string;
  type: FieldKind;
  name?: string | undefined;
  description?: string | undefined;
  placeholder?: string | undefined;
  required?: boolean | undefined;
  default?: unknown;
  maxLength?: number | undefined;
  min?: number | undefined;
  max?: number | undefined;
  format?: string | undefined;
  currency?: string | undefined;
  options?: FieldOption[] | undefined;
  multiple?: boolean | undefined;
  allowedTypes?: string[] | undefined;
  reference_type?: 'page' | 'collection' | undefined;
  collection_key?: string | undefined;
  page_type?: string | undefined;
  reference?: string | undefined;
  component?: string | undefined;
  components?: string[] | undefined;
  fields?: FieldDef[] | undefined;
}
export type FieldSettings = Omit<FieldDef, 'key' | 'fields'>;
export interface DraftField {
  uid: string;
  /** Its path in the saved definition; null for a new one */
  was: string | null;
  key: string;
  /** The key follows the label until it was typed */
  keyTyped: boolean;
  def: FieldSettings;
  /** Its settings as they were loaded; null for a new one */
  loaded: FieldSettings | null;
  /** Kept while the type is another one, so that choosing it again brings them back (see `nestedIn`). Of a repeater, or a component field with fields of its own */
  fields: DraftField[] | null;
}
export type Draft = DraftField[];

export const FIELD_KINDS: Array<{ type: FieldKind; label: string; hint: string; pagesOnly?: boolean }> = [
  { type: 'short_text', label: 'Short text', hint: 'One line: a title, a name' },
  { type: 'long_text', label: 'Long text', hint: 'Several lines without formatting' },
  { type: 'wysiwyg', label: 'Rich text', hint: 'Headings, links, lists, images' },
  { type: 'number', label: 'Number', hint: 'A number, or an amount of money' },
  { type: 'date', label: 'Date', hint: 'A day or a moment' },
  { type: 'dropdown', label: 'Dropdown', hint: 'One of a list of choices' },
  { type: 'boolean', label: 'Yes or no', hint: 'A switch' },
  { type: 'media', label: 'Media', hint: 'An image or file, or several' },
  { type: 'reference', label: 'Reference', hint: 'Points to pages or collection items' },
  { type: 'repeater', label: 'Repeater', hint: 'A list of entries with the same fields' },
  { type: 'component', label: 'Component', hint: 'One block from the component library', pagesOnly: true },
  { type: 'component_picker', label: 'Component picker', hint: 'Editors build a list of blocks', pagesOnly: true },
];
export const kindLabel = (type: string): string => FIELD_KINDS.find((k) => k.type === type)?.label ?? type;

let count = 0;
const nextUid = () => `f${++count}`;

export function toDraft(fields: FieldDef[] | undefined, container = ''): Draft {
  return (fields ?? []).map(({ key, fields: nested, ...def }) => {
    const path = container ? `${container}.${key}` : key;
    return { uid: nextUid(), was: path, key, keyTyped: true, def, loaded: def, fields: nested || def.type === 'repeater' ? toDraft(nested, path) : null };
  });
}

/** The fields inside a field as its type is now; null when that type holds none */
export function nestedIn({ def, fields, loaded }: DraftField): Draft | null {
  if (def.type === 'repeater') return fields ?? [];
  return def.type === 'component' && !def.component && fields && (fields.length > 0 || loaded?.type === 'component') ? fields : null;
}

const empty = (v: unknown) => v === undefined || v === null || v === false || (typeof v === 'string' && v.trim() === '') || (Array.isArray(v) && v.length === 0);
const TEXT = ['short_text', 'long_text', 'wysiwyg'];
const EVERY = ['type', 'name', 'description', 'placeholder', 'required'];
const OF_TYPE: Partial<Record<FieldKind, string[]>> = {
  short_text: ['maxLength'], long_text: ['maxLength'], number: ['min', 'max', 'format', 'currency'], dropdown: ['options'], media: ['multiple', 'allowedTypes'],
  reference: ['multiple', 'reference_type', 'collection_key', 'page_type', 'reference'], component: ['component'], component_picker: ['components'],
};
const blank = (o: FieldOption) => !(typeof o === 'string' ? o : o.label + o.value).trim();
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/**
 * The settings to send: what was loaded stays as it was, empty or not; a setting emptied here is left out; and a
 * field of another type than before (or a new one) has none that belong to the type it had.
 */
function settled({ def, loaded }: DraftField): FieldSettings {
  const retyped = def.type !== loaded?.type;
  const belongs = (name: string) => EVERY.includes(name) || (OF_TYPE[def.type] ?? []).includes(name) || (name === 'default' && TEXT.includes(def.type) && TEXT.includes(loaded?.type ?? ''));
  const kept = Object.entries(def).flatMap(([name, v]: [string, unknown]) => {
    if (loaded && Object.hasOwn(loaded, name) && same(v, loaded[name as keyof FieldSettings]) && !retyped) return [[name, v]];
    // Of a type it had in between, or of the one it was loaded with
    if (!belongs(name)) return loaded && Object.hasOwn(loaded, name) && !retyped ? [[name, loaded[name as keyof FieldSettings]]] : [];
    const value = name === 'options' && Array.isArray(v) ? (v as FieldOption[]).filter((o) => !blank(o)).map((o) => (typeof o === 'string' ? o : { label: o.label, value: o.value })) : v;
    return (name === 'default' ? value !== undefined : !empty(value)) ? [[name, value]] : [];
  });
  return Object.fromEntries(kept) as unknown as FieldSettings;
}

export const toFields = (draft: Draft): FieldDef[] => draft.map((f) => { const nested = nestedIn(f); return { key: f.key, ...settled(f), ...(nested && { fields: toFields(nested) }) }; });

export function renamesOf(draft: Draft): Record<string, string> {
  return Object.assign({}, ...draft.map((f) => ({ ...(f.was !== null && f.key !== f.was.slice(f.was.lastIndexOf('.') + 1) && { [f.was]: f.key }), ...renamesOf(nestedIn(f) ?? []) }))) as Record<string, string>;
}

export function findField(draft: Draft, is: (f: DraftField) => boolean): DraftField | undefined {
  for (const f of draft) {
    const found = is(f) ? f : f.fields && findField(f.fields, is);
    if (found) return found;
  }
  return undefined;
}

/** The list that holds a field, changed */
function inList(draft: Draft, uid: string, work: (list: Draft, at: number) => Draft): Draft {
  const at = draft.findIndex((f) => f.uid === uid);
  if (at >= 0) return work(draft, at);
  return draft.map((f) => (f.fields ? { ...f, fields: inList(f.fields, uid, work) } : f));
}
const change = (draft: Draft, uid: string, work: (f: DraftField, list: Draft) => DraftField) => inList(draft, uid, (list, at) => list.map((f, i) => (i === at ? work(f, list) : f)));

/** A label in small letters and digits, with `_` between its words */
const plainOf = (label: string): string => label.replace(/ß/g, 'ss').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 90);

export function keyFrom(label: string, taken: string[]): string {
  const plain = plainOf(label);
  const base = !plain ? '' : /^[a-z]/.test(plain) ? plain : `field_${plain}`;
  if (!base || !taken.includes(base)) return base;
  let n = 2;
  while (taken.includes(`${base}_${n}`)) n++;
  return `${base}_${n}`;
}

/** The slug or key of a new type or component, from its name. `letterFirst`: a component's key starts with a letter */
export function slugFrom(name: string, letterFirst = false): string {
  const plain = plainOf(name).replace(/_/g, '-');
  return plain && letterFirst && !/^[a-z]/.test(plain) ? `block-${plain}` : plain;
}

export const updateDef = (draft: Draft, uid: string, settings: Partial<FieldSettings>): Draft =>
  change(draft, uid, (f) => ({ ...f, def: { ...f.def, ...settings } }));
export const updateKey = (draft: Draft, uid: string, key: string): Draft => change(draft, uid, (f) => ({ ...f, key, keyTyped: true }));
export const updateLabel = (draft: Draft, uid: string, name: string): Draft =>
  change(draft, uid, (f, list) => ({ ...f, def: { ...f.def, name }, ...(!f.keyTyped && { key: keyFrom(name, list.filter((x) => x !== f).map((x) => x.key)) }) }));

export const blankField = (type: FieldKind): DraftField => ({ uid: nextUid(), was: null, key: '', keyTyped: false, def: { type }, loaded: null, fields: type === 'repeater' ? [] : null });

/** `into`: the uid of the repeater it goes in; null for the definition itself */
export const addField = (draft: Draft, into: string | null, field: DraftField): Draft => (into === null ? [...draft, field] : change(draft, into, (f) => ({ ...f, fields: [...(f.fields ?? []), field] })));
export const removeField = (draft: Draft, uid: string): Draft => inList(draft, uid, (list, at) => list.filter((_, i) => i !== at));
export const moveField = (draft: Draft, uid: string, to: number): Draft =>
  inList(draft, uid, (list, at) => {
    const next = [...list];
    const [f] = next.splice(at, 1);
    next.splice(Math.max(0, Math.min(to, next.length)), 0, f!);
    return next;
  });

/**
 * SEO settings that name a field, with the key it has now. The screen names a field by the key it was loaded with, or
 * by `@uid` when it is new: keys change while someone types.
 */
export const seoRef = (f: DraftField): string => `fields.${f.was ?? `@${f.uid}`}`;
export function seoKeysNow<T extends { description_field?: string | null; image_field?: string | null }>(seo: T, draft: Draft): T {
  const now = (ref: string | null | undefined) => {
    if (!ref?.startsWith('fields.')) return ref;
    const field = draft.find((f) => seoRef(f) === ref);
    return field ? `fields.${field.key}` : ref.startsWith('fields.@') ? null : ref;
  };
  return { ...seo, ...(seo.description_field && { description_field: now(seo.description_field) }), ...(seo.image_field && { image_field: now(seo.image_field) }) };
}

/** `self`: the component that is edited, which may offer itself in a picker but not hold itself */
export interface Known {
  pageTypes: string[];
  collections: string[];
  components: string[];
  self?: string | undefined;
  /** The name of each, by key, for showing them */
  names?: Record<'pageTypes' | 'collections' | 'components', Record<string, string>> | undefined;
}
/** "Tour (tour)": the name people know with the key sites read */
export function named(known: Known, kind: 'pageTypes' | 'collections' | 'components', key: string): string {
  const name = known.names?.[kind][key]?.trim();
  return name && name !== key ? `${name} (${key})` : key;
}
/** The saved paths of the fields that are in a draft */
const pathsOf = (draft: Draft): Set<string> => new Set(draft.flatMap((f) => [...(f.was !== null ? [f.was] : []), ...pathsOf(nestedIn(f) ?? [])]));
export const KEY = /^[a-z][a-z0-9_]*$/;

/**
 * What stops the definition from being saved, by field. What was wrong already when it was loaded (`start`) does not:
 * the API keeps it, and nobody should have to repair a type to change something else in it.
 */
export function problemsIn(draft: Draft, known: Known, start: Draft = []): Map<string, string[]> {
  const before: Map<string, string[]> = start.length ? problemsIn(start, known) : new Map<string, string[]>();
  const saved = pathsOf(start);
  const here = pathsOf(draft);
  const out = new Map<string, string[]>();
  const walk = (list: Draft, container: string | null) => {
    for (const f of list) {
      const said: string[] = [];
      const { def, key } = f;
      if (!key) said.push('Give it a label or a key.');
      else if (!KEY.test(key) || key.length > 100) said.push('A key has small letters, digits and _, and starts with a letter.');
      else if (list.some((x) => x !== f && x.key === key)) said.push(`Two fields here have the key “${key}”.`);
      const place = container === null ? null : container ? `${container}.${key}` : key;
      if (key && place !== null && f.was !== place && saved.has(place) && !here.has(place)) said.push(`“${key}” is the key of a field you just took out. Save that first, or use another key.`);
      if (def.maxLength !== undefined && (def.type === 'short_text' || def.type === 'long_text') && !(Number.isInteger(def.maxLength) && def.maxLength > 0)) said.push('The longest text is a whole number above 0.');
      if (def.type === 'dropdown') {
        const values = (def.options ?? []).filter((o) => !blank(o)).map((o) => (typeof o === 'string' ? o : o.value));
        if (!values.length) said.push('Add at least one choice.');
        else if (values.some((v) => !v.trim())) said.push('Every choice needs a value.');
        else if (new Set(values).size !== values.length) said.push('Two choices have the same value.');
      }
      if (def.type === 'number' && def.min !== undefined && def.max !== undefined && def.min > def.max) said.push('The smallest number is larger than the largest.');
      if (def.type === 'reference') {
        if (def.reference_type === 'collection' ? !def.collection_key : def.reference_type !== 'page' && !def.reference) said.push('Choose what it points to.');
        if (def.collection_key && !known.collections.includes(def.collection_key)) said.push(`There is no collection “${def.collection_key}” here.`);
        if (def.page_type && def.page_type !== '*' && !known.pageTypes.includes(def.page_type)) said.push(`There is no page type “${def.page_type}” here.`);
      }
      if (def.type === 'component' && !def.component && !nestedIn(f) && !known.components.includes(key)) said.push('Choose a component.');
      if (def.type === 'component' && known.self !== undefined && (def.component ?? (nestedIn(f) ? undefined : key)) === known.self) said.push('A component can’t hold itself. A picker inside it may offer it.');
      if (def.type === 'component_picker' && !(def.components ?? []).length) said.push('Choose at least one component.');
      for (const c of def.type === 'component' ? [def.component] : def.type === 'component_picker' ? (def.components ?? []) : []) if (c && !known.components.includes(c)) said.push(`There is no component “${c}” here.`);
      const added = said.filter((s) => !before.get(f.uid)?.includes(s));
      if (added.length) out.set(f.uid, added);
      walk(nestedIn(f) ?? [], f.was);
    }
  };
  walk(draft, '');
  return out;
}

/**
 * What a draft holds that the saved definition does not, one line each: what is lost when it is discarded.
 * Told from the draft alone, without asking the API.
 */
export function draftChanges(start: Draft, draft: Draft): string[] {
  const flat = (list: Draft): DraftField[] => list.flatMap((f) => [f, ...flat(nestedIn(f) ?? [])]);
  const now = flat(draft);
  const label = (f: DraftField) => f.def.name?.trim() || f.key || 'a field without a name';
  const kept = new Set(now.flatMap((f) => (f.was !== null ? [f.was] : [])));
  const before = new Map(flat(start).map((f) => [f.was, f]));
  const lines = [
    ...now.filter((f) => f.was === null).map((f) => `New field “${label(f)}”`),
    ...flat(start).filter((f) => f.was !== null && !kept.has(f.was)).map((f) => `Removed “${label(f)}”`),
    ...now.flatMap((f) => { const old = before.get(f.was); return old && old.key !== f.key ? [`New key for “${label(f)}”: “${old.key}” becomes “${f.key}”`] : []; }),
    ...now.flatMap((f) => { const old = before.get(f.was); return old && !same(settled(f), settled(old)) ? [`Changed settings of “${label(f)}”`] : []; }),
  ];
  const order = (list: Draft): string => list.filter((f) => f.was !== null).map((f) => `${f.was}[${order(nestedIn(f) ?? [])}]`).join(',');
  const orderBefore = (list: Draft): string => list.filter((f) => f.was !== null && kept.has(f.was)).map((f) => `${f.was}[${orderBefore(nestedIn(f) ?? [])}]`).join(',');
  return order(draft) === orderBefore(start) ? lines : [...lines, 'Changed the order of fields'];
}
