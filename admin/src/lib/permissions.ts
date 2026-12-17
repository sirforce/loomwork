import { TenantRole } from '@prisma/client';
import { prisma } from './db';
import type { PermissionCheck } from '@/types';

// Role hierarchy - higher index = more permissions
const ROLE_HIERARCHY: TenantRole[] = ['VIEWER', 'EDITOR', 'ADMIN', 'OWNER'];

/**
 * Check if a role has at least the required permission level
 */
export function hasMinimumRole(userRole: TenantRole, requiredRole: TenantRole): boolean {
  const userIndex = ROLE_HIERARCHY.indexOf(userRole);
  const requiredIndex = ROLE_HIERARCHY.indexOf(requiredRole);
  return userIndex >= requiredIndex;
}

/**
 * Get the effective role for a user in a specific environment
 * Environment-specific overrides take precedence over tenant-level role
 */
export async function getEffectiveRole(
  userId: string,
  tenantId: string,
  environmentId: string
): Promise<TenantRole | null> {
  const membership = await prisma.tenantMember.findUnique({
    where: {
      userId_tenantId: { userId, tenantId },
    },
    include: {
      environmentAccess: {
        where: { environmentId },
      },
    },
  });

  if (!membership) return null;

  // Check for environment-specific override
  const envAccess = membership.environmentAccess[0];
  if (envAccess) {
    return envAccess.role;
  }

  // Fall back to tenant-level role
  return membership.role;
}

/**
 * Check if user can perform action based on role
 */
export async function checkPermission(
  userId: string,
  tenantId: string,
  environmentId: string,
  requiredRole: TenantRole
): Promise<PermissionCheck> {
  // Check if user is super admin
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { isSuperAdmin: true },
  });

  if (user?.isSuperAdmin) {
    return { allowed: true, role: 'OWNER' };
  }

  const effectiveRole = await getEffectiveRole(userId, tenantId, environmentId);

  if (!effectiveRole) {
    return { allowed: false, role: null, reason: 'Not a member of this tenant' };
  }

  const allowed = hasMinimumRole(effectiveRole, requiredRole);
  return {
    allowed,
    role: effectiveRole,
    reason: allowed ? undefined : `Requires ${requiredRole} role or higher`,
  };
}

/**
 * Check if user can view content (VIEWER+)
 */
export async function canView(
  userId: string,
  tenantId: string,
  environmentId: string
): Promise<boolean> {
  const check = await checkPermission(userId, tenantId, environmentId, 'VIEWER');
  return check.allowed;
}

/**
 * Check if user can edit content (EDITOR+)
 */
export async function canEdit(
  userId: string,
  tenantId: string,
  environmentId: string
): Promise<boolean> {
  const check = await checkPermission(userId, tenantId, environmentId, 'EDITOR');
  return check.allowed;
}

/**
 * Check if user can manage settings (ADMIN+)
 */
export async function canManage(
  userId: string,
  tenantId: string,
  environmentId: string
): Promise<boolean> {
  const check = await checkPermission(userId, tenantId, environmentId, 'ADMIN');
  return check.allowed;
}

/**
 * Check if user is owner (OWNER)
 */
export async function isOwner(
  userId: string,
  tenantId: string
): Promise<boolean> {
  const membership = await prisma.tenantMember.findUnique({
    where: {
      userId_tenantId: { userId, tenantId },
    },
  });
  return membership?.role === 'OWNER';
}

/**
 * Check if user is super admin
 */
export async function isSuperAdmin(userId: string): Promise<boolean> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { isSuperAdmin: true },
  });
  return user?.isSuperAdmin ?? false;
}

/**
 * Get all tenants a user has access to
 */
export async function getUserTenants(userId: string) {
  const memberships = await prisma.tenantMember.findMany({
    where: { userId },
    include: {
      tenant: {
        include: {
          environments: {
            orderBy: { type: 'asc' },
          },
        },
      },
    },
    orderBy: {
      tenant: { name: 'asc' },
    },
  });

  return memberships.map((m) => ({
    ...m.tenant,
    role: m.role,
  }));
}
