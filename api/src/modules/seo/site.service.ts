/**
 * Site settings (spec 039) live in Organization.settings.site, per environment.
 */
import type { Prisma } from '@prisma/client';
import { prisma } from '../../shared/database/client.js';
import { ApiError } from '../../shared/errors/api-error.js';
import type { SiteSettings, TypeSeoConfig } from './seo.types.js';
import { stampBanners } from './banners.js';
import type { MediaLookup } from './media-objects.js';

type Db = Pick<Prisma.TransactionClient, 'organization'>;

/** What every SEO computation for an environment needs. */
export interface SeoContext {
  site: SiteSettings;
  locales: string[];
  defaultLocale: string;
  /** Media library rows for the items being resolved (spec 063; see seo-media.ts `withMedia`). */
  media?: MediaLookup;
  /** Generated share cards that are ready, keyed `<kind>:<item id>:<locale>` (spec 070; see share-cards/lookup.ts). */
  cards?: Map<string, string>;
  /** The page of a paged view the site is showing, for `{page_number}` (spec 072). */
  pageNumber?: number | null;
}

function readSettings(settings: unknown): Record<string, unknown> {
  return settings && typeof settings === 'object' && !Array.isArray(settings) ? (settings as Record<string, unknown>) : {};
}

export function contextFromSettings(settings: unknown): SeoContext {
  const s = readSettings(settings);
  const stored = readSettings(s.site) as SiteSettings;
  const defaultLocale = (stored.default_locale as string) || (s.default_locale as string) || 'en';
  // Locales from the localization settings plus the site's declared locales, default first
  const declared = [
    ...(Array.isArray(s.locales) ? (s.locales as string[]) : []),
    ...(Array.isArray(stored.locales) ? (stored.locales) : []),
  ];
  const locales = [...new Set([defaultLocale, ...declared])];
  return { site: { ...stored, default_locale: defaultLocale }, locales, defaultLocale };
}

export async function loadSeoContext(organizationId: string, db: Db = prisma): Promise<SeoContext> {
  const org = await db.organization.findUnique({ where: { id: organizationId }, select: { settings: true } });
  if (!org) throw ApiError.notFound('Organization');
  return contextFromSettings(org.settings);
}

/** The stored site settings (no defaults applied). */
export async function getStoredSite(organizationId: string, db: Db = prisma): Promise<SiteSettings> {
  const org = await db.organization.findUnique({ where: { id: organizationId }, select: { settings: true } });
  if (!org) throw ApiError.notFound('Organization');
  return readSettings(readSettings(org.settings).site);
}

/**
 * Replace the site settings, keeping every other organization setting. Null values are dropped. Banners get
 * UTC times and an `updated_at` (kept when a banner is unchanged; spec 061).
 */
export async function saveSite(organizationId: string, site: SiteSettings, db: Db = prisma): Promise<SiteSettings> {
  const org = await db.organization.findUnique({ where: { id: organizationId }, select: { settings: true } });
  if (!org) throw ApiError.notFound('Organization');
  const clean = Object.fromEntries(Object.entries(site).filter(([, v]) => v !== null && v !== undefined)) as SiteSettings;
  if (Array.isArray(clean.banners)) {
    const stored = readSettings(readSettings(org.settings).site).banners;
    clean.banners = stampBanners(clean.banners, Array.isArray(stored) ? stored : []);
  }
  await db.organization.update({
    where: { id: organizationId },
    data: { settings: { ...readSettings(org.settings), site: clean } as unknown as Prisma.InputJsonValue },
  });
  return clean;
}

/** Set values only where the site has none (provisioning defaults; idempotent). */
export async function applySiteDefaults(organizationId: string, defaults: SiteSettings, db: Db = prisma): Promise<SiteSettings> {
  const current = await getStoredSite(organizationId, db);
  const next: SiteSettings = { ...current };
  let changed = false;
  for (const [k, v] of Object.entries(defaults)) {
    const key = k as keyof SiteSettings;
    if (next[key] === undefined || next[key] === null) {
      (next as Record<string, unknown>)[key] = v;
      changed = true;
    }
  }
  return changed ? saveSite(organizationId, next, db) : current;
}

/**
 * Merge imported site settings (spec 050 packages): imported values win, except
 * base_url, which is only taken when the target has none.
 */
export function mergeImportedSite(current: SiteSettings, imported: SiteSettings): SiteSettings {
  const merged: SiteSettings = { ...current, ...imported };
  if (current.base_url) merged.base_url = current.base_url;
  return merged;
}

/** The `seo` block of a page type or collection schema. */
export function typeSeoFromSchema(schema: unknown): TypeSeoConfig | null {
  const seo = schema && typeof schema === 'object' ? (schema as Record<string, unknown>).seo : null;
  return seo && typeof seo === 'object' ? (seo) : null;
}
