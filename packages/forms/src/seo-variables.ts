/**
 * SEO variables (spec 072): the variables an SEO title, description or share text may use, resolved by the
 * resolver of spec 066 with this table instead of a form's.
 *
 *   {item.title} {item.slug} {item.summary} {item.<field>}  {site.name}  {type.name}  {locale}  {page_number}
 *   and the names a type's title template had before: {title} {slug} {summary} {site_name} {separator} {fields.<path>}
 *
 * A name is looked up as data. A value is plain text and is never scanned for variables again.
 */
import { resolveTextWith, templateVariables } from './variables.js';

export interface SeoVariableScope {
  item: {
    title?: string | null | undefined;
    slug?: string | null | undefined;
    summary?: string | null | undefined;
    /** A page's or collection item's fields; none for a post */
    fields?: Record<string, unknown> | null | undefined;
  };
  site?: { name?: string | null | undefined; separator?: string | null | undefined } | undefined;
  type?: { name?: string | null | undefined } | undefined;
  locale?: string | null | undefined;
  /** The page of a paged view; nothing for page 1 */
  pageNumber?: number | null | undefined;
}

/** The variables that exist, for pickers and documentation. `{item.<field>}` stands for any field of the type. */
export const SEO_VARIABLES: ReadonlyArray<{ name: string; description: string }> = [
  { name: 'item.title', description: "The item's title" },
  { name: 'item.slug', description: "The item's slug" },
  { name: 'item.summary', description: "A post's summary" },
  { name: 'item.<field>', description: 'A field of the page or collection item, by its key' },
  { name: 'site.name', description: "The site's name" },
  { name: 'type.name', description: 'The name of the page type or collection; "Post" for a post' },
  { name: 'locale', description: 'The locale of the response, such as en or fr-CA' },
  { name: 'page_number', description: 'The page of a paged view, from the request; empty on page 1' },
];

/** Separators a missing value can leave hanging, beside the site's own. */
export const SEO_SEPARATORS: readonly string[] = ['|', '-', '–', '—', '·', '•', ':', '/', '»'];

const ITEM_BUILT_IN = new Set(['title', 'slug', 'summary']);
const LEGACY = new Set(['title', 'slug', 'summary', 'site_name', 'separator']);
const FIELD_KEY = /^[a-z_][a-z0-9_-]{0,63}$/i;
const own = (o: unknown, k: string): boolean => !!o && typeof o === 'object' && !Array.isArray(o) && Object.prototype.hasOwnProperty.call(o, k);

/** Text, a number or a yes/no as text; anything else (an object, a list, nothing) is empty. */
function asText(value: unknown): string {
  if (typeof value === 'string') return value;
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  if (typeof value === 'boolean') return value ? 'true' : 'false';
  return '';
}

function readFields(fields: unknown, path: string[]): unknown {
  let current: unknown = fields;
  for (const part of path) {
    if (!own(current, part)) return undefined;
    current = (current as Record<string, unknown>)[part];
  }
  return current;
}

/** Whether `name` is a variable, and what it holds in this scope. */
export function seoVariable(name: string, scope: SeoVariableScope, modifier?: string): { known: boolean; text: string } {
  // No SEO variable takes a modifier: what is written with one is left as written
  if (modifier) return { known: false, text: '' };
  const known = (value: unknown) => ({ known: true, text: asText(value) });
  const item = scope.item ?? {};
  if (name === 'site.name' || name === 'site_name') return known(scope.site?.name);
  if (name === 'type.name') return known(scope.type?.name);
  if (name === 'locale') return known(scope.locale);
  if (name === 'page_number') return known(scope.pageNumber && scope.pageNumber > 1 ? Math.floor(scope.pageNumber) : '');
  if (name === 'separator') return known(scope.site?.separator ?? ' | ');
  if (name === 'title' || name === 'slug' || name === 'summary') return known(item[name]);
  if (name.startsWith('item.')) {
    const key = name.slice(5);
    if (key.includes('.') || !FIELD_KEY.test(key)) return { known: false, text: '' };
    // The item's own title, slug and summary come first: `{item.title}` is the title the API gives the item (which
    // already prefers a `title` field that holds text), never an empty field of that name
    if (ITEM_BUILT_IN.has(key)) {
      const built = asText(item[key as 'title' | 'slug' | 'summary']);
      if (built.trim() !== '') return known(built);
    }
    if (own(item.fields, key)) return known((item.fields as Record<string, unknown>)[key]);
    return known('');
  }
  if (name.startsWith('fields.')) {
    const path = name.slice(7).split('.');
    if (path.some((p) => !FIELD_KEY.test(p))) return { known: false, text: '' };
    return known(readFields(item.fields, path));
  }
  return { known: false, text: '' };
}

/** A template as visitors see it: one line, variables filled, what an empty one left behind removed. */
export function resolveSeoText(template: string, scope: SeoVariableScope): string {
  const separator = (scope.site?.separator ?? '').trim();
  const separators = separator && !SEO_SEPARATORS.includes(separator) ? [...SEO_SEPARATORS, separator] : SEO_SEPARATORS;
  return resolveTextWith(template, (name, modifier) => seoVariable(name, scope, modifier), { singleLine: true, separators });
}

/** Whether a text has a variable in it at all (a known name or not). */
export const hasSeoVariables = (template: string): boolean => templateVariables(template).length > 0;

/**
 * What is wrong with a template, as sentences; empty when it can be saved.
 * @param fields the field keys of the item's type, to check `{item.<field>}` against; leave out to accept any
 */
export function validateSeoTemplate(template: string, options: { fields?: ReadonlySet<string> | undefined } = {}): string[] {
  const problems: string[] = [];
  const seen = new Set<string>();
  for (const { name, modifier } of templateVariables(String(template ?? ''))) {
    const written = modifier ? `{${name}:${modifier}}` : `{${name}}`;
    if (seen.has(written)) continue;
    seen.add(written);
    if (modifier) {
      problems.push(`${written}: SEO variables take no modifier`);
      continue;
    }
    if (LEGACY.has(name) || name === 'site.name' || name === 'type.name' || name === 'locale' || name === 'page_number') continue;
    if (name.startsWith('fields.') && name.slice(7).split('.').every((p) => FIELD_KEY.test(p))) continue;
    if (name.startsWith('item.')) {
      const key = name.slice(5);
      if (!key.includes('.') && FIELD_KEY.test(key) && (ITEM_BUILT_IN.has(key) || !options.fields || options.fields.has(key))) continue;
      if (!key.includes('.') && FIELD_KEY.test(key)) {
        problems.push(`${written}: this type has no field "${key}"`);
        continue;
      }
    }
    problems.push(`${written} is not a variable. Use {item.title}, {item.<field>}, {site.name}, {type.name}, {locale} or {page_number}`);
  }
  return problems;
}

/** Whether a text names at least one variable of the table (so that resolving it would change it). */
export function usesSeoVariables(template: string): boolean {
  const nothing: SeoVariableScope = { item: {} };
  return templateVariables(String(template ?? '')).some(({ name, modifier }) => seoVariable(name, nothing, modifier).known);
}
