/**
 * Helpers content services use when writing seo values and changing slugs (spec 039).
 */
import { ApiError } from '../../shared/errors/api-error.js';
import { usesSeoVariables } from '@loomwork-cms/forms';
import { mergeSeo, seoFieldsSchema, SEO_TEMPLATE_FIELDS, type SeoFieldsInput } from './seo.schemas.js';
import { itemPath, typeConfigFor } from './resolve-seo.js';
import { loadSeoContext } from './site.service.js';
import { recordMove } from './redirects.service.js';
import type { SeoFields, SeoItem, SeoItemKind, TypeSeoConfig } from './seo.types.js';

/**
 * Stored SEO values being copied as they are (duplicating an item): not new input. They are not checked for
 * variables again, and the note of which fields hold variables is copied with them.
 */
const copies = new WeakSet<object>();
export function storedSeoCopy<T extends object>(seo: T): T {
  copies.add(seo);
  return seo;
}

/** Validate seo input from a write; throws a 422 with field errors. */
export function parseSeoInput(input: unknown): SeoFieldsInput | undefined {
  if (input === undefined) return undefined;
  if (input !== null && typeof input === 'object' && copies.has(input)) return input;
  const parsed = seoFieldsSchema.safeParse(input ?? {});
  if (!parsed.success) {
    const errors = Object.fromEntries(
      Object.entries(parsed.error.flatten().fieldErrors).map(([k, v]) => [`seo.${k}`, v ?? []])
    ) as Record<string, string[]>;
    throw ApiError.validationError(Object.keys(errors).length ? errors : { seo: parsed.error.issues.map((i) => i.message) });
  }
  // Which fields hold variables is the API's to say (see `seoData`): what a client sends for it is dropped
  const { variables: _sent, ...values } = parsed.data;
  return values;
}

/**
 * Spread into a version create: `seo` only when there is something to store.
 *
 * Also keeps `variables`, the list of text fields whose variables are to be filled (spec 072). A field is on it
 * when this write changes it to a text that uses variables, or when it was on it and this write leaves it as it
 * is. Text stored before spec 072 is on no list, so it is shown exactly as it was written, braces and all.
 */
export function seoData(existing: unknown, update: SeoFieldsInput | undefined): { seo?: object } {
  const before = ((existing as SeoFields | null | undefined) ?? null);
  const copied = !!update && copies.has(update);
  const merged = mergeSeo(before, update);
  if (!merged) return {};
  const had = new Set(Array.isArray(before?.variables) ? (before.variables as unknown[]).filter((f): f is string => typeof f === 'string') : []);
  const sent = new Set(copied && Array.isArray((update as { variables?: unknown }).variables) ? ((update as { variables: unknown[] }).variables.filter((f): f is string => typeof f === 'string')) : []);
  const flagged: string[] = [];
  for (const field of SEO_TEMPLATE_FIELDS) {
    const value = merged[field];
    if (typeof value !== 'string' || value === '') continue;
    const changed = !!update && Object.prototype.hasOwnProperty.call(update, field) && value !== before?.[field];
    if (copied ? sent.has(field) : changed ? usesSeoVariables(value) : had.has(field)) flagged.push(field);
  }
  if (flagged.length) merged.variables = flagged;
  else delete merged.variables;
  return Object.keys(merged).length ? { seo: merged } : {};
}

/**
 * Add 301s from every locale's old path to its new path after a slug change.
 * Paths come from the type's url pattern; items whose url doesn't use the slug don't move.
 */
export async function redirectSlugChange(
  organizationId: string,
  kind: SeoItemKind,
  typeConfig: TypeSeoConfig | null,
  oldSlug: string,
  newSlug: string,
  locales: string[],
  item: Omit<SeoItem, 'slug' | 'kind'> = { title: '', fields: {} }
): Promise<void> {
  const ctx = await loadSeoContext(organizationId);
  const pattern = typeConfigFor(kind, typeConfig, ctx.site).url_pattern;
  if (!pattern) return;
  const targets = locales.length ? [...new Set(locales)] : [ctx.defaultLocale];
  for (const locale of targets) {
    const from = itemPath(pattern, { ...item, kind, slug: oldSlug }, locale, ctx.defaultLocale);
    const to = itemPath(pattern, { ...item, kind, slug: newSlug }, locale, ctx.defaultLocale);
    await recordMove(organizationId, from, to);
  }
}
