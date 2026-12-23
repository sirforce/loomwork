/** What a change to a page type or collection means for the content that has it (spec 079, 4.4). Looks at types only. */
import { ApiError } from '../../shared/errors/api-error.js';
import { groupOf, isObject, join, type Def, type Schema } from './groups.js';

export type Conversion = 'as_is' | 'to_list' | 'to_html';
export interface Plan {
  /** By container and key as they were */
  renames: Map<string, Map<string, string>>;
  retire: Array<{ container: string; key: string; /** Where the field was, by the keys of the new type */ into: string; definition: Def; reason: 'removed' | 'type_changed' }>;
  convert: Array<{ container: string; key: string; how: 'to_list' | 'to_html'; from: string; to: string }>;
  added: string[];
  /** Containers whose name changed: old → new */
  moved: Map<string, string>;
}

const holdsList = (d: Def) => d.multiple === true;
const referenceKind = (d: Def) => (d.reference_type === 'collection' ? 'collection' : 'page');

/** How values of one field become values of the other; null when they cannot */
export function conversion(from: Def, to: Def): Conversion | null {
  if (from.type !== to.type) {
    const text = ['short_text', 'long_text'];
    if (!text.includes(from.type)) return null;
    return text.includes(to.type) ? 'as_is' : to.type === 'wysiwyg' ? 'to_html' : null;
  }
  if (from.type === 'reference' && referenceKind(from) !== referenceKind(to)) return null;
  if (from.type === 'component' && (from.component ?? null) !== (to.component ?? null)) return null;
  if (from.type === 'reference' || from.type === 'media') {
    if (holdsList(from) && !holdsList(to)) return null;
    if (!holdsList(from) && holdsList(to)) return 'to_list';
  }
  return 'as_is';
}

const escaped = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

export function converted(value: unknown, how: Conversion): unknown {
  if (value === null || value === undefined || value === '') return value;
  if (how === 'to_list') return Array.isArray(value) ? value : [value];
  // Plain text is not markup: what an editor typed has to read the same
  if (how === 'to_html' && typeof value === 'string') {
    return value.split(/\n{2,}/).filter((p) => p.trim()).map((p) => `<p>${escaped(p.trim()).replace(/\n/g, '<br>')}</p>`).join('');
  }
  return value;
}

/** `renames`: a field's path in the type as it is ("price", "days.place", "components.hero.headline") → its new key */
export function planChange(before: Schema, after: Schema, renames: Record<string, string> = {}): Plan {
  const plan: Plan = { renames: new Map(), retire: [], convert: [], added: [], moved: new Map() };
  const errors: Record<string, string[]> = {};
  const used = new Set<string>();
  const newKey = (container: string, key: string) => {
    const path = join(container, key);
    return Object.hasOwn(renames, path) ? renames[path]! : key;
  };

  const compare = (container: string, into: string, was: Def[], now: Def[]) => {
    if (container !== into) plan.moved.set(container, into);
    const taken = new Map<string, string>();
    for (const old of was) {
      const path = join(container, old.key);
      const to = newKey(container, old.key);
      const renamed = to !== old.key;
      if (Object.hasOwn(renames, path)) used.add(path);
      const next = now.find((d) => d.key === to);
      if (renamed) {
        const holder = was.find((d) => d.key === to);
        if (!next) errors[`renames.${path}`] = [`The new schema has no field "${to}" there`];
        else if (holder && newKey(container, to) === to) errors[`renames.${path}`] = [`There is a field "${to}" there already`];
        else if (taken.has(to)) errors[`renames.${path}`] = [`"${taken.get(to)}" is renamed to "${to}" too`];
        else if (!conversion(old, next)) errors[`renames.${path}`] = [`"${to}" is of a type that cannot hold these values; rename the field first, or remove it and add another`];
        taken.set(to, path);
        if (!errors[`renames.${path}`]) plan.renames.set(container, (plan.renames.get(container) ?? new Map<string, string>()).set(old.key, to));
      }
      // Its key now belongs to a field that was renamed to it: this one is gone
      const how = next && conversion(old, next);
      if (!next || !how) {
        if (!renamed) plan.retire.push({ container, key: old.key, into, definition: old, reason: next ? 'type_changed' : 'removed' });
        continue;
      }
      if (how !== 'as_is') plan.convert.push({ container, key: old.key, how, from: old.type, to: next.type });
      const [held, holds] = [groupOf(old, container, before), groupOf(next, into, after)];
      // A shared component is compared once, below
      if (held && holds && !held.shared) compare(held.container, holds.container, held.defs, holds.defs);
    }
    const known = new Set(was.map((d) => newKey(container, d.key)));
    for (const d of now) if (!known.has(d.key)) plan.added.push(join(into, d.key));
  };

  compare('', '', before.fields ?? [], after.fields ?? []);
  for (const [name, component] of Object.entries(before.components ?? {})) {
    const next = after.components && Object.hasOwn(after.components, name) ? after.components[name] : undefined;
    if (next) compare(`components.${name}`, `components.${name}`, component.fields ?? [], next.fields ?? []);
  }
  for (const path of Object.keys(renames)) if (!used.has(path)) errors[`renames.${path}`] = ['There is no such field in the type as it is'];
  if (Object.keys(errors).length) throw ApiError.validationError(errors);
  return plan;
}

const TITLES = new Set(['title', 'slug', 'summary', 'site_name', 'separator', 'fields', 'id', 'type', 'body', 'featured_image', 'published', 'updated']);

/** The names of renamed fields in SEO settings: `{item.price}`, `fields.price`, and `{price}` where a title takes it. */
export function renameInSeo<T>(seo: T, renames: Map<string, string> | undefined, /** Only settings that are the same as in these: the others were written with the new keys in mind */ sameAs?: unknown): T {
  if (!renames?.size || !isObject(seo)) return seo;
  const named = (key: string) => renames.get(key) ?? key;
  const text = (value: string, property: string) => {
    // A field named without `fields.`, as older settings do
    if (property === 'description_field' || property === 'image_field') { if (/^\w+$/.test(value)) return TITLES.has(value) ? value : named(value); }
    if (/^fields\.\w/.test(value)) return value.replace(/^fields\.(\w+)/, (_m, key: string) => `fields.${named(key)}`);
    return value.replace(/\{(item\.|fields\.)?(\w+)((?:\.\w+)*(?::\w+)?)\}/g, (m, scope: string | undefined, key: string, rest: string) =>
      scope || (property === 'title_template' && !TITLES.has(key)) ? `{${scope ?? ''}${named(key)}${rest}}` : m);
  };
  const walk = (value: unknown, property: string, was: unknown): unknown => {
    if (typeof value === 'string') return sameAs !== undefined && was !== value ? value : text(value, property);
    if (Array.isArray(value)) return value.map((v: unknown, i) => walk(v, property, Array.isArray(was) ? (was as unknown[])[i] : undefined));
    return isObject(value) ? Object.fromEntries(Object.entries(value).map(([k, v]) => [k, walk(v, k, isObject(was) ? was[k] : undefined)])) : value;
  };
  return walk(seo, '', sameAs) as T;
}
