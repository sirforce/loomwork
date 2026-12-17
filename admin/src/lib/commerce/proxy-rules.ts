import type { TenantRole } from '@prisma/client';

/**
 * The role a commerce proxy request needs (spec 057): Viewers read orders,
 * Editors update fulfilment and notes, Admins (and Owners) manage settings,
 * provider credentials, connection tests and the catalog install, and anything
 * destructive. Super admins pass in checkPermission.
 */
export function requiredCommerceRole(method: string, path: string[]): TenantRole {
  if (path[0] === 'orders') {
    if (method === 'GET') return 'VIEWER';
    if (method === 'PATCH' || method === 'POST' || method === 'PUT') return 'EDITOR';
  }
  return 'ADMIN';
}
