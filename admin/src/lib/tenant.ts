import { prisma } from './db';
import { provisionEnvironment } from './environment-keys';
import type { TenantWithEnvironments } from '@/types';

/**
 * Create a new tenant with default environments
 */
export async function createTenant(
  name: string,
  slug: string,
  ownerId: string,
  description?: string
): Promise<TenantWithEnvironments> {
  const tenant = await prisma.tenant.create({
    data: {
      name,
      slug,
      description,
      environments: {
        create: [
          {
            name: 'Development',
            slug: 'development',
            type: 'DEVELOPMENT',
            color: '#22c55e', // Green
            isDefault: true,
          },
          {
            name: 'Staging',
            slug: 'staging',
            type: 'STAGING',
            color: '#f59e0b', // Amber
          },
          {
            name: 'Production',
            slug: 'production',
            type: 'PRODUCTION',
            color: '#ef4444', // Red
          },
        ],
      },
      members: {
        create: {
          userId: ownerId,
          role: 'OWNER',
        },
      },
    },
    include: {
      environments: true,
    },
  });

  // Each environment gets its own CMS API organization and default keys (spec 049)
  for (const environment of tenant.environments) {
    await provisionEnvironment(environment.id);
  }

  return tenant;
}

/**
 * Get tenant by ID with environments
 */
export async function getTenantById(tenantId: string): Promise<TenantWithEnvironments | null> {
  return prisma.tenant.findUnique({
    where: { id: tenantId },
    include: {
      environments: {
        orderBy: { type: 'asc' },
      },
    },
  });
}

/**
 * Get tenant by slug with environments
 */
export async function getTenantBySlug(slug: string): Promise<TenantWithEnvironments | null> {
  return prisma.tenant.findUnique({
    where: { slug },
    include: {
      environments: {
        orderBy: { type: 'asc' },
      },
    },
  });
}

/**
 * Update tenant details
 */
export async function updateTenant(
  tenantId: string,
  data: {
    name?: string;
    description?: string;
    logo?: string;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    settings?: any;
  }
) {
  return prisma.tenant.update({
    where: { id: tenantId },
    data,
  });
}

/**
 * Delete tenant (cascades to environments, memberships, etc.)
 */
export async function deleteTenant(tenantId: string) {
  return prisma.tenant.delete({
    where: { id: tenantId },
  });
}

/**
 * Get default environment for a tenant
 */
export async function getDefaultEnvironment(tenantId: string) {
  return prisma.environment.findFirst({
    where: {
      tenantId,
      isDefault: true,
    },
  });
}

/**
 * Set session context (active tenant and environment)
 */
export async function setSessionContext(
  sessionToken: string,
  tenantId: string | null,
  environmentId: string | null
) {
  return prisma.session.update({
    where: { token: sessionToken },
    data: {
      activeTenantId: tenantId,
      activeEnvironmentId: environmentId,
    },
  });
}

/**
 * Get session context
 */
export async function getSessionContext(sessionToken: string) {
  return prisma.session.findUnique({
    where: { token: sessionToken },
    include: {
      tenant: {
        include: {
          environments: true,
        },
      },
      environment: true,
    },
  });
}
