import { generateKey, hashKey, keyPrefix } from './key-format';
import { issueEnvironmentKey, revokeEnvironmentKey } from './environment-keys';
import { prisma } from './db';
import type { ApiKeyType } from '@prisma/client';
import type { ApiKeyDisplay } from '@/types';

/**
 * Generate a secure API key
 * Format: cms_{type}_{random} (e.g., cms_read_abc123...)
 */
export function generateApiKey(type: ApiKeyType): string {
  return generateKey(type);
}

export function hashApiKey(key: string): string {
  return hashKey(key);
}

export function getKeyPrefix(key: string): string {
  return keyPrefix(key);
}

export async function createApiKey(
  environmentId: string,
  name: string,
  type: ApiKeyType,
  createdById?: string,
  expiresAt?: Date
): Promise<{ key: string; record: ApiKeyDisplay }> {
  const { key, record } = await issueEnvironmentKey({
    environmentId,
    type,
    name,
    createdById,
    expiresAt,
  });

  return {
    key,
    record: {
      id: record.id,
      name: record.name,
      keyPrefix: record.keyPrefix,
      type: record.type,
      lastUsedAt: record.lastUsedAt,
      expiresAt: record.expiresAt,
      createdAt: record.createdAt,
      createdBy: record.createdBy,
    },
  };
}

/**
 * List API keys for an environment (without actual keys)
 */
export async function listApiKeys(environmentId: string): Promise<ApiKeyDisplay[]> {
  const keys = await prisma.apiKey.findMany({
    where: { environmentId },
    include: {
      createdBy: {
        select: {
          name: true,
          email: true,
        },
      },
    },
    orderBy: { createdAt: 'desc' },
  });

  return keys.map((k) => ({
    id: k.id,
    name: k.name,
    keyPrefix: k.keyPrefix,
    type: k.type,
    lastUsedAt: k.lastUsedAt,
    expiresAt: k.expiresAt,
    createdAt: k.createdAt,
    createdBy: k.createdBy,
  }));
}

/**
 * Delete an API key
 */
export async function deleteApiKey(keyId: string): Promise<void> {
  const deleted = await prisma.apiKey.delete({
    where: { id: keyId },
  });
  if (deleted?.environmentId && deleted.keyHash) {
    await revokeEnvironmentKey(deleted);
  }
}

/**
 * Validate and look up an API key
 */
export async function validateApiKey(key: string) {
  const keyHash = hashApiKey(key);

  const apiKey = await prisma.apiKey.findUnique({
    where: { keyHash },
    include: {
      environment: {
        include: {
          tenant: true,
        },
      },
    },
  });

  if (!apiKey) {
    return null;
  }

  // Check expiration
  if (apiKey.expiresAt && apiKey.expiresAt < new Date()) {
    return null;
  }

  // Update last used timestamp
  await prisma.apiKey.update({
    where: { id: apiKey.id },
    data: { lastUsedAt: new Date() },
  });

  return {
    id: apiKey.id,
    type: apiKey.type,
    tenantId: apiKey.environment.tenant.id,
    environmentId: apiKey.environment.id,
  };
}

/**
 * Get write API key for an environment (for proxy requests)
 */
export async function getWriteApiKey(environmentId: string): Promise<string | null> {
  const key = await prisma.apiKey.findFirst({
    where: {
      environmentId,
      type: 'WRITE',
      OR: [
        { expiresAt: null },
        { expiresAt: { gt: new Date() } },
      ],
    },
    orderBy: { createdAt: 'desc' },
  });

  // Note: We store the hash, not the actual key
  // This function would need the actual key stored somewhere secure
  // For now, return null - in production, this would use a secrets manager
  return key ? key.keyHash : null;
}
