import type { TenantRole } from '@prisma/client';

/** CMS API admin areas that hold keys, webhook secrets or whole-environment data. */
const ADMIN_AREAS = new Set(['webhooks', 'tokens', 'backups', 'export', 'import', 'audit']);
/** Environment settings: everyone reads them (locales for the editor), Admins change them. */
const SETTINGS_AREAS = new Set(['organization', 'locales', 'users']);

/**
 * The role a content proxy request needs: Viewer to read content and schemas,
 * Editor to change content, Admin for keys, webhooks, backups, import/export and
 * environment settings. Super admins pass in checkPermission.
 */
export function cmsRequiredRole(method: string, path: string[]): TenantRole {
  const read = method === 'GET' || method === 'HEAD';
  if (path[0] === 'admin' && ADMIN_AREAS.has(path[1] ?? '')) return 'ADMIN';
  if (path[0] === 'admin' && SETTINGS_AREAS.has(path[1] ?? '') && !read) return 'ADMIN';
  return read ? 'VIEWER' : 'EDITOR';
}
