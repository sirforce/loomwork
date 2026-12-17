import { describe, it, expect, vi, beforeEach } from 'vitest';

// Mock prisma
vi.mock('../../../src/lib/db', () => ({
  prisma: {
    apiKey: {
      findUnique: vi.fn(),
      findFirst: vi.fn(),
      findMany: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      updateMany: vi.fn(),
    },
    environment: {
      findUnique: vi.fn(),
    },
  },
}));

import { prisma } from '../../../src/lib/db';
import {
  generateApiKey,
  generateSecondaryKey,
  rotateApiKey,
  extendSecondaryKey,
  validateApiKey,
  revokeApiKey,
  setApiKey,
  processExpiredKeys,
  isValidKeyFormat,
} from '../../../src/lib/api-key-rotation';

describe('API Key Rotation', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('generateApiKey', () => {
    it('generates a read key with correct prefix', () => {
      const result = generateApiKey('READ');

      expect(result.key).toMatch(/^cms_read_[a-f0-9]{32}$/);
      expect(result.prefix).toBe(result.key.substring(0, 16));
      expect(result.hash).toHaveLength(64); // SHA-256 hex
    });

    it('generates a write key with correct prefix', () => {
      const result = generateApiKey('WRITE');

      expect(result.key).toMatch(/^cms_write_[a-f0-9]{32}$/);
      expect(result.prefix).toBe(result.key.substring(0, 16));
    });

    it('generates unique keys each time', () => {
      const result1 = generateApiKey('READ');
      const result2 = generateApiKey('READ');

      expect(result1.key).not.toBe(result2.key);
      expect(result1.hash).not.toBe(result2.hash);
    });
  });

  describe('generateSecondaryKey', () => {
    it('creates a secondary key for an existing primary', async () => {
      const primaryKey = {
        id: 'key-1',
        environmentId: 'env-1',
        type: 'READ',
        role: 'PRIMARY',
        status: 'ACTIVE',
      };

      vi.mocked(prisma.apiKey.findUnique).mockResolvedValue(primaryKey as never);
      vi.mocked(prisma.apiKey.findFirst).mockResolvedValue(null); // No existing secondary
      vi.mocked(prisma.apiKey.create).mockResolvedValue({
        ...primaryKey,
        id: 'key-2',
        role: 'SECONDARY',
        expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
      } as never);

      const result = await generateSecondaryKey('key-1', {
        name: 'Secondary Key',
        gracePeriodDays: 7,
        createdById: 'user-1',
      });

      expect(result.role).toBe('SECONDARY');
      expect(result.expiresAt).toBeDefined();
      expect(prisma.apiKey.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            role: 'SECONDARY',
            primaryKeyId: 'key-1',
          }),
        })
      );
    });

    it('throws error if primary key not found', async () => {
      vi.mocked(prisma.apiKey.findUnique).mockResolvedValue(null);

      await expect(
        generateSecondaryKey('non-existent', {
          name: 'Secondary',
          gracePeriodDays: 7,
          createdById: 'user-1',
        })
      ).rejects.toThrow('Primary key not found');
    });

    it('throws error if key is not primary', async () => {
      vi.mocked(prisma.apiKey.findUnique).mockResolvedValue({
        id: 'key-1',
        role: 'SECONDARY',
      } as never);

      await expect(
        generateSecondaryKey('key-1', {
          name: 'Secondary',
          gracePeriodDays: 7,
          createdById: 'user-1',
        })
      ).rejects.toThrow('Can only generate secondary for primary keys');
    });

    it('throws error if secondary already exists', async () => {
      vi.mocked(prisma.apiKey.findUnique).mockResolvedValue({
        id: 'key-1',
        role: 'PRIMARY',
        status: 'ACTIVE',
        environmentId: 'env-1',
        type: 'READ',
      } as never);

      vi.mocked(prisma.apiKey.findFirst).mockResolvedValue({
        id: 'key-2',
        role: 'SECONDARY',
      } as never);

      await expect(
        generateSecondaryKey('key-1', {
          name: 'Secondary',
          gracePeriodDays: 7,
          createdById: 'user-1',
        })
      ).rejects.toThrow('Secondary key already exists');
    });
  });

  describe('rotateApiKey', () => {
    it('promotes secondary to primary and marks old as rotated', async () => {
      const primaryKey = {
        id: 'key-1',
        role: 'PRIMARY',
        status: 'ACTIVE',
        environmentId: 'env-1',
        type: 'READ',
      };

      const secondaryKey = {
        id: 'key-2',
        role: 'SECONDARY',
        status: 'ACTIVE',
        primaryKeyId: 'key-1',
        environmentId: 'env-1',
        type: 'READ',
      };

      vi.mocked(prisma.apiKey.findUnique).mockResolvedValue(primaryKey as never);
      vi.mocked(prisma.apiKey.findFirst).mockResolvedValue(secondaryKey as never);
      vi.mocked(prisma.apiKey.update as unknown as (args: any) => Promise<unknown>).mockImplementation(async ({ where }) => {
        if (where.id === 'key-1') {
          return { ...primaryKey, status: 'ROTATED', role: 'PRIMARY' } as never;
        }
        return { ...secondaryKey, role: 'PRIMARY', primaryKeyId: null } as never;
      });

      const result = await rotateApiKey('key-1', {
        graceHours: 24,
        rotatedById: 'user-1',
      });

      expect(result.newPrimary.id).toBe('key-2');
      expect(result.newPrimary.role).toBe('PRIMARY');
      expect(result.oldPrimary.status).toBe('ROTATED');
    });

    it('throws error if no secondary key exists', async () => {
      vi.mocked(prisma.apiKey.findUnique).mockResolvedValue({
        id: 'key-1',
        role: 'PRIMARY',
        status: 'ACTIVE',
        environmentId: 'env-1',
        type: 'READ',
      } as never);

      vi.mocked(prisma.apiKey.findFirst).mockResolvedValue(null);

      await expect(
        rotateApiKey('key-1', { graceHours: 24, rotatedById: 'user-1' })
      ).rejects.toThrow('No secondary key to rotate');
    });

    it('immediately revokes old key when graceHours is 0', async () => {
      const primaryKey = {
        id: 'key-1',
        role: 'PRIMARY',
        status: 'ACTIVE',
        environmentId: 'env-1',
        type: 'READ',
      };

      const secondaryKey = {
        id: 'key-2',
        role: 'SECONDARY',
        status: 'ACTIVE',
        primaryKeyId: 'key-1',
      };

      vi.mocked(prisma.apiKey.findUnique).mockResolvedValue(primaryKey as never);
      vi.mocked(prisma.apiKey.findFirst).mockResolvedValue(secondaryKey as never);
      vi.mocked(prisma.apiKey.update as unknown as (args: any) => Promise<unknown>).mockImplementation(async ({ where, data }) => {
        if (where.id === 'key-1') {
          return { ...primaryKey, status: data.status } as never;
        }
        return { ...secondaryKey, role: 'PRIMARY' } as never;
      });

      const result = await rotateApiKey('key-1', {
        graceHours: 0,
        rotatedById: 'user-1',
      });

      expect(result.oldPrimary.status).toBe('REVOKED');
    });
  });

  describe('extendSecondaryKey', () => {
    it('extends expiration by specified days', async () => {
      const now = new Date();
      const originalExpiry = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);

      vi.mocked(prisma.apiKey.findUnique).mockResolvedValue({
        id: 'key-1',
        role: 'SECONDARY',
        status: 'ACTIVE',
        expiresAt: originalExpiry,
      } as never);

      vi.mocked(prisma.apiKey.update as unknown as (args: any) => Promise<unknown>).mockImplementation(async ({ data }) => ({
        id: 'key-1',
        role: 'SECONDARY',
        expiresAt: data.expiresAt,
      } as never));

      const result = await extendSecondaryKey('key-1', { additionalDays: 7 });

      expect(result.expiresAt!.getTime()).toBeGreaterThan(originalExpiry.getTime());
    });

    it('throws error if key is not secondary', async () => {
      vi.mocked(prisma.apiKey.findUnique).mockResolvedValue({
        id: 'key-1',
        role: 'PRIMARY',
      } as never);

      await expect(
        extendSecondaryKey('key-1', { additionalDays: 7 })
      ).rejects.toThrow('Can only extend secondary keys');
    });
  });

  describe('validateApiKey', () => {
    it('returns context for valid primary key', async () => {
      const key = {
        id: 'key-1',
        keyHash: 'hash123',
        type: 'READ',
        role: 'PRIMARY',
        status: 'ACTIVE',
        environmentId: 'env-1',
        environment: { id: 'env-1', tenantId: 'tenant-1' },
      };

      vi.mocked(prisma.apiKey.findUnique).mockResolvedValue(key as never);
      vi.mocked(prisma.apiKey.update).mockResolvedValue(key as never);

      const result = await validateApiKey('cms_rd_test123');

      expect(result).toBeDefined();
      expect(result?.keyId).toBe('key-1');
      expect(result?.keyType).toBe('READ');
    });

    it('returns context for valid secondary key', async () => {
      const key = {
        id: 'key-1',
        type: 'READ',
        role: 'SECONDARY',
        status: 'ACTIVE',
        expiresAt: new Date(Date.now() + 1000000),
        environmentId: 'env-1',
        environment: { id: 'env-1', tenantId: 'tenant-1' },
      };

      vi.mocked(prisma.apiKey.findUnique).mockResolvedValue(key as never);
      vi.mocked(prisma.apiKey.update).mockResolvedValue(key as never);

      const result = await validateApiKey('cms_rd_test123');

      expect(result).toBeDefined();
      expect(result?.keyRole).toBe('SECONDARY');
    });

    it('throws error for revoked key', async () => {
      vi.mocked(prisma.apiKey.findUnique).mockResolvedValue({
        id: 'key-1',
        status: 'REVOKED',
      } as never);

      await expect(validateApiKey('cms_rd_test123')).rejects.toThrow(
        'API key has been revoked'
      );
    });

    it('throws error for expired secondary key', async () => {
      vi.mocked(prisma.apiKey.findUnique).mockResolvedValue({
        id: 'key-1',
        role: 'SECONDARY',
        status: 'ACTIVE',
        expiresAt: new Date(Date.now() - 1000),
      } as never);

      vi.mocked(prisma.apiKey.update).mockResolvedValue({} as never);

      await expect(validateApiKey('cms_rd_test123')).rejects.toThrow(
        'Secondary API key has expired'
      );
    });

    it('returns null for non-existent key', async () => {
      vi.mocked(prisma.apiKey.findUnique).mockResolvedValue(null);

      const result = await validateApiKey('cms_rd_nonexistent');

      expect(result).toBeNull();
    });
  });

  describe('revokeApiKey', () => {
    it('revokes an active key', async () => {
      vi.mocked(prisma.apiKey.findUnique).mockResolvedValue({
        id: 'key-1',
        status: 'ACTIVE',
      } as never);

      vi.mocked(prisma.apiKey.update).mockResolvedValue({
        id: 'key-1',
        status: 'REVOKED',
        revokedAt: new Date(),
        revokedById: 'user-1',
        revokeReason: 'Compromised',
      } as never);

      const result = await revokeApiKey('key-1', {
        reason: 'Compromised',
        revokedById: 'user-1',
      });

      expect(result.status).toBe('REVOKED');
      expect(result.revokeReason).toBe('Compromised');
    });

    it('throws error if key already revoked', async () => {
      vi.mocked(prisma.apiKey.findUnique).mockResolvedValue({
        id: 'key-1',
        status: 'REVOKED',
      } as never);

      await expect(
        revokeApiKey('key-1', { reason: 'Test', revokedById: 'user-1' })
      ).rejects.toThrow('Key is already revoked');
    });
  });

  describe('setApiKey (Platform Admin)', () => {
    it('sets a custom key value', async () => {
      vi.mocked(prisma.apiKey.findFirst).mockResolvedValue(null); // No duplicate
      vi.mocked(prisma.environment.findUnique).mockResolvedValue({
        id: 'env-1',
        tenantId: 'tenant-1',
      } as never);

      vi.mocked(prisma.apiKey.create).mockResolvedValue({
        id: 'key-1',
        keyPrefix: 'cms_read_0123456',
        type: 'READ',
        role: 'PRIMARY',
        status: 'ACTIVE',
      } as never);

      const result = await setApiKey({
        tenantId: 'tenant-1',
        environmentId: 'env-1',
        type: 'READ',
        key: 'cms_read_0123456789abcdef0123456789abcdef',
        name: 'Custom Key',
        reason: 'Migration',
        createdById: 'admin-1',
      });

      expect(result.keyPrefix).toBe('cms_read_0123456');
      expect(result.role).toBe('PRIMARY');
    });

    it('throws error for invalid key format', async () => {
      await expect(
        setApiKey({
          tenantId: 'tenant-1',
          environmentId: 'env-1',
          type: 'READ',
          key: 'invalid_key',
          name: 'Test',
          reason: 'Test',
          createdById: 'admin-1',
        })
      ).rejects.toThrow('Invalid key format');
    });

    it('throws error for duplicate key', async () => {
      vi.mocked(prisma.apiKey.findFirst).mockResolvedValue({
        id: 'existing-key',
      } as never);

      await expect(
        setApiKey({
          tenantId: 'tenant-1',
          environmentId: 'env-1',
          type: 'READ',
          key: 'cms_read_0123456789abcdef0123456789abcdef',
          name: 'Test',
          reason: 'Test',
          createdById: 'admin-1',
        })
      ).rejects.toThrow('Key already exists');
    });

    it('replaces existing key when requested', async () => {
      const existingKey = {
        id: 'old-key',
        type: 'READ',
        role: 'PRIMARY',
        status: 'ACTIVE',
      };

      vi.mocked(prisma.apiKey.findFirst)
        .mockResolvedValueOnce(null) // No duplicate hash
        .mockResolvedValueOnce(existingKey as never); // Existing primary

      vi.mocked(prisma.environment.findUnique).mockResolvedValue({
        id: 'env-1',
        tenantId: 'tenant-1',
      } as never);

      vi.mocked(prisma.apiKey.update).mockResolvedValue({
        ...existingKey,
        status: 'REVOKED',
      } as never);

      vi.mocked(prisma.apiKey.create).mockResolvedValue({
        id: 'new-key',
        role: 'PRIMARY',
        status: 'ACTIVE',
      } as never);

      const result = await setApiKey({
        tenantId: 'tenant-1',
        environmentId: 'env-1',
        type: 'READ',
        key: 'cms_read_0123456789abcdef0123456789abcdef',
        name: 'Replaced Key',
        reason: 'Migration',
        createdById: 'admin-1',
        replaceExisting: true,
      });

      expect(result.id).toBe('new-key');
      expect(prisma.apiKey.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 'old-key' },
          data: expect.objectContaining({ status: 'REVOKED' }),
        })
      );
    });
  });

  describe('processExpiredKeys', () => {
    it('expires secondary keys past expiration', async () => {
      vi.mocked(prisma.apiKey.updateMany).mockResolvedValue({ count: 2 } as never);

      const result = await processExpiredKeys();

      expect(result.expiredSecondary).toBe(2);
      expect(prisma.apiKey.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            role: 'SECONDARY',
            status: 'ACTIVE',
          }),
          data: { status: 'EXPIRED' },
        })
      );
    });

    it('revokes rotated keys past grace period', async () => {
      vi.mocked(prisma.apiKey.updateMany)
        .mockResolvedValueOnce({ count: 0 } as never) // expired secondary
        .mockResolvedValueOnce({ count: 1 } as never); // revoked rotated

      const result = await processExpiredKeys();

      expect(result.revokedRotated).toBe(1);
    });
  });
});

describe('API Key Format Validation', () => {
  // Keys must match the CMS API's own format exactly: cms_(read|write)_ + 32 hex
  describe('isValidKeyFormat', () => {
    it('accepts read and write keys in the API format', () => {
      expect(isValidKeyFormat('cms_read_0123456789abcdef0123456789abcdef')).toBe(true);
      expect(isValidKeyFormat('cms_write_0123456789abcdef0123456789abcdef')).toBe(true);
    });

    it('rejects other prefixes, characters and lengths', () => {
      expect(isValidKeyFormat('sk_live_abc123')).toBe(false);
      expect(isValidKeyFormat('cms_rd_0123456789abcdef0123456789abcdef')).toBe(false);
      expect(isValidKeyFormat('cms_read_0123456789ABCDEF0123456789ABCDEF')).toBe(false);
      expect(isValidKeyFormat('cms_read_abc')).toBe(false);
    });
  });
});
