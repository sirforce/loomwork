import { prisma } from '@/lib/db';
import type { TenantRole } from '@prisma/client';

export interface DeepLinkContext {
  tenant: {
    id: string;
    name: string;
    slug: string;
  };
  environment: {
    id: string;
    name: string;
    slug: string;
    type: string;
  };
  membership: {
    role: TenantRole;
  } | null;
  effectiveRole: TenantRole | null;
}

export interface DeepLinkError {
  type: 'TENANT_NOT_FOUND' | 'ENVIRONMENT_NOT_FOUND' | 'ACCESS_DENIED';
  message: string;
}

export type DeepLinkResult =
  | { success: true; context: DeepLinkContext }
  | { success: false; error: DeepLinkError };

/**
 * Resolve tenant and environment from URL slugs and check user access
 */
export async function resolveDeepLink(
  tenantSlug: string,
  envSlug: string,
  userId: string,
  isSuperAdmin: boolean = false
): Promise<DeepLinkResult> {
  // 1. Find tenant
  const tenant = await prisma.tenant.findUnique({
    where: { slug: tenantSlug },
    select: {
      id: true,
      name: true,
      slug: true,
    },
  });

  if (!tenant) {
    return {
      success: false,
      error: {
        type: 'TENANT_NOT_FOUND',
        message: `Tenant "${tenantSlug}" not found`,
      },
    };
  }

  // 2. Find environment
  const environment = await prisma.environment.findFirst({
    where: {
      tenantId: tenant.id,
      slug: envSlug,
    },
    select: {
      id: true,
      name: true,
      slug: true,
      type: true,
    },
  });

  if (!environment) {
    return {
      success: false,
      error: {
        type: 'ENVIRONMENT_NOT_FOUND',
        message: `Environment "${envSlug}" not found in tenant "${tenantSlug}"`,
      },
    };
  }

  // 3. Check membership
  const membership = await prisma.tenantMember.findFirst({
    where: {
      tenantId: tenant.id,
      userId,
    },
    select: {
      id: true,
      role: true,
    },
  });

  // 4. Check environment-specific access
  let effectiveRole: TenantRole | null = null;

  if (isSuperAdmin) {
    // Super admins have full access
    effectiveRole = 'OWNER';
  } else if (membership) {
    // Check for environment-specific role override
    const envAccess = await prisma.environmentAccess.findFirst({
      where: {
        memberId: membership.id,
        environmentId: environment.id,
      },
      select: {
        role: true,
      },
    });

    effectiveRole = envAccess?.role || membership.role;
  }

  if (!effectiveRole) {
    return {
      success: false,
      error: {
        type: 'ACCESS_DENIED',
        message: "You don't have access to this tenant or environment",
      },
    };
  }

  return {
    success: true,
    context: {
      tenant,
      environment,
      membership,
      effectiveRole,
    },
  };
}

/**
 * Update session context to match the deep link
 */
export async function updateSessionContext(
  sessionId: string,
  tenantId: string,
  environmentId: string
): Promise<void> {
  await prisma.session.update({
    where: { id: sessionId },
    data: {
      activeTenantId: tenantId,
      activeEnvironmentId: environmentId,
    },
  });
}

/**
 * Check if a role has write permissions
 */
export function canEdit(role: TenantRole | null): boolean {
  if (!role) return false;
  return ['OWNER', 'ADMIN', 'EDITOR'].includes(role);
}

/**
 * Check if a role has admin permissions
 */
export function canAdmin(role: TenantRole | null): boolean {
  if (!role) return false;
  return ['OWNER', 'ADMIN'].includes(role);
}

/**
 * Build content URL from parts
 */
export function buildContentUrl(
  tenantSlug: string,
  envSlug: string,
  contentType: 'pages' | 'posts' | 'collections' | 'media',
  ...pathParts: string[]
): string {
  const basePath = `/t/${tenantSlug}/e/${envSlug}/content/${contentType}`;
  if (pathParts.length === 0) return basePath;
  return `${basePath}/${pathParts.join('/')}`;
}

/**
 * Build settings URL
 */
export function buildSettingsUrl(
  tenantSlug: string,
  envSlug: string,
  settingsPage?: string
): string {
  const basePath = `/t/${tenantSlug}/e/${envSlug}/settings`;
  if (!settingsPage) return basePath;
  return `${basePath}/${settingsPage}`;
}
