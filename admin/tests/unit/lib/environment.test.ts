import { describe, it, expect, vi, beforeEach } from 'vitest';

// Mock prisma
vi.mock('../../../src/lib/db', () => ({
  prisma: {
    environment: {
      findMany: vi.fn(),
      findUnique: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      updateMany: vi.fn(),
      delete: vi.fn(),
      count: vi.fn(),
    },
    apiKey: {
      createMany: vi.fn(),
      findMany: vi.fn(async () => []),
    },
    $transaction: vi.fn(),
  },
}));

// Mock environment key provisioning (spec 049)
vi.mock('../../../src/lib/environment-keys', () => ({
  provisionEnvironment: vi.fn(async () => {}),
  revokeEnvironmentKey: vi.fn(async () => {}),
}));

// Mock api-key functions
vi.mock('../../../src/lib/api-key', () => ({
  generateApiKey: vi.fn((type) => `cms_${type.toLowerCase()}_test123`),
  hashApiKey: vi.fn((key) => `hash_${key}`),
  getKeyPrefix: vi.fn((key) => key.substring(0, 12)),
}));

import { prisma } from '../../../src/lib/db';
import { provisionEnvironment, revokeEnvironmentKey } from '../../../src/lib/environment-keys';
import {
  listEnvironments,
  getEnvironmentById,
  createEnvironment,
  updateEnvironment,
  deleteEnvironment,
  setDefaultEnvironment,
} from '../../../src/lib/environment';

describe('Environment Service', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('listEnvironments', () => {
    it('returns all environments for a tenant', async () => {
      const mockEnvironments = [
        {
          id: 'env-1',
          name: 'Development',
          slug: 'development',
          type: 'DEVELOPMENT',
          _count: { apiKeys: 2 },
        },
        {
          id: 'env-2',
          name: 'Production',
          slug: 'production',
          type: 'PRODUCTION',
          _count: { apiKeys: 2 },
        },
      ];

      vi.mocked(prisma.environment.findMany).mockResolvedValue(
        mockEnvironments as never
      );

      const result = await listEnvironments('tenant-1');

      expect(result).toEqual(mockEnvironments);
      expect(prisma.environment.findMany).toHaveBeenCalledWith({
        where: { tenantId: 'tenant-1' },
        include: {
          _count: {
            select: {
              apiKeys: true,
            },
          },
        },
        orderBy: { createdAt: 'asc' },
      });
    });
  });

  describe('getEnvironmentById', () => {
    it('returns environment with tenant and API keys', async () => {
      const mockEnvironment = {
        id: 'env-1',
        name: 'Development',
        slug: 'development',
        tenant: { id: 'tenant-1', name: 'Acme', slug: 'acme' },
        apiKeys: [
          { id: 'key-1', name: 'Read Key', keyPrefix: 'cms_read_', type: 'READ' },
        ],
      };

      vi.mocked(prisma.environment.findUnique).mockResolvedValue(
        mockEnvironment as never
      );

      const result = await getEnvironmentById('env-1');

      expect(result).toEqual(mockEnvironment);
    });

    it('returns null for non-existent environment', async () => {
      vi.mocked(prisma.environment.findUnique).mockResolvedValue(null);

      const result = await getEnvironmentById('non-existent');

      expect(result).toBeNull();
    });
  });

  describe('createEnvironment', () => {
    it('creates environment and provisions it with default API keys', async () => {
      vi.mocked(prisma.environment.findUnique).mockResolvedValue(null);
      vi.mocked(prisma.environment.create).mockResolvedValue({
        id: 'env-1',
        name: 'QA',
        slug: 'qa',
        type: 'STAGING',
        color: '#f59e0b',
      } as never);
      vi.mocked(prisma.apiKey.createMany).mockResolvedValue({ count: 2 });

      const result = await createEnvironment('tenant-1', {
        name: 'QA',
        slug: 'qa',
        type: 'STAGING',
      });

      expect(result.name).toBe('QA');
      expect(prisma.environment.create).toHaveBeenCalled();
      expect(provisionEnvironment).toHaveBeenCalledWith('env-1');
    });

    it('creates environment without API keys when requested', async () => {
      vi.mocked(prisma.environment.findUnique).mockResolvedValue(null);
      vi.mocked(prisma.environment.create).mockResolvedValue({
        id: 'env-1',
        name: 'Test',
        slug: 'test',
        type: 'DEVELOPMENT',
      } as never);

      await createEnvironment('tenant-1', {
        name: 'Test',
        slug: 'test',
        type: 'DEVELOPMENT',
        createDefaultKeys: false,
      });

      expect(provisionEnvironment).not.toHaveBeenCalled();
    });

    it('throws if slug already exists', async () => {
      vi.mocked(prisma.environment.findUnique).mockResolvedValue({
        id: 'existing',
      } as never);

      await expect(
        createEnvironment('tenant-1', {
          name: 'Test',
          slug: 'existing-slug',
          type: 'DEVELOPMENT',
        })
      ).rejects.toThrow('An environment with this slug already exists');
    });
  });

  describe('updateEnvironment', () => {
    it('updates environment name and type', async () => {
      vi.mocked(prisma.environment.update).mockResolvedValue({
        id: 'env-1',
        name: 'Updated Name',
        type: 'PRODUCTION',
      } as never);

      const result = await updateEnvironment('env-1', {
        name: 'Updated Name',
        type: 'PRODUCTION',
      });

      expect(result.name).toBe('Updated Name');
      expect(prisma.environment.update).toHaveBeenCalledWith({
        where: { id: 'env-1' },
        data: {
          name: 'Updated Name',
          type: 'PRODUCTION',
        },
      });
    });

    it('only updates provided fields', async () => {
      vi.mocked(prisma.environment.update).mockResolvedValue({
        id: 'env-1',
        name: 'New Name',
      } as never);

      await updateEnvironment('env-1', { name: 'New Name' });

      expect(prisma.environment.update).toHaveBeenCalledWith({
        where: { id: 'env-1' },
        data: { name: 'New Name' },
      });
    });
  });

  describe('deleteEnvironment', () => {
    it('deletes a non-default environment', async () => {
      vi.mocked(prisma.environment.findUnique).mockResolvedValue({
        id: 'env-1',
        tenantId: 'tenant-1',
        isDefault: false,
      } as never);
      vi.mocked(prisma.environment.count).mockResolvedValue(3);
      vi.mocked(prisma.environment.delete).mockResolvedValue({} as never);

      vi.mocked(prisma.apiKey.findMany).mockResolvedValue([
        { environmentId: 'env-1', keyHash: 'h1' },
        { environmentId: 'env-1', keyHash: 'h2' },
      ] as never);

      await deleteEnvironment('tenant-1', 'env-1');

      // Its keys stop working in the CMS API
      expect(revokeEnvironmentKey).toHaveBeenCalledWith({ environmentId: 'env-1', keyHash: 'h1' });
      expect(revokeEnvironmentKey).toHaveBeenCalledWith({ environmentId: 'env-1', keyHash: 'h2' });
      expect(prisma.environment.delete).toHaveBeenCalledWith({
        where: { id: 'env-1' },
      });
    });

    it('throws if environment not found', async () => {
      vi.mocked(prisma.environment.findUnique).mockResolvedValue(null);

      await expect(deleteEnvironment('tenant-1', 'env-1')).rejects.toThrow(
        'Environment not found'
      );
    });

    it('throws if environment belongs to different tenant', async () => {
      vi.mocked(prisma.environment.findUnique).mockResolvedValue({
        id: 'env-1',
        tenantId: 'other-tenant',
        isDefault: false,
      } as never);

      await expect(deleteEnvironment('tenant-1', 'env-1')).rejects.toThrow(
        'Environment not found'
      );
    });

    it('throws if trying to delete default environment', async () => {
      vi.mocked(prisma.environment.findUnique).mockResolvedValue({
        id: 'env-1',
        tenantId: 'tenant-1',
        isDefault: true,
      } as never);

      await expect(deleteEnvironment('tenant-1', 'env-1')).rejects.toThrow(
        'Cannot delete the default environment'
      );
    });

    it('throws if trying to delete the only environment', async () => {
      vi.mocked(prisma.environment.findUnique).mockResolvedValue({
        id: 'env-1',
        tenantId: 'tenant-1',
        isDefault: false,
      } as never);
      vi.mocked(prisma.environment.count).mockResolvedValue(1);

      await expect(deleteEnvironment('tenant-1', 'env-1')).rejects.toThrow(
        'Cannot delete the only environment'
      );
    });
  });

  describe('setDefaultEnvironment', () => {
    it('sets environment as default', async () => {
      vi.mocked(prisma.environment.findUnique)
        .mockResolvedValueOnce({
          id: 'env-2',
          tenantId: 'tenant-1',
        } as never)
        .mockResolvedValueOnce({
          id: 'env-2',
          tenantId: 'tenant-1',
          isDefault: true,
        } as never);
      vi.mocked(prisma.$transaction).mockResolvedValue([{}, {}]);

      const result = await setDefaultEnvironment('tenant-1', 'env-2');

      expect(prisma.$transaction).toHaveBeenCalled();
      expect(result?.isDefault).toBe(true);
    });

    it('throws if environment not found', async () => {
      vi.mocked(prisma.environment.findUnique).mockResolvedValue(null);

      await expect(
        setDefaultEnvironment('tenant-1', 'non-existent')
      ).rejects.toThrow('Environment not found');
    });

    it('throws if environment belongs to different tenant', async () => {
      vi.mocked(prisma.environment.findUnique).mockResolvedValue({
        id: 'env-1',
        tenantId: 'other-tenant',
      } as never);

      await expect(setDefaultEnvironment('tenant-1', 'env-1')).rejects.toThrow(
        'Environment not found'
      );
    });
  });
});
