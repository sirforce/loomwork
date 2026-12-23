/** What two versions of a page type, collection or component have to do with each other (spec 079, 4.6). No database. */
import { conversion } from './change-plan.js';
import { fieldsAt, groupOf, isObject, join, stable, type Def, type Schema } from './groups.js';
import { componentsOf, has } from './library.js';

/** What a change did, in places and keys: never a value of content */
export interface Returned { path: string; key: string; retired_at: string }
export interface ModelSummary {
  added: string[];
  removed: string[];
  renamed: Array<{ from: string; to: string }>;
  /** Fields whose settings changed, and which: `label` is what editors read */
  changed: Array<{ path: string; settings: string[] }>;
  /** The same fields in another order, by the list they are in ("" for the type's own) */
  reordered: string[];
  /** `name`, `description`, `seo`, … of the type itself */
  settings: string[];
  /** Fields that were put back with their values: their place now, the key they were taken out under, and when */
  returned?: Returned[];
  /** A component that got another key */
  component?: { from: string; to: string };
}
export interface Snapshot { name: string | null; definition: Schema }

const components = (s: Schema) => Object.entries(componentsOf(s));

/** Walks two lists of fields side by side. `pair` gets every field with its counterpart, or without. */
function walk(before: Schema, after: Schema, renames: Record<string, string>, pair: (was: { path: string; def: Def } | null, now: { path: string; def: Def } | null) => void, lists?: (into: string, was: string[], now: string[]) => void): void {
  const compare = (container: string, into: string, was: Def[], now: Def[]) => {
    const to = (d: Def) => (has(renames, join(container, d.key)) ? renames[join(container, d.key)]! : d.key);
    const moved = new Set(was.filter((d) => to(d) !== d.key).map(to));
    const met = new Set<string>();
    const kept: string[] = [];
    for (const old of was) {
      const key = to(old);
      // A key that another field was renamed to is not this one's any more
      const next = key === old.key && moved.has(key) ? undefined : now.find((d) => d.key === key);
      if (!next) { pair({ path: join(container, old.key), def: old }, null); continue; }
      met.add(key);
      kept.push(key);
      pair({ path: join(container, old.key), def: old }, { path: join(into, key), def: next });
      const [held, holds] = [groupOf(old, container, before), groupOf(next, into, after)];
      if (held && holds && !held.shared && !holds.shared) compare(held.container, holds.container, held.defs, holds.defs);
    }
    for (const d of now) if (!met.has(d.key)) pair(null, { path: join(into, d.key), def: d });
    lists?.(into, kept, now.filter((d) => met.has(d.key)).map((d) => d.key));
  };
  compare('', '', before.fields ?? [], after.fields ?? []);
  for (const [name, c] of components(before)) {
    const to = has(renames, `components.${name}`) ? renames[`components.${name}`]! : name;
    const next = has(componentsOf(after), to) ? componentsOf(after)[to] : undefined;
    if (next) compare(`components.${name}`, `components.${to}`, c.fields ?? [], next.fields ?? []);
  }
}

const NESTED = new Set(['key', 'fields']);
const settingsOf = (a: Record<string, unknown>, b: Record<string, unknown>, skip: ReadonlySet<string>) =>
  [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((k) => !skip.has(k) && stable(a[k]) !== stable(b[k])).sort();

export function describeChange(before: Snapshot, after: Snapshot, renames: Record<string, string> = {}): ModelSummary {
  const out: ModelSummary = { added: [], removed: [], renamed: [], changed: [], reordered: [], settings: [] };
  walk(before.definition, after.definition, renames, (was, now) => {
    if (!was) out.added.push(now!.path);
    else if (!now) out.removed.push(was.path);
    else {
      if (was.def.key !== now.def.key) out.renamed.push({ from: was.path, to: now.path });
      const settings = settingsOf(was.def, now.def, NESTED).map((s) => (s === 'name' ? 'label' : s));
      if (settings.length) out.changed.push({ path: now.path, settings });
    }
  }, (into, was, now) => { if (was.join() !== now.join()) out.reordered.push(into); });
  if ((before.name ?? null) !== (after.name ?? null)) out.settings.push('name');
  out.settings.push(...settingsOf(before.definition, after.definition, new Set(['fields', 'components'])));
  return out;
}

/**
 * Where each field of the first version is in the last, following the renames made on the way: its path then → its
 * path now. A field that was removed, or became one that cannot hold its values, is not in it, also when its key is
 * in use again by another.
 */
export const lineage = (versions: Step[]): Map<string, string> => ancestry(versions).places;

export interface Step { definition: Schema; renames: Record<string, string>; createdAt: Date; returned?: Returned[] | undefined }
export const isTop = (container: string): boolean => container === '' || /^components\.[^.]+$/.test(container);
/** The time in which a field that is gone since a version was taken out */
export const wentAt = (versions: Step[], lost: Lost, at: Date): boolean => at >= versions[lost.step - 1]!.createdAt && at <= versions[lost.step]!.createdAt;
export interface Lost { /** Its last path, by the version before it went */ at: string; /** The version it was gone in, by its place in the list */ step: number }
/** `lineage`, and for each field that is gone where it was last and since when */
export function ancestry(versions: Step[]): { places: Map<string, string>; lost: Map<string, Lost> } {
  const lost = new Map<string, Lost>();
  const first = versions[0]!.definition;
  let now = new Map<string, string>();
  walk(first, first, {}, (was) => { now.set(was!.path, was!.path); });
  for (let i = 1; i < versions.length; i++) {
    const step = new Map<string, string>();
    walk(versions[i - 1]!.definition, versions[i]!.definition, versions[i]!.renames, (was, next) => { if (was && next && conversion(was.def, next.def)) step.set(was.path, next.path); });
    for (const [path, at] of now) if (!step.has(at)) lost.set(path, { at, step: i });
    now = new Map([...now].flatMap(([path, at]) => (step.has(at) ? [[path, step.get(at)!]] : [])));
    // One that was put back is the same field again, with what was in it
    for (const r of versions[i]!.returned ?? []) {
      const [path, gone] = [...lost].find(([p, l]) => {
        const container = isTop(containerOf(p)) ? containerOf(p) : now.get(containerOf(p));
        return keyOf(l.at) === r.key && container === containerOf(r.path) && wentAt(versions, l, new Date(r.retired_at));
      }) ?? [];
      if (path === undefined || !gone || !fieldAt(versions[i]!.definition, r.path)) continue;
      for (const [p, l] of [...lost]) {
        const place = p === path ? r.path : p.startsWith(`${path}.`) && l.step === gone.step && l.at.startsWith(`${gone.at}.`) ? `${r.path}${l.at.slice(gone.at.length)}` : undefined;
        if (place !== undefined && fieldAt(versions[i]!.definition, place)) { now.set(p, place); lost.delete(p); }
      }
    }
  }
  return { places: now, lost };
}

export const keyOf = (path: string) => path.slice(path.lastIndexOf('.') + 1);
export const containerOf = (path: string) => (path.includes('.') ? path.slice(0, path.lastIndexOf('.')) : '');

/** The place of every field in a list, nested ones too */
export function fieldPaths(defs: Def[] | undefined, container = ''): Set<string> {
  return new Set((defs ?? []).flatMap((d) => [join(container, d.key), ...fieldPaths(d.fields, join(container, d.key))]));
}

/** The renames that take the last version's keys back to the first's */
export const renamesBack = (places: Map<string, string>): Record<string, string> =>
  Object.fromEntries([...places].filter(([then, now]) => keyOf(then) !== keyOf(now)).map(([then, now]) => [now, keyOf(then)]));

/** Fields that have a key one of these renames needs, and keep it: they have to go first */
export function inTheWay(schema: Schema, renames: Record<string, string>): string[] {
  const now = structuredClone(schema);
  return [...new Set(Object.entries(renames).map(([path, to]) => join(containerOf(path), to)))]
    .filter((path) => !has(renames, path) && !!fieldsAt(now, containerOf(path))?.some((d) => d.key === keyOf(path)));
}

/** The schema without the fields at these paths */
export function without(schema: Schema, paths: string[]): Schema {
  const next = structuredClone(schema);
  for (const path of paths) {
    const list = fieldsAt(next, containerOf(path));
    const at = list?.findIndex((d) => d.key === keyOf(path)) ?? -1;
    if (at >= 0) list!.splice(at, 1);
  }
  return next;
}
export const fieldAt = (schema: Schema, path: string): Def | undefined => fieldsAt(structuredClone(schema), containerOf(path))?.find((d) => d.key === keyOf(path));

/** Paths of renames with component `from` as `to` */
export const renamesWith = (renames: unknown, from: string, to: string): Record<string, string> =>
  Object.fromEntries(Object.entries(isObject(renames) ? (renames as Record<string, string>) : {}).map(([path, key]) => [path === `components.${from}` || path.startsWith(`components.${from}.`) ? `components.${to}${path.slice(`components.${from}`.length)}` : path, key]));
