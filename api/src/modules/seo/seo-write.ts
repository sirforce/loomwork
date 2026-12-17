/**
 * Helpers content services use when writing seo values and changing slugs (spec 039).
 */
import { ApiError } from '../../shared/errors/api-error.js';
import { mergeSeo, seoFieldsSchema, type SeoFieldsInput } from './seo.schemas.js';
import { itemPath, typeConfigFor } from './resolve-seo.js';
import { loadSeoContext } from './site.service.js';
import { recordMove } from './redirects.service.js';
import type { SeoFields, SeoItem, SeoItemKind, TypeSeoConfig } from './seo.types.js';

/** Validate seo input from a write; throws a 400 with field errors. */
export function parseSeoInput(input: unknown): SeoFieldsInput | undefined {
  if (input === undefined) return undefined;
  const parsed = seoFieldsSchema.safeParse(input ?? {});
  if (!parsed.success) {
    const errors = Object.fromEntries(
      Object.entries(parsed.error.flatten().fieldErrors).map(([k, v]) => [`seo.${k}`, v ?? []])
    ) as Record<string, string[]>;
    throw ApiError.validationError(Object.keys(errors).length ? errors : { seo: parsed.error.issues.map((i) => i.message) });
  }
  return parsed.data;
}

/** Spread into a version create: `seo` only when there is something to store. */
export function seoData(existing: unknown, update: SeoFieldsInput | undefined): { seo?: object } {
  const merged = mergeSeo((existing as SeoFields | null | undefined) ?? null, update);
  return merged ? { seo: merged as object } : {};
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
