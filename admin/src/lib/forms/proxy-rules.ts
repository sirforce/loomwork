import type { TenantRole } from '@prisma/client';

/** The role a forms proxy request needs: Viewer to read, Editor to change, Admin to delete a form. */
export function requiredRole(method: string, path: string[]): TenantRole {
  if (method === 'GET') return 'VIEWER';
  if (method === 'DELETE' && path.length === 1) return 'ADMIN';
  return 'EDITOR';
}
