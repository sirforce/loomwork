import { prisma } from './db';
import { provisionEnvironment, revokeEnvironmentKey } from './environment-keys';
import type { EnvironmentType } from '@prisma/client';

export interface CreateEnvironmentInput {
  name: string;
  slug: string;
  type: EnvironmentType;
  color?: string;
  createDefaultKeys?: boolean;
}

export interface UpdateEnvironmentInput {
  name?: string;
  type?: EnvironmentType;
  color?: string;
}

/**
 * List all environments for a tenant
 */
export async function listEnvironments(tenantId: string) {
  return prisma.environment.findMany({
    where: { tenantId },
    include: {
      _count: {
        select: {
          apiKeys: true,
        },
      },
    },
    orderBy: { createdAt: 'asc' },
  });
}

/**
 * Get an environment by ID
 */
export async function getEnvironmentById(environmentId: string) {
  return prisma.environment.findUnique({
    where: { id: environmentId },
    include: {
      tenant: {
        select: {
          id: true,
          name: true,
          slug: true,
        },
      },
      apiKeys: {
        select: {
          id: true,
          name: true,
          keyPrefix: true,
          type: true,
          lastUsedAt: true,
          createdAt: true,
        },
        orderBy: { createdAt: 'desc' },
      },
    },
  });
}

/**
 * Create a new environment
 */
export async function createEnvironment(
  tenantId: string,
  data: CreateEnvironmentInput
) {
  // Check if slug already exists for this tenant
  const existing = await prisma.environment.findUnique({
    where: {
      tenantId_slug: {
        tenantId,
        slug: data.slug,
      },
    },
  });

  if (existing) {
    throw new Error('An environment with this slug already exists');
  }

  // Determine color based on type if not provided
  const typeColors: Record<EnvironmentType, string> = {
    DEVELOPMENT: '#22c55e',
    STAGING: '#f59e0b',
    PRODUCTION: '#ef4444',
  };

  const environment = await prisma.environment.create({
    data: {
      tenantId,
      name: data.name,
      slug: data.slug,
      type: data.type,
      color: data.color || typeColors[data.type],
    },
  });

  // Give the environment its own CMS API organization and default keys (spec 049)
  if (data.createDefaultKeys !== false) {
    await provisionEnvironment(environment.id);
  }

  return environment;
}

/**
 * Update an environment
 */
export async function updateEnvironment(
  environmentId: string,
  data: UpdateEnvironmentInput
) {
  return prisma.environment.update({
    where: { id: environmentId },
    data: {
      ...(data.name && { name: data.name }),
      ...(data.type && { type: data.type }),
      ...(data.color !== undefined && { color: data.color }),
    },
  });
}

/**
 * Delete an environment
 */
export async function deleteEnvironment(tenantId: string, environmentId: string) {
  // Check if this is the default environment
  const environment = await prisma.environment.findUnique({
    where: { id: environmentId },
  });

  if (!environment || environment.tenantId !== tenantId) {
    throw new Error('Environment not found');
  }

  if (environment.isDefault) {
    throw new Error('Cannot delete the default environment');
  }

  // Check if there's at least one other environment
  const environmentCount = await prisma.environment.count({
    where: { tenantId },
  });

  if (environmentCount <= 1) {
    throw new Error('Cannot delete the only environment');
  }

  // Stop the environment's keys working in the CMS API
  const keys = await prisma.apiKey.findMany({
    where: { environmentId },
    select: { environmentId: true, keyHash: true },
  });
  for (const key of keys) {
    await revokeEnvironmentKey(key);
  }

  await prisma.environment.delete({
    where: { id: environmentId },
  });
}

/**
 * Set an environment as the default
 */
export async function setDefaultEnvironment(
  tenantId: string,
  environmentId: string
) {
  const environment = await prisma.environment.findUnique({
    where: { id: environmentId },
  });

  if (!environment || environment.tenantId !== tenantId) {
    throw new Error('Environment not found');
  }

  // Unset current default and set new default in a transaction
  await prisma.$transaction([
    prisma.environment.updateMany({
      where: { tenantId, isDefault: true },
      data: { isDefault: false },
    }),
    prisma.environment.update({
      where: { id: environmentId },
      data: { isDefault: true },
    }),
  ]);

  return prisma.environment.findUnique({
    where: { id: environmentId },
  });
}

/**
 * Create default API keys for an environment
 */
