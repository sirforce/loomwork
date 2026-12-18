import { generateKey, hashKey, isValidKeyFormat, keyPrefix } from './key-format';
import { prisma } from './db';
import { issueEnvironmentKey, revokeEnvironmentKey } from './environment-keys';
import { isProvisioningEnabled, registerToken } from './cms-provisioning';
import { open } from './secret-box';

// Re-export types from Prisma
export type ApiKeyRole = 'PRIMARY' | 'SECONDARY';
export type ApiKeyStatus = 'ACTIVE' | 'EXPIRED' | 'REVOKED' | 'ROTATED';
export type ApiKeyType = 'READ' | 'WRITE';

// Key format: see ./key-format.ts (shared with the CMS API)

export interface GeneratedKey {
  key: string;
  hash: string;
  prefix: string;
}

export interface ApiKeyContext {
  keyId: string;
  keyType: ApiKeyType;
  keyRole: ApiKeyRole;
  tenantId: string;
  environmentId: string;
  environment: {
    id: string;
    tenantId: string;
  };
}

/**
 * Generate a new API key with proper format
 */
export function generateApiKey(type: ApiKeyType): GeneratedKey {
  const key = generateKey(type);
  return { key, hash: hashKey(key), prefix: keyPrefix(key) };
}

export { hashKey, isValidKeyFormat };

export interface GenerateSecondaryKeyOptions {
  name: string;
  gracePeriodDays: number;
  createdById: string;
}

/**
 * Generate a secondary key for rotation
 */
export async function generateSecondaryKey(
  primaryKeyId: string,
  options: GenerateSecondaryKeyOptions
) {
  const primaryKey = await prisma.apiKey.findUnique({
    where: { id: primaryKeyId },
  });

  if (!primaryKey) {
    throw new Error('Primary key not found');
  }

  if (primaryKey.role !== 'PRIMARY') {
    throw new Error('Can only generate secondary for primary keys');
  }

  if (primaryKey.status !== 'ACTIVE') {
    throw new Error('Primary key is not active');
  }

  // Check if a secondary key already exists
  const existingSecondary = await prisma.apiKey.findFirst({
    where: {
      primaryKeyId: primaryKeyId,
      status: 'ACTIVE',
    },
  });

  if (existingSecondary) {
    throw new Error('Secondary key already exists for this primary');
  }

  // Generate the secondary key
  const expiresAt = new Date();
  expiresAt.setDate(expiresAt.getDate() + options.gracePeriodDays);

  const { key, record: secondaryKey } = await issueEnvironmentKey({
    environmentId: primaryKey.environmentId,
    type: primaryKey.type as ApiKeyType,
    name: options.name,
    role: 'SECONDARY',
    primaryKeyId,
    gracePeriodDays: options.gracePeriodDays,
    expiresAt,
    createdById: options.createdById,
  });

  return {
    ...secondaryKey,
    key, // Only returned on creation
  };
}

export interface RotateKeyOptions {
  graceHours: number;
  rotatedById: string;
}

export interface RotationResult {
  newPrimary: {
    id: string;
    role: string;
    status: string;
  };
  oldPrimary: {
    id: string;
    status: string;
    validUntil?: Date;
  };
}

/**
 * Rotate keys - promote secondary to primary
 */
export async function rotateApiKey(
  primaryKeyId: string,
  options: RotateKeyOptions
): Promise<RotationResult> {
  const primaryKey = await prisma.apiKey.findUnique({
    where: { id: primaryKeyId },
  });

  if (!primaryKey) {
    throw new Error('Primary key not found');
  }

  if (primaryKey.role !== 'PRIMARY' || primaryKey.status !== 'ACTIVE') {
    throw new Error('Key is not an active primary key');
  }

  // Find the secondary key
  const secondaryKey = await prisma.apiKey.findFirst({
    where: {
      primaryKeyId: primaryKeyId,
      status: 'ACTIVE',
      role: 'SECONDARY',
    },
  });

  if (!secondaryKey) {
    throw new Error('No secondary key to rotate');
  }

  // Calculate when old primary should be fully invalidated
  let revokedAt: Date | null = null;
  let newStatus: ApiKeyStatus = 'ROTATED';

  if (options.graceHours <= 0) {
    // Immediate revocation
    revokedAt = new Date();
    newStatus = 'REVOKED';
  } else {
    // Grace period
    revokedAt = new Date();
    revokedAt.setHours(revokedAt.getHours() + options.graceHours);
  }

  // Update old primary
  const updatedOldPrimary = await prisma.apiKey.update({
    where: { id: primaryKeyId },
    data: {
      status: newStatus,
      revokedAt,
      revokedById: options.rotatedById,
      revokeReason: `Rotated to ${secondaryKey.id}`,
    },
  });

  if (newStatus === 'REVOKED') {
    await revokeEnvironmentKey(primaryKey);
  }

  // Promote secondary to primary
  const newPrimary = await prisma.apiKey.update({
    where: { id: secondaryKey.id },
    data: {
      role: 'PRIMARY',
      primaryKeyId: null,
      expiresAt: null, // Primary keys don't expire
    },
  });

  return {
    newPrimary: {
      id: newPrimary.id,
      role: newPrimary.role,
      status: newPrimary.status,
    },
    oldPrimary: {
      id: updatedOldPrimary.id,
      status: updatedOldPrimary.status,
      validUntil: revokedAt || undefined,
    },
  };
}

export interface ExtendKeyOptions {
  additionalDays: number;
}

/**
 * Extend a secondary key's expiration
 */
export async function extendSecondaryKey(
  keyId: string,
  options: ExtendKeyOptions
) {
  const key = await prisma.apiKey.findUnique({
    where: { id: keyId },
  });

  if (!key) {
    throw new Error('Key not found');
  }

  if (key.role !== 'SECONDARY') {
    throw new Error('Can only extend secondary keys');
  }

  if (key.status !== 'ACTIVE') {
    throw new Error('Key is not active');
  }

  const currentExpiry = key.expiresAt || new Date();
  const newExpiry = new Date(currentExpiry);
  newExpiry.setDate(newExpiry.getDate() + options.additionalDays);

  const updated = await prisma.apiKey.update({
    where: { id: keyId },
    data: {
      expiresAt: newExpiry,
    },
  });

  // Keep the CMS API's expires_at in sync (contract: API key expiry)
  if (isProvisioningEnabled() && updated.keyEncrypted) {
    await registerToken(updated.environmentId, {
      token: open(updated.keyEncrypted),
      type: updated.type as 'READ' | 'WRITE',
      name: updated.name,
      expires_at: newExpiry.toISOString(),
    });
  }

  return updated;
}

/**
 * Validate an API key and return context
 */
export async function validateApiKey(
  keyValue: string
): Promise<ApiKeyContext | null> {
  const keyHash = hashKey(keyValue);

  const key = await prisma.apiKey.findUnique({
    where: { keyHash },
    include: {
      environment: true,
    },
  });

  if (!key) {
    return null;
  }

  // Check status
  if (key.status === 'REVOKED') {
    throw new Error('API key has been revoked');
  }

  if (key.status === 'EXPIRED') {
    throw new Error('API key has expired');
  }

  if (key.status === 'ROTATED') {
    // Check if still in grace period
    if (key.revokedAt && new Date() > key.revokedAt) {
      throw new Error('API key has been rotated and is no longer valid');
    }
    // Still in grace period - allow but could log warning
  }

  // Check expiry for secondary keys
  if (key.role === 'SECONDARY' && key.expiresAt) {
    if (new Date() > key.expiresAt) {
      // Mark as expired
      await prisma.apiKey.update({
        where: { id: key.id },
        data: { status: 'EXPIRED' },
      });
      throw new Error('Secondary API key has expired');
    }
  }

  // Update usage stats
  await prisma.apiKey.update({
    where: { id: key.id },
    data: {
      lastUsedAt: new Date(),
      usageCount: { increment: 1 },
    },
  });

  return {
    keyId: key.id,
    keyType: key.type as ApiKeyType,
    keyRole: key.role as ApiKeyRole,
    tenantId: key.environment.tenantId,
    environmentId: key.environmentId,
    environment: {
      id: key.environment.id,
      tenantId: key.environment.tenantId,
    },
  };
}

export interface RevokeKeyOptions {
  reason: string;
  revokedById: string;
}

/**
 * Revoke an API key
 */
export async function revokeApiKey(keyId: string, options: RevokeKeyOptions) {
  const key = await prisma.apiKey.findUnique({
    where: { id: keyId },
  });

  if (!key) {
    throw new Error('Key not found');
  }

  if (key.status === 'REVOKED') {
    throw new Error('Key is already revoked');
  }

  const updated = await prisma.apiKey.update({
    where: { id: keyId },
    data: {
      status: 'REVOKED',
      revokedAt: new Date(),
      revokedById: options.revokedById,
      revokeReason: options.reason,
    },
  });
  await revokeEnvironmentKey(key);
  return updated;
}

export interface SetApiKeyOptions {
  tenantId: string;
  environmentId: string;
  type: ApiKeyType;
  key: string;
  name?: string;
  reason: string;
  createdById: string;
  replaceExisting?: boolean;
}

/**
 * Set a specific API key value (Platform Admin only)
 * Used for migrations and disaster recovery
 */
export async function setApiKey(options: SetApiKeyOptions) {
  // Validate key format
  if (!isValidKeyFormat(options.key)) {
    throw new Error(
      'Invalid key format. Key must match: cms_{read|write}_{32 lowercase hex chars}'
    );
  }

  // Validate key type matches prefix
  const expectedPrefix = options.type === 'READ' ? 'cms_read_' : 'cms_write_';
  if (!options.key.startsWith(expectedPrefix)) {
    throw new Error(
      `Key prefix doesn't match type. Expected ${expectedPrefix} for ${options.type} key`
    );
  }

  // Check for duplicate key
  const keyHash = hashKey(options.key);
  const existingKey = await prisma.apiKey.findFirst({
    where: { keyHash },
  });

  if (existingKey) {
    throw new Error('Key already exists in the system');
  }

  // Verify environment exists and belongs to tenant
  const environment = await prisma.environment.findUnique({
    where: { id: options.environmentId },
  });

  if (!environment || environment.tenantId !== options.tenantId) {
    throw new Error('Environment not found or does not belong to tenant');
  }

  // Check for existing primary key of same type
  const existingPrimary = await prisma.apiKey.findFirst({
    where: {
      environmentId: options.environmentId,
      type: options.type,
      role: 'PRIMARY',
      status: 'ACTIVE',
    },
  });

  let replacedKeyId: string | undefined;

  if (existingPrimary) {
    if (!options.replaceExisting) {
      throw new Error(
        `A primary ${options.type.toLowerCase()} key already exists. Set replaceExisting: true to replace it.`
      );
    }

    // Revoke the existing key
    await prisma.apiKey.update({
      where: { id: existingPrimary.id },
      data: {
        status: 'REVOKED',
        revokedAt: new Date(),
        revokedById: options.createdById,
        revokeReason: `Replaced by platform admin: ${options.reason}`,
      },
    });
    await revokeEnvironmentKey(existingPrimary);
    replacedKeyId = existingPrimary.id;
  }

  // Create the new key
  const { record: newKey } = await issueEnvironmentKey({
    environmentId: options.environmentId,
    type: options.type,
    name: options.name || `${options.type} Key (Set by Admin)`,
    key: options.key,
    role: 'PRIMARY',
    createdById: options.createdById,
  });

  return {
    ...newKey,
    replacedKeyId,
  };
}

/**
 * Process expired keys - run as a scheduled job
 */
export async function processExpiredKeys(): Promise<{
  expiredSecondary: number;
  revokedRotated: number;
}> {
  const now = new Date();

  const secondaryWhere = { role: 'SECONDARY' as const, status: 'ACTIVE' as const, expiresAt: { lt: now } };
  const rotatedWhere = { status: 'ROTATED' as const, revokedAt: { lt: now } };
  const select = { environmentId: true, keyHash: true };
  const expiring = (await prisma.apiKey.findMany({ where: secondaryWhere, select })) ?? [];
  const graceOver = (await prisma.apiKey.findMany({ where: rotatedWhere, select })) ?? [];

  // Expire secondary keys past their expiration
  const expiredSecondary = await prisma.apiKey.updateMany({
    where: {
      role: 'SECONDARY',
      status: 'ACTIVE',
      expiresAt: { lt: now },
    },
    data: {
      status: 'EXPIRED',
    },
  });

  // Fully revoke rotated keys past their grace period
  const revokedRotated = await prisma.apiKey.updateMany({
    where: {
      status: 'ROTATED',
      revokedAt: { lt: now },
    },
    data: {
      status: 'REVOKED',
    },
  });

  // Stop the keys working in the CMS API too; one failure shouldn't block the rest
  for (const key of [...expiring, ...graceOver]) {
    await revokeEnvironmentKey(key).catch((error) => {
      console.error(`[api-keys] Failed to revoke key in CMS API for environment ${key.environmentId}:`, error);
    });
  }

  return {
    expiredSecondary: expiredSecondary.count,
    revokedRotated: revokedRotated.count,
  };
}

/**
 * Get all keys for an environment
 */
export async function getEnvironmentKeys(environmentId: string) {
  return prisma.apiKey.findMany({
    where: {
      environmentId,
      status: { in: ['ACTIVE', 'ROTATED'] },
    },
    include: {
      createdBy: {
        select: { id: true, email: true, name: true },
      },
      primaryKey: {
        select: { id: true, keyPrefix: true },
      },
    },
    orderBy: [{ type: 'asc' }, { role: 'asc' }, { createdAt: 'desc' }],
  });
}

/**
 * Create initial primary keys for a new environment
 */
export async function createInitialKeys(
  environmentId: string,
  createdById: string
): Promise<{ readKey: string; writeKey: string }> {
  const read = await issueEnvironmentKey({ environmentId, type: 'READ', name: 'Read Key', role: 'PRIMARY', createdById });
  const write = await issueEnvironmentKey({ environmentId, type: 'WRITE', name: 'Write Key', role: 'PRIMARY', createdById });

  return {
    readKey: read.key,
    writeKey: write.key,
  };
}
