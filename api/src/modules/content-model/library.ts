/**
 * The component library (spec 079, 4.2), the part that needs no database.
 *
 * The library has one definition per key. A page type carries a copy of each one it uses in `schema.components`,
 * which is what delivery, the editor and generated client types read. A copy that is not the library's is the
 * type's own: it stays as it is until someone settles it.
 */
import { conversion } from './change-plan.js';
import { fieldsAt, isObject, stable, type Def, type Schema } from './groups.js';

export interface ComponentDefinition { name?: string; description?: string; fields: Def[] }
export type Library = Map<string, ComponentDefinition>;

export function definitionOf(raw: unknown): ComponentDefinition {
  const c = isObject(raw) ? raw : {};
  return { ...(typeof c.name === 'string' && { name: c.name }), ...(typeof c.description === 'string' && { description: c.description }), fields: Array.isArray(c.fields) ? (c.fields as Def[]) : [] };
}
export const sameDefinition = (a: unknown, b: unknown): boolean => stable(definitionOf(a)) === stable(definitionOf(b));

export const componentsOf = (schema: unknown): Record<string, { fields?: Def[] }> => (isObject(schema) && isObject(schema.components) ? (schema.components as Record<string, { fields?: Def[] }>) : {});
export const has = (map: object | undefined, key: string): boolean => !!map && Object.hasOwn(map, key);

/** Components that fields name, nested fields included */
export function namesIn(fields: unknown): Set<string> {
  const names = new Set<string>();
  const walk = (defs: unknown) => {
    for (const d of Array.isArray(defs) ? (defs as Array<Partial<Def> | null>) : []) {
      if (!d) continue;
      if (typeof d.component === 'string') names.add(d.component);
      // A component field that names none shows the component of its own key
      else if (d.type === 'component' && !d.fields && d.key) names.add(d.key);
      if (Array.isArray(d.components)) for (const c of d.components as unknown[]) if (typeof c === 'string') names.add(c);
      walk(d.fields);
    }
  };
  walk(fields);
  return names;
}

/** Components a type uses: what its fields name, and what those name in turn */
export function usedBy(schema: unknown): Set<string> {
  const defs = componentsOf(schema);
  const used = new Set<string>();
  const queue = [...namesIn((schema as Schema | null)?.fields)];
  while (queue.length) {
    const key = queue.pop()!;
    if (used.has(key) || !has(defs, key)) continue;
    used.add(key);
    queue.push(...namesIn(defs[key]!.fields));
  }
  return used;
}

/** The schema with a copy of every component it names and does not carry, where the library has it. */
export function withComponents<S extends Schema>(schema: S, library: Library): S {
  const components: Record<string, { fields?: Def[] }> = { ...componentsOf(schema) };
  const before = Object.keys(components).length;
  const queue = [...namesIn(schema.fields), ...Object.values(components).flatMap((c) => [...namesIn(c?.fields)])];
  while (queue.length) {
    const key = queue.pop()!;
    if (has(components, key) || !library.has(key)) continue;
    components[key] = structuredClone(library.get(key)!);
    queue.push(...namesIn(components[key].fields));
  }
  return Object.keys(components).length === before ? schema : { ...schema, components };
}

/** The same fields, naming component `to` where they named `from` */
export function renameInFields<T>(fields: T, from: string, to: string): T {
  if (!Array.isArray(fields)) return fields;
  return (fields as Def[]).map((d) => {
    if (!isObject(d)) return d;
    const own = d.component === from || (d.component === undefined && d.type === 'component' && !d.fields && d.key === from);
    return {
      ...d, ...(own && { component: to }),
      ...(Array.isArray(d.components) && { components: (d.components as string[]).map((c) => (c === from ? to : c)) }),
      ...(d.fields && { fields: renameInFields(d.fields, from, to) }),
    };
  }) as T;
}

export function renameInSchema(schema: Schema, from: string, to: string): Schema {
  return {
    ...schema, ...(schema.fields && { fields: renameInFields(schema.fields, from, to) }),
    components: Object.fromEntries(Object.entries(componentsOf(schema)).map(([key, c]) => [key === from ? to : key, { ...c, ...(c.fields && { fields: renameInFields(c.fields, from, to) }) }])),
  };
}

export interface RenameRow { origin_key: string; key: string; renamed_from: string | null; renames: Record<string, string> }

/**
 * Which keys of `here` were renamed on the way to `there`, by the renames that were made there: chains, swaps
 * and renamed lists come out as one step. `known`: renames that reached this side before. Such a rename is only
 * repeated where it plainly has not been made here (the old key is here, the new one is not, and the other side
 * has only the new one).
 */
export function carriedRenames(here: Schema, there: Schema, rows: RenameRow[], known: ReadonlySet<string> = new Set()): Record<string, string> {
  const follow = (steps: RenameRow[]) => {
    const now = structuredClone({ fields: here.fields ?? [], components: componentsOf(here) }) as Schema;
    /** Each definition's path here */
    const was = new Map<Def, { path: string; container: string; key: string }>();
    const learn = (defs: Def[] | undefined, container: string) => {
      for (const d of defs ?? []) {
        const path = container ? `${container}.${d.key}` : d.key;
        was.set(d, { path, container, key: d.key });
        learn(d.fields, path);
      }
    };
    learn(now.fields, '');
    for (const [key, c] of Object.entries(componentsOf(now))) learn(c.fields, `components.${key}`);
    for (const row of steps) {
      const moves: Array<{ list: Def[]; def: Def; to: string }> = [];
      const gone: Array<{ list: Def[]; def: Def }> = [];
      for (const [path, to] of Object.entries(row.renames)) {
        const cut = path.lastIndexOf('.');
        const list = fieldsAt(now, cut < 0 ? '' : path.slice(0, cut));
        const def = list?.find((d) => d.key === path.slice(cut + 1));
        if (list && def) { if (to) moves.push({ list, def, to }); else gone.push({ list, def }); }
      }
      // What was removed there has no place any more, whatever has its key now
      for (const g of gone) g.list.splice(g.list.indexOf(g.def), 1);
      // Into a key something else has here: not the same history, so not this rename
      for (const m of moves.filter((x) => !x.list.some((d) => d !== x.def && d.key === x.to && !moves.some((y) => y.def === d)))) m.def.key = m.to;
    }
    /** The place of each definition now, to look it up on the other side */
    const out = new Map<string, { to: string; container: string; at: string; key: string }>();
    const collect = (defs: Def[] | undefined, at: string) => {
      for (const d of defs ?? []) {
        const w = was.get(d)!;
        if (w.key !== d.key) out.set(w.path, { to: d.key, container: w.container, at, key: w.key });
        collect(d.fields, at ? `${at}.${d.key}` : d.key);
      }
    };
    collect(now.fields, '');
    for (const [key, c] of Object.entries(componentsOf(now))) collect(c.fields, `components.${key}`);
    return out;
  };
  const target = structuredClone(there);
  const at = (container: string, key: string) => fieldsAt(target, container)?.some((d) => d.key === key) ?? false;
  /** The field there can hold what is in the one here: otherwise that one is retired, and nothing is renamed */
  const fits = (m: { to: string; container: string; at: string; key: string }) => {
    const [mine_, theirs] = [fieldsAt(present, m.container)?.find((d) => d.key === m.key), fieldsAt(target, m.at)?.find((d) => d.key === m.to)];
    return !!mine_ && !!theirs && conversion(mine_, theirs) !== null;
  };
  const present = structuredClone(here);
  const mine = (container: string, key: string) => fieldsAt(present, container)?.some((d) => d.key === key) ?? false;

  const wanted = new Map([...follow(rows.filter((r) => !known.has(r.origin_key)))].filter(([, m]) => fits(m)));
  for (const [path, m] of follow(rows)) if (!wanted.has(path) && fits(m) && !at(m.at, m.key) && !mine(m.container, m.to)) wanted.set(path, m);
  // One that would land on a field that stays is left out, and then maybe another one that relied on it
  for (let changed = true; changed; ) {
    changed = false;
    for (const [path, m] of wanted) {
      const other = m.container ? `${m.container}.${m.to}` : m.to;
      const clash = (mine(m.container, m.to) && !wanted.has(other)) || [...wanted].some(([p, o]) => p !== path && o.container === m.container && o.to === m.to);
      if (clash) { wanted.delete(path); changed = true; }
    }
  }
  return Object.fromEntries([...wanted].map(([path, m]) => [path, m.to]));
}

/**
 * Fields here that were removed there, where there is a field of the same key again: another one, so the one here
 * has to go before that one arrives. Only by removals that are news here.
 */
export function replacedFields(here: Schema, there: Schema, rows: RenameRow[], known: ReadonlySet<string> = new Set()): string[] {
  const now = structuredClone({ fields: here.fields ?? [], components: componentsOf(here) }) as Schema;
  const was = new Map<Def, string>();
  const learn = (defs: Def[] | undefined, container: string) => {
    for (const d of defs ?? []) { const path = container ? `${container}.${d.key}` : d.key; was.set(d, path); learn(d.fields, path); }
  };
  learn(now.fields, '');
  for (const [key, c] of Object.entries(componentsOf(now))) learn(c.fields, `components.${key}`);
  const gone: string[] = [];
  for (const row of rows) {
    const moves: Array<{ def: Def; to: string }> = [];
    for (const [path, to] of Object.entries(row.renames)) {
      const cut = path.lastIndexOf('.');
      const list = fieldsAt(now, cut < 0 ? '' : path.slice(0, cut));
      const def = list?.find((d) => d.key === path.slice(cut + 1));
      if (!list || !def) continue;
      if (to) { moves.push({ def, to }); continue; }
      list.splice(list.indexOf(def), 1);
      if (!known.has(row.origin_key) && was.has(def)) gone.push(was.get(def)!);
    }
    for (const m of moves) m.def.key = m.to;
  }
  const target = structuredClone(there);
  const at = (path: string) => { const cut = path.lastIndexOf('.'); return fieldsAt(target, cut < 0 ? '' : path.slice(0, cut))?.some((d) => d.key === path.slice(cut + 1)) ?? false; };
  return gone.filter(at);
}

/** Which of these definitions a set of types share: per key the one most types have, then the first type's. */
export function commonDefinitions(schemas: Array<{ slug: string; schema: unknown }>): Library {
  const votes = new Map<string, Map<string, { definition: ComponentDefinition; count: number }>>();
  for (const { schema } of [...schemas].sort((a, b) => (a.slug < b.slug ? -1 : 1))) {
    for (const [key, raw] of Object.entries(componentsOf(schema))) {
      if (!isObject(raw)) continue;
      const definition = definitionOf(raw);
      const held = votes.get(key) ?? new Map<string, { definition: ComponentDefinition; count: number }>();
      const text = stable(definition);
      held.set(text, { definition, count: (held.get(text)?.count ?? 0) + 1 });
      votes.set(key, held);
    }
  }
  return new Map([...votes].map(([key, held]) => [key, [...held.values()].reduce((best, v) => (v.count > best.count ? v : best)).definition]));
}

/** Blocks named `from` in a picker's value get the name `to`. Only this picker's: inner ones are its groups'. */
export function renameBlocks(value: unknown, from: string, to: string): unknown {
  if (!Array.isArray(value)) return value;
  return value.map((entry: unknown): unknown => {
    if (!isObject(entry)) return entry;
    if (typeof entry.type === 'string') return entry.type === from ? { ...entry, type: to } : entry;
    const keys = Object.keys(entry);
    return keys.length === 1 && keys[0] === from ? ({ [to]: entry[from] }) : entry;
  });
}
