/**
 * The groups of fields inside a piece of content: its own fields, each entry of a repeater, each block. Used to
 * change content when its type changes (spec 079, 4.4).
 *
 * A group has a `container`, which names its place in the type ("" | "days.stops" | "components.hero"), and an
 * `at`, which is its place in this content ("" | "days[1].stops[0]." | "sections[2].").
 */
export type Json = Record<string, unknown>;
export interface Def { key: string; type: string; name?: string; fields?: Def[]; component?: string; multiple?: boolean; reference_type?: string; [property: string]: unknown }
export interface Schema { fields?: Def[]; components?: Record<string, { fields?: Def[] }>; seo?: unknown; [property: string]: unknown }

export const isObject = (v: unknown): v is Json => !!v && typeof v === 'object' && !Array.isArray(v);
export const join = (container: string, key: string) => (container ? `${container}.${key}` : key);

/** The container of what a field holds, and its fields; null for a field that holds no group. `shared`: a component's, which other fields may hold too */
export function groupOf(def: Def, container: string, schema: Schema): { container: string; defs: Def[]; shared: boolean } | null {
  if (def.type === 'repeater') return { container: join(container, def.key), defs: def.fields ?? [], shared: false };
  if (def.type !== 'component') return null;
  const shared = (name: string | undefined) => (name && Object.hasOwn(schema.components ?? {}, name) ? { container: `components.${name}`, defs: schema.components![name]!.fields ?? [], shared: true } : null);
  return shared(def.component) ?? (def.fields ? { container: join(container, def.key), defs: def.fields, shared: false } : shared(def.key));
}

/** The field list a container names, or undefined when the type has no such place */
export function fieldsAt(schema: Schema, container: string): Def[] | undefined {
  if (!container) return (schema.fields ??= []);
  const parts = container.split('.');
  let defs: Def[] | undefined;
  if (parts[0] === 'components' && parts[1] && Object.hasOwn(schema.components ?? {}, parts[1])) {
    defs = schema.components![parts[1]]!.fields ??= [];
    parts.splice(0, 2);
  } else defs = schema.fields;
  for (const key of parts) {
    const def = defs?.find((d) => d.key === key && (d.type === 'repeater' || d.type === 'component'));
    defs = def?.fields;
  }
  return defs;
}

export interface Group { values: Json; container: string; at: string; /** Its place before keys were renamed */ was: string }

/**
 * A copy of `fields`, with every group handed to `visit` (which may change `group.values`), innermost first.
 * `rename` gives a key its new name in `at`; `visit` does the renaming itself.
 */
export function mapGroups(fields: Json, schema: Schema, visit: (group: Group) => void, rename: (container: string, key: string) => string = (_c, key) => key): Json {
  const group = (source: Json, defs: Def[], container: string, was: string, at: string): Json => {
    const values: Json = {};
    for (const [key, value] of Object.entries(source)) {
      const def = defs.find((d) => d.key === key);
      values[key] = def ? inside(def, value, container, `${was}${key}`, `${at}${rename(container, key)}`) : value;
    }
    const g: Group = { values, container, at, was };
    visit(g);
    return g.values;
  };
  const inside = (def: Def, value: unknown, container: string, was: string, at: string): unknown => {
    if (def.type === 'component_picker' && Array.isArray(value)) {
      return value.map((entry: unknown, i) => {
        if (!isObject(entry)) return entry;
        const block = (name: string, held: unknown): unknown => {
          const component = Object.hasOwn(schema.components ?? {}, name) ? schema.components![name] : undefined;
          return component && isObject(held) ? group(held, component.fields ?? [], `components.${name}`, `${was}[${i}].`, `${at}[${i}].`) : held;
        };
        if (typeof entry.type === 'string') return { ...entry, ...('fields' in entry && { fields: block(entry.type, entry.fields) }) };
        // The older form: { hero: { … } }
        const [name, ...more] = Object.keys(entry);
        return name !== undefined && !more.length ? { [name]: block(name, entry[name]) } : entry;
      });
    }
    const held = groupOf(def, container, schema);
    if (!held) return value;
    if (def.type === 'repeater') return Array.isArray(value) ? value.map((row: unknown, i) => (isObject(row) ? group(row, held.defs, held.container, `${was}[${i}].`, `${at}[${i}].`) : row)) : value;
    return isObject(value) ? group(value, held.defs, held.container, `${was}.`, `${at}.`) : value;
  };
  return group(fields, schema.fields ?? [], '', '', '');
}

/** Components that this content has blocks of */
export function componentsIn(fields: Json, schema: Schema): Set<string> {
  const found = new Set<string>();
  mapGroups(fields, schema, (g) => { const c = /^components\.([^.]+)$/.exec(g.container)?.[1]; if (c) found.add(c); });
  return found;
}

/** The same text for the same value, whatever the order of its keys */
export const stable = (v: unknown): string =>
  Array.isArray(v) ? `[${v.map(stable).join()}]` : isObject(v) ? `{${Object.keys(v).filter((k) => v[k] !== undefined).sort().map((k) => `${JSON.stringify(k)}:${stable(v[k])}`).join()}}` : (JSON.stringify(v) ?? 'null');
