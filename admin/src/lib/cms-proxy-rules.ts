import type { TenantRole } from '@prisma/client';
import { requiredRole as formsRequiredRole } from './forms/proxy-rules';
import { requiredCommerceRole } from './commerce/proxy-rules';

/**
 * The content proxy calls the CMS API with the environment's write key, which the API treats as Admin, so the API's
 * own role checks (Owner/Admin on schemas, site settings, webhooks, ...) never fire for Admin UI users. These rules
 * are the role table in website/src/content/docs/team-roles.md; super admins pass in checkPermission.
 */

/** Admin areas that hold keys, secrets, members or whole-environment data: Admin for every method, reads included. */
const ADMIN_AREAS = new Set(['auth', 'tokens', 'users', 'webhooks', 'hooks', 'backups', 'export', 'import', 'verify', 'audit']);
/** Everyone reads them (the content editor needs schemas and locales); Admins change them. */
const SETTINGS_AREAS = new Set(['organization', 'locales', 'page-types', 'collections', 'components', 'seo']);
/** Viewers read, Editors change. */
const EDITOR_AREAS = new Set(['redirects', 'overview', 'content-items']);

export function cmsRequiredRole(method: string, path: string[]): TenantRole {
  const read = method === 'GET' || method === 'HEAD';
  // Spec 051: review workflows are set up by Admins, and only an Admin hands an item to a named person.
  // (The API checks the same roles from the signed identity; this refuses before it is called.)
  if (path[0] === 'workflows') return read ? 'VIEWER' : 'ADMIN';
  if (path[0] === 'content' && path[3] === 'workflow' && path[4] === 'reassign') return 'ADMIN';
  // Taking content out is an Admin's: the package of a bulk export (as with the export routes)
  if (path[0] === 'bulk' && path[2] === 'download') return 'ADMIN';
  // Spec 071: Viewers add review notes and reply. Who may edit, resolve or delete is decided by the API from the
  // signed identity (the author; Editors; Admins).
  if (path[0] === 'content' && path[3] === 'notes') return 'VIEWER';
  // Spec 076: everyone who can open an item is present on it. Who may hold or take over the edit lock is decided
  // by the API from the signed identity (Editors and above).
  if (path[0] === 'content' && path[3] === 'presence') return 'VIEWER';
  // Spec 083: a link's content by its id comes without its password or its list: Editors, who can edit the draft.
  // A team link opened (or answered) with its address is for every member; the preview page does that itself,
  // these two are here so that the proxy and the API agree.
  if (path[0] === 'preview' && path[2] === 'content') return 'EDITOR';
  if (path[0] === 'preview' && path[1] === 'open') return 'VIEWER';
  if (path[0] !== 'admin') return read ? 'VIEWER' : 'EDITOR';
  // Spec 079 §6: everyone who can open a page type, a collection or a component is present on it, and leaves it.
  // Who may hold or take over the edit lock is decided by the API from the signed identity (Admins and Owners).
  if (isModelPresence(path)) return 'VIEWER';

  const area = path[1] ?? '';
  const rest = path.slice(2);
  if (ADMIN_AREAS.has(area)) return 'ADMIN';
  if (area === 'forms') return formsRequiredRole(method, rest);
  if (area === 'commerce') return requiredCommerceRole(method, rest);
  // Spec 070: an Editor may regenerate one item's share card. The API reads the signed identity and keeps
  // "redraw all" for Admins.
  if (area === 'seo' && rest[0] === 'share-cards') return read ? 'VIEWER' : 'EDITOR';
  if (SETTINGS_AREAS.has(area)) return read ? 'VIEWER' : 'ADMIN';
  if (EDITOR_AREAS.has(area)) return read ? 'VIEWER' : 'EDITOR';
  // Spec 075: Viewers read documentation; Editors write pages and reach the version routes (where the API lets
  // through only the workspace's maintainers and Admins, from the signed identity); workspaces and the review
  // workflow are an Admin's.
  if (area === 'docs') {
    if (read) return 'VIEWER';
    return rest[1] === 'versions' ? 'EDITOR' : 'ADMIN';
  }
  // Spec 071: open-note counts and who can be mentioned (reads only)
  if (area === 'content-notes') return read ? 'VIEWER' : 'ADMIN';
  if (area === 'authors') return method === 'DELETE' ? 'ADMIN' : read ? 'VIEWER' : 'EDITOR';
  // Anything new under admin/ stays Admin-only until it is added above
  return 'ADMIN';
}

/** `admin/(page-types|collections|components)/:name/presence`, and its `take-over` and `stream` */
export function isModelPresence(path: readonly string[]): boolean {
  if (path[0] !== 'admin' || !MODEL_AREAS.has(path[1] ?? '') || path[3] !== 'presence') return false;
  return path.length === 4 || (path.length === 5 && (path[4] === 'take-over' || path[4] === 'stream'));
}
const MODEL_AREAS = new Set(['page-types', 'collections', 'components']);

/**
 * `POST admin/imports/blog`: the upload of a blog export file (spec 074), up to 100 MB.
 *
 * A request body that passes the middleware is held in memory there, and cut at 10 MB without an error. So this
 * one path is left out of the middleware's matcher (`IMPORT_UPLOAD_PATH` in middleware.ts), the content proxy
 * runs the middleware's checks for it itself, and hands the body on as a stream.
 */
export const IMPORT_UPLOAD_PATH = '/api/cms/admin/imports/blog';
export function isImportUpload(method: string, path: string[]): boolean {
  return method === 'POST' && path.length === 3 && path[0] === 'admin' && path[1] === 'imports' && path[2] === 'blog';
}

/** `POST content/:type/:id/workflow/reassign`: names a person, who must be a member of the environment (spec 051). */
export function isWorkflowReassign(method: string, path: string[]): boolean {
  return method === 'POST' && path.length === 5 && path[0] === 'content' && path[3] === 'workflow' && path[4] === 'reassign';
}

/** `POST content/:type/:id/workflow/notify`: names people by address, who must be members who can act (spec 051). */
export function isWorkflowNotify(method: string, path: string[]): boolean {
  return method === 'POST' && path.length === 5 && path[0] === 'content' && path[3] === 'workflow' && path[4] === 'notify';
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
