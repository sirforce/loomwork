import type { TenantRole } from '@prisma/client';
import { requiredRole as formsRequiredRole } from './forms/proxy-rules';
import { requiredCommerceRole } from './commerce/proxy-rules';

/**
 * The content proxy calls the CMS API with the environment's write key, which the API treats as Admin, so the API's
 * own role checks (Owner/Admin on schemas, site settings, webhooks, ...) never fire for Admin UI users. These rules
 * are the role table in website/src/content/docs/team-roles.md; super admins pass in checkPermission.
 */

/** Admin areas that hold keys, secrets, members or whole-environment data: Admin for every method, reads included. */
const ADMIN_AREAS = new Set(['auth', 'tokens', 'users', 'webhooks', 'backups', 'export', 'import', 'verify', 'audit']);
/** Everyone reads them (the content editor needs schemas and locales); Admins change them. */
const SETTINGS_AREAS = new Set(['organization', 'locales', 'page-types', 'collections', 'seo']);
/** Viewers read, Editors change. */
const EDITOR_AREAS = new Set(['redirects', 'overview']);

export function cmsRequiredRole(method: string, path: string[]): TenantRole {
  const read = method === 'GET' || method === 'HEAD';
  if (path[0] !== 'admin') return read ? 'VIEWER' : 'EDITOR';

  const area = path[1] ?? '';
  const rest = path.slice(2);
  if (ADMIN_AREAS.has(area)) return 'ADMIN';
  if (area === 'forms') return formsRequiredRole(method, rest);
  if (area === 'commerce') return requiredCommerceRole(method, rest);
  if (SETTINGS_AREAS.has(area)) return read ? 'VIEWER' : 'ADMIN';
  if (EDITOR_AREAS.has(area)) return read ? 'VIEWER' : 'EDITOR';
  if (area === 'authors') return method === 'DELETE' ? 'ADMIN' : read ? 'VIEWER' : 'EDITOR';
  // Anything new under admin/ stays Admin-only until it is added above
  return 'ADMIN';
}

/** `PUT admin/seo/site`: the whole site settings object (SEO, theme, banners, social links, sharing). */
export function isSiteSettingsWrite(method: string, path: string[]): boolean {
  return method === 'PUT' && path.length === 3 && path[0] === 'admin' && path[1] === 'seo' && path[2] === 'site';
}

/** Site settings keys Editors may change (Settings → Banners and Settings → Social, specs 061 and 062). */
export const EDITOR_SITE_KEYS: ReadonlySet<string> = new Set(['banners', 'social', 'sharing']);

/** JSON with object keys sorted, so equal settings compare equal whatever their key order. */
function canonical(value: unknown): string {
  return JSON.stringify(value, (_key, v: unknown) =>
    v && typeof v === 'object' && !Array.isArray(v)
      ? Object.fromEntries(Object.keys(v as Record<string, unknown>).sort().map((k) => [k, (v as Record<string, unknown>)[k]]))
      : v
  );
}

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

/**
 * Whether an Editor may replace the stored site settings with `next`: only when every key outside banners, social
 * links and sharing is unchanged (the theme and SEO settings are Admin-only). The endpoint replaces the whole object,
 * so a removed key counts as a change.
 */
export function editorMaySaveSite(current: unknown, next: unknown): boolean {
  if (!isObject(next)) return false;
  const before = isObject(current) ? current : {};
  const keys = new Set([...Object.keys(before), ...Object.keys(next)]);
  for (const key of keys) {
    if (EDITOR_SITE_KEYS.has(key)) continue;
    if (canonical(before[key]) !== canonical(next[key])) return false;
  }
  return true;
}
