import { describe, it, expect, vi, beforeEach } from 'vitest';

// Mock prisma
vi.mock('../../../src/lib/environment-keys', () => ({
  provisionEnvironment: vi.fn(async () => {}),
}));

vi.mock('../../../src/lib/db', () => ({
  prisma: {
    tenant: {
      create: vi.fn(),
      findUnique: vi.fn(),
      findFirst: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
    },
    environment: {
      findFirst: vi.fn(),
    },
    session: {
      update: vi.fn(),
      findUnique: vi.fn(),
    },
  },
}));

import { prisma } from '../../../src/lib/db';
import {
  createTenant,
  getTenantById,
  getTenantBySlug,
  getDefaultEnvironment,
} from '../../../src/lib/tenant';

describe('Tenant Utilities', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('createTenant', () => {
    it('creates a tenant with default environments', async () => {
      const mockTenant = {
        id: 'tenant-1',
        name: 'Acme Corp',
        slug: 'acme-corp',
        description: null,
        logo: null,
        environments: [
          { id: 'env-1', name: 'Development', slug: 'development', type: 'DEVELOPMENT', color: '#22c55e', isDefault: true },
          { id: 'env-2', name: 'Staging', slug: 'staging', type: 'STAGING', color: '#f59e0b', isDefault: false },
          { id: 'env-3', name: 'Production', slug: 'production', type: 'PRODUCTION', color: '#ef4444', isDefault: false },
        ],
      };

      vi.mocked(prisma.tenant.create).mockResolvedValue(mockTenant as never);

      const result = await createTenant('Acme Corp', 'acme-corp', 'user-1');

      // Each new environment gets its own CMS API organization and keys
      const { provisionEnvironment } = await import('../../../src/lib/environment-keys');
      for (const env of mockTenant.environments) {
        expect(provisionEnvironment).toHaveBeenCalledWith(env.id);
      }

      expect(prisma.tenant.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            name: 'Acme Corp',
            slug: 'acme-corp',
            environments: expect.objectContaining({
              create: expect.arrayContaining([
                expect.objectContaining({ name: 'Development', type: 'DEVELOPMENT', isDefault: true }),
                expect.objectContaining({ name: 'Staging', type: 'STAGING' }),
                expect.objectContaining({ name: 'Production', type: 'PRODUCTION' }),
              ]),
            }),
            members: expect.objectContaining({
              create: expect.objectContaining({
                userId: 'user-1',
                role: 'OWNER',
              }),
            }),
          }),
        })
      );

      expect(result.environments).toHaveLength(3);
      expect(result.environments.find((e: { isDefault: boolean }) => e.isDefault)?.name).toBe('Development');
    });
  });

  describe('getTenantById', () => {
    it('returns tenant with environments', async () => {
      const mockTenant = {
        id: 'tenant-1',
        name: 'Acme Corp',
        slug: 'acme-corp',
        description: null,
        logo: null,
        environments: [{ id: 'env-1', name: 'Development' }],
      };

      vi.mocked(prisma.tenant.findUnique).mockResolvedValue(mockTenant as never);

      const result = await getTenantById('tenant-1');

      expect(prisma.tenant.findUnique).toHaveBeenCalledWith({
        where: { id: 'tenant-1' },
        include: {
          environments: {
            orderBy: { type: 'asc' },
          },
        },
      });
      expect(result).toEqual(mockTenant);
    });

    it('returns null when tenant not found', async () => {
      vi.mocked(prisma.tenant.findUnique).mockResolvedValue(null);

      const result = await getTenantById('nonexistent');

      expect(result).toBeNull();
    });
  });

  describe('getTenantBySlug', () => {
    it('returns tenant by slug', async () => {
      const mockTenant = {
        id: 'tenant-1',
        name: 'Acme Corp',
        slug: 'acme-corp',
        environments: [],
      };

      vi.mocked(prisma.tenant.findUnique).mockResolvedValue(mockTenant as never);

      const result = await getTenantBySlug('acme-corp');

      expect(prisma.tenant.findUnique).toHaveBeenCalledWith({
        where: { slug: 'acme-corp' },
        include: expect.any(Object),
      });
      expect(result?.slug).toBe('acme-corp');
    });
  });

  describe('getDefaultEnvironment', () => {
    it('returns the default environment for a tenant', async () => {
      const mockEnv = {
        id: 'env-1',
        name: 'Development',
        isDefault: true,
      };

      vi.mocked(prisma.environment.findFirst).mockResolvedValue(mockEnv as never);

      const result = await getDefaultEnvironment('tenant-1');

      expect(prisma.environment.findFirst).toHaveBeenCalledWith({
        where: {
          tenantId: 'tenant-1',
          isDefault: true,
        },
      });
      expect(result?.isDefault).toBe(true);
    });

    it('returns null when no default environment', async () => {
      vi.mocked(prisma.environment.findFirst).mockResolvedValue(null);

      const result = await getDefaultEnvironment('tenant-1');

      expect(result).toBeNull();
    });
  });
});
