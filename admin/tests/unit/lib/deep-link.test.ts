import { describe, it, expect, vi, beforeEach } from 'vitest';

// Mock prisma
vi.mock('../../../src/lib/db', () => ({
  prisma: {
    tenant: {
      findUnique: vi.fn(),
    },
    environment: {
      findFirst: vi.fn(),
    },
    tenantMember: {
      findFirst: vi.fn(),
    },
    environmentAccess: {
      findFirst: vi.fn(),
    },
    session: {
      update: vi.fn(),
    },
    shortLink: {
      create: vi.fn(),
      findUnique: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
      findMany: vi.fn(),
      deleteMany: vi.fn(),
    },
  },
}));

import { prisma } from '../../../src/lib/db';
import {
  resolveDeepLink,
  updateSessionContext,
  canEdit,
  canAdmin,
  buildContentUrl,
  buildSettingsUrl,
} from '../../../src/lib/deep-link';
import {
  createShortLink,
  resolveShortLink,
  getShortLink,
} from '../../../src/lib/short-links';

describe('Deep Link Resolution', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('resolveDeepLink', () => {
    it('returns error when tenant not found', async () => {
      vi.mocked(prisma.tenant.findUnique).mockResolvedValue(null);

      const result = await resolveDeepLink('unknown-tenant', 'dev', 'user-1', false);

      expect(result.success).toBe(false);
      if (!result.success) {
        expect(result.error.type).toBe('TENANT_NOT_FOUND');
      }
    });

    it('returns error when environment not found', async () => {
      vi.mocked(prisma.tenant.findUnique).mockResolvedValue({
        id: 'tenant-1',
        name: 'Test Tenant',
        slug: 'test-tenant',
      } as never);
      vi.mocked(prisma.environment.findFirst).mockResolvedValue(null);

      const result = await resolveDeepLink('test-tenant', 'unknown-env', 'user-1', false);

      expect(result.success).toBe(false);
      if (!result.success) {
        expect(result.error.type).toBe('ENVIRONMENT_NOT_FOUND');
      }
    });

    it('returns error when user has no access', async () => {
      vi.mocked(prisma.tenant.findUnique).mockResolvedValue({
        id: 'tenant-1',
        name: 'Test Tenant',
        slug: 'test-tenant',
      } as never);
      vi.mocked(prisma.environment.findFirst).mockResolvedValue({
        id: 'env-1',
        name: 'Development',
        slug: 'development',
        type: 'DEVELOPMENT',
      } as never);
      vi.mocked(prisma.tenantMember.findFirst).mockResolvedValue(null);

      const result = await resolveDeepLink('test-tenant', 'development', 'user-1', false);

      expect(result.success).toBe(false);
      if (!result.success) {
        expect(result.error.type).toBe('ACCESS_DENIED');
      }
    });

    it('returns context when user has membership', async () => {
      vi.mocked(prisma.tenant.findUnique).mockResolvedValue({
        id: 'tenant-1',
        name: 'Test Tenant',
        slug: 'test-tenant',
      } as never);
      vi.mocked(prisma.environment.findFirst).mockResolvedValue({
        id: 'env-1',
        name: 'Development',
        slug: 'development',
        type: 'DEVELOPMENT',
      } as never);
      vi.mocked(prisma.tenantMember.findFirst).mockResolvedValue({
        role: 'EDITOR',
      } as never);
      vi.mocked(prisma.environmentAccess.findFirst).mockResolvedValue(null);

      const result = await resolveDeepLink('test-tenant', 'development', 'user-1', false);

      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.context.tenant.slug).toBe('test-tenant');
        expect(result.context.environment.slug).toBe('development');
        expect(result.context.effectiveRole).toBe('EDITOR');
      }
    });

    it('grants OWNER access to super admins', async () => {
      vi.mocked(prisma.tenant.findUnique).mockResolvedValue({
        id: 'tenant-1',
        name: 'Test Tenant',
        slug: 'test-tenant',
      } as never);
      vi.mocked(prisma.environment.findFirst).mockResolvedValue({
        id: 'env-1',
        name: 'Development',
        slug: 'development',
        type: 'DEVELOPMENT',
      } as never);
      vi.mocked(prisma.tenantMember.findFirst).mockResolvedValue(null);

      const result = await resolveDeepLink('test-tenant', 'development', 'admin-1', true);

      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.context.effectiveRole).toBe('OWNER');
      }
    });

    it('uses environment-specific role override', async () => {
      vi.mocked(prisma.tenant.findUnique).mockResolvedValue({
        id: 'tenant-1',
        name: 'Test Tenant',
        slug: 'test-tenant',
      } as never);
      vi.mocked(prisma.environment.findFirst).mockResolvedValue({
        id: 'env-1',
        name: 'Production',
        slug: 'production',
        type: 'PRODUCTION',
      } as never);
      vi.mocked(prisma.tenantMember.findFirst).mockResolvedValue({
        role: 'EDITOR',
      } as never);
      vi.mocked(prisma.environmentAccess.findFirst).mockResolvedValue({
        role: 'VIEWER',
      } as never);

      const result = await resolveDeepLink('test-tenant', 'production', 'user-1', false);

      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.context.effectiveRole).toBe('VIEWER');
      }
    });
  });

  describe('updateSessionContext', () => {
    it('updates session with tenant and environment', async () => {
      vi.mocked(prisma.session.update).mockResolvedValue({} as never);

      await updateSessionContext('session-1', 'tenant-1', 'env-1');

      expect(prisma.session.update).toHaveBeenCalledWith({
        where: { id: 'session-1' },
        data: {
          activeTenantId: 'tenant-1',
          activeEnvironmentId: 'env-1',
        },
      });
    });
  });
});

describe('Permission Helpers', () => {
  describe('canEdit', () => {
    it('returns true for OWNER', () => {
      expect(canEdit('OWNER')).toBe(true);
    });

    it('returns true for ADMIN', () => {
      expect(canEdit('ADMIN')).toBe(true);
    });

    it('returns true for EDITOR', () => {
      expect(canEdit('EDITOR')).toBe(true);
    });

    it('returns false for VIEWER', () => {
      expect(canEdit('VIEWER')).toBe(false);
    });

    it('returns false for null', () => {
      expect(canEdit(null)).toBe(false);
    });
  });

  describe('canAdmin', () => {
    it('returns true for OWNER', () => {
      expect(canAdmin('OWNER')).toBe(true);
    });

    it('returns true for ADMIN', () => {
      expect(canAdmin('ADMIN')).toBe(true);
    });

    it('returns false for EDITOR', () => {
      expect(canAdmin('EDITOR')).toBe(false);
    });

    it('returns false for VIEWER', () => {
      expect(canAdmin('VIEWER')).toBe(false);
    });

    it('returns false for null', () => {
      expect(canAdmin(null)).toBe(false);
    });
  });
});

describe('URL Builders', () => {
  describe('buildContentUrl', () => {
    it('builds pages URL', () => {
      const url = buildContentUrl('acme', 'dev', 'pages');
      expect(url).toBe('/t/acme/e/dev/content/pages');
    });

    it('builds page with type and slug', () => {
      const url = buildContentUrl('acme', 'dev', 'pages', 'landing-pages', 'homepage');
      expect(url).toBe('/t/acme/e/dev/content/pages/landing-pages/homepage');
    });

    it('builds posts URL', () => {
      const url = buildContentUrl('acme', 'prod', 'posts', 'my-post');
      expect(url).toBe('/t/acme/e/prod/content/posts/my-post');
    });

    it('builds collections URL', () => {
      const url = buildContentUrl('acme', 'staging', 'collections', 'team-members', '123');
      expect(url).toBe('/t/acme/e/staging/content/collections/team-members/123');
    });
  });

  describe('buildSettingsUrl', () => {
    it('builds base settings URL', () => {
      const url = buildSettingsUrl('acme', 'dev');
      expect(url).toBe('/t/acme/e/dev/settings');
    });

    it('builds specific settings page URL', () => {
      const url = buildSettingsUrl('acme', 'dev', 'team');
      expect(url).toBe('/t/acme/e/dev/settings/team');
    });
  });
});

describe('Short Link Service', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('createShortLink', () => {
    it('creates a short link', async () => {
      vi.mocked(prisma.shortLink.create).mockResolvedValue({
        id: 'link-1',
        code: 'abc12345',
        targetUrl: '/t/acme/e/dev/content/pages',
        createdById: 'user-1',
        usageCount: 0,
        lastUsedAt: null,
        expiresAt: null,
        createdAt: new Date(),
      });

      const result = await createShortLink('/t/acme/e/dev/content/pages', 'user-1');

      expect(result.code).toBe('abc12345');
      expect(result.targetUrl).toBe('/t/acme/e/dev/content/pages');
      expect(prisma.shortLink.create).toHaveBeenCalled();
    });

    it('creates a short link with expiration', async () => {
      vi.mocked(prisma.shortLink.create).mockResolvedValue({
        id: 'link-1',
        code: 'abc12345',
        targetUrl: '/t/acme/e/dev/content/pages',
        createdById: 'user-1',
        usageCount: 0,
        lastUsedAt: null,
        expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
        createdAt: new Date(),
      });

      const result = await createShortLink('/t/acme/e/dev/content/pages', 'user-1', 7);

      expect(result.expiresAt).not.toBeNull();
    });
  });

  describe('resolveShortLink', () => {
    it('returns target URL for valid code', async () => {
      vi.mocked(prisma.shortLink.findUnique).mockResolvedValue({
        id: 'link-1',
        code: 'abc12345',
        targetUrl: '/t/acme/e/dev/content/pages',
        usageCount: 0,
        lastUsedAt: null,
        expiresAt: null,
        createdAt: new Date(),
      } as never);
      vi.mocked(prisma.shortLink.update).mockResolvedValue({} as never);

      const result = await resolveShortLink('abc12345');

      expect(result).toBe('/t/acme/e/dev/content/pages');
    });

    it('returns null for non-existent code', async () => {
      vi.mocked(prisma.shortLink.findUnique).mockResolvedValue(null);

      const result = await resolveShortLink('nonexistent');

      expect(result).toBeNull();
    });

    it('returns null for expired link', async () => {
      vi.mocked(prisma.shortLink.findUnique).mockResolvedValue({
        id: 'link-1',
        code: 'abc12345',
        targetUrl: '/t/acme/e/dev/content/pages',
        usageCount: 0,
        lastUsedAt: null,
        expiresAt: new Date(Date.now() - 1000), // Expired
        createdAt: new Date(),
      } as never);

      const result = await resolveShortLink('abc12345');

      expect(result).toBeNull();
    });
  });

  describe('getShortLink', () => {
    it('returns short link by code', async () => {
      const mockLink = {
        id: 'link-1',
        code: 'abc12345',
        targetUrl: '/t/acme/e/dev/content/pages',
        usageCount: 5,
        lastUsedAt: new Date(),
        expiresAt: null,
        createdAt: new Date(),
      };
      vi.mocked(prisma.shortLink.findUnique).mockResolvedValue(mockLink as never);

      const result = await getShortLink('abc12345');

      expect(result).toEqual(mockLink);
    });

    it('returns null for non-existent code', async () => {
      vi.mocked(prisma.shortLink.findUnique).mockResolvedValue(null);

      const result = await getShortLink('nonexistent');

      expect(result).toBeNull();
    });
  });
});
