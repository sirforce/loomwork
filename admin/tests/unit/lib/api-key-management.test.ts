import { describe, it, expect, vi, beforeEach } from 'vitest';

// Mock prisma
vi.mock('../../../src/lib/db', () => ({
  prisma: {
    apiKey: {
      create: vi.fn(),
      findMany: vi.fn(),
      findUnique: vi.fn(),
      findFirst: vi.fn(),
      delete: vi.fn(),
      update: vi.fn(),
    },
  },
}));

import { prisma } from '../../../src/lib/db';
import {
  generateApiKey,
  hashApiKey,
  getKeyPrefix,
  createApiKey,
  listApiKeys,
  deleteApiKey,
  validateApiKey,
} from '../../../src/lib/api-key';

describe('API Key Management', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('generateApiKey', () => {
    it('generates a read key with correct prefix', () => {
      const key = generateApiKey('READ');
      expect(key).toMatch(/^cms_read_[a-f0-9]{32}$/);
      expect(key.length).toBeGreaterThan(20);
    });

    it('generates a write key with correct prefix', () => {
      const key = generateApiKey('WRITE');
      expect(key).toMatch(/^cms_write_[a-f0-9]{32}$/);
      expect(key.length).toBeGreaterThan(20);
    });

    it('generates unique keys each time', () => {
      const key1 = generateApiKey('READ');
      const key2 = generateApiKey('READ');
      expect(key1).not.toBe(key2);
    });
  });

  describe('hashApiKey', () => {
    it('returns a SHA-256 hash', () => {
      const hash = hashApiKey('test-key');
      expect(hash).toMatch(/^[a-f0-9]{64}$/);
    });

    it('returns same hash for same input', () => {
      const hash1 = hashApiKey('test-key');
      const hash2 = hashApiKey('test-key');
      expect(hash1).toBe(hash2);
    });

    it('returns different hash for different input', () => {
      const hash1 = hashApiKey('test-key-1');
      const hash2 = hashApiKey('test-key-2');
      expect(hash1).not.toBe(hash2);
    });
  });

  describe('getKeyPrefix', () => {
    it('returns the first 16 characters', () => {
      const prefix = getKeyPrefix('cms_read_abcdefghijklmnop');
      expect(prefix).toBe('cms_read_abcdefg');
    });
  });

  describe('createApiKey', () => {
    it('creates an API key with correct data', async () => {
      const mockRecord = {
        id: 'key-1',
        name: 'Test Key',
        keyHash: 'hash123',
        keyPrefix: 'cms_read_abc',
        type: 'READ',
        environmentId: 'env-1',
        lastUsedAt: null,
        expiresAt: null,
        createdAt: new Date(),
        createdBy: { name: 'Test User', email: 'test@test.com' },
      };

      vi.mocked(prisma.apiKey.create).mockResolvedValue(mockRecord as never);

      const result = await createApiKey('env-1', 'Test Key', 'READ', 'user-1');

      expect(result.key).toMatch(/^cms_read_/);
      expect(result.record.name).toBe('Test Key');
      expect(result.record.type).toBe('READ');
      expect(prisma.apiKey.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          name: 'Test Key',
          type: 'READ',
          environmentId: 'env-1',
          createdById: 'user-1',
        }),
        include: {
          createdBy: {
            select: {
              name: true,
              email: true,
            },
          },
        },
      });
    });

    it('creates an API key with expiration date', async () => {
      const mockRecord = {
        id: 'key-1',
        name: 'Expiring Key',
        keyHash: 'hash123',
        keyPrefix: 'cms_write_ab',
        type: 'WRITE',
        environmentId: 'env-1',
        lastUsedAt: null,
        expiresAt: new Date('2025-12-31'),
        createdAt: new Date(),
        createdBy: null,
      };

      vi.mocked(prisma.apiKey.create).mockResolvedValue(mockRecord as never);

      const expiresAt = new Date('2025-12-31');
      await createApiKey('env-1', 'Expiring Key', 'WRITE', undefined, expiresAt);

      expect(prisma.apiKey.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          expiresAt,
        }),
        include: expect.anything(),
      });
    });
  });

  describe('listApiKeys', () => {
    it('returns list of keys without hashes', async () => {
      const mockKeys = [
        {
          id: 'key-1',
          name: 'Read Key',
          keyHash: 'should-not-be-returned',
          keyPrefix: 'cms_read_abc',
          type: 'READ',
          lastUsedAt: new Date(),
          expiresAt: null,
          createdAt: new Date(),
          createdBy: { name: 'Test', email: 'test@test.com' },
        },
        {
          id: 'key-2',
          name: 'Write Key',
          keyHash: 'should-not-be-returned',
          keyPrefix: 'cms_write_xy',
          type: 'WRITE',
          lastUsedAt: null,
          expiresAt: new Date('2025-12-31'),
          createdAt: new Date(),
          createdBy: null,
        },
      ];

      vi.mocked(prisma.apiKey.findMany).mockResolvedValue(mockKeys as never);

      const result = await listApiKeys('env-1');

      expect(result).toHaveLength(2);
      expect(result[0]).not.toHaveProperty('keyHash');
      expect(result[0]).toHaveProperty('keyPrefix');
      expect(result[0].name).toBe('Read Key');
      expect(result[1].name).toBe('Write Key');
    });
  });

  describe('deleteApiKey', () => {
    it('deletes the API key', async () => {
      vi.mocked(prisma.apiKey.delete).mockResolvedValue({} as never);

      await deleteApiKey('key-1');

      expect(prisma.apiKey.delete).toHaveBeenCalledWith({
        where: { id: 'key-1' },
      });
    });
  });

  describe('validateApiKey', () => {
    it('returns null for non-existent key', async () => {
      vi.mocked(prisma.apiKey.findUnique).mockResolvedValue(null);

      const result = await validateApiKey('invalid-key');

      expect(result).toBeNull();
    });

    it('returns null for expired key', async () => {
      vi.mocked(prisma.apiKey.findUnique).mockResolvedValue({
        id: 'key-1',
        type: 'READ',
        expiresAt: new Date('2020-01-01'), // Expired
        environment: {
          id: 'env-1',
          tenant: { id: 'tenant-1' },
        },
      } as never);

      const result = await validateApiKey('some-key');

      expect(result).toBeNull();
    });

    it('returns key context for valid key', async () => {
      vi.mocked(prisma.apiKey.findUnique).mockResolvedValue({
        id: 'key-1',
        type: 'READ',
        expiresAt: null,
        environment: {
          id: 'env-1',
          tenant: { id: 'tenant-1' },
        },
      } as never);
      vi.mocked(prisma.apiKey.update).mockResolvedValue({} as never);

      const result = await validateApiKey('valid-key');

      expect(result).toEqual({
        id: 'key-1',
        type: 'READ',
        tenantId: 'tenant-1',
        environmentId: 'env-1',
      });
    });

    it('updates lastUsedAt timestamp', async () => {
      vi.mocked(prisma.apiKey.findUnique).mockResolvedValue({
        id: 'key-1',
        type: 'WRITE',
        expiresAt: null,
        environment: {
          id: 'env-1',
          tenant: { id: 'tenant-1' },
        },
      } as never);
      vi.mocked(prisma.apiKey.update).mockResolvedValue({} as never);

      await validateApiKey('valid-key');

      expect(prisma.apiKey.update).toHaveBeenCalledWith({
        where: { id: 'key-1' },
        data: { lastUsedAt: expect.any(Date) },
      });
    });
  });
});
