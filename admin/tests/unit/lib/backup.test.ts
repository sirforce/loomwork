import { describe, it, expect, vi, beforeEach } from 'vitest';

// Mock prisma
vi.mock('../../../src/lib/db', () => ({
  prisma: {
    tenant: {
      findUnique: vi.fn(),
      findMany: vi.fn(),
    },
    environment: {
      findUnique: vi.fn(),
      findFirst: vi.fn(),
      findMany: vi.fn(),
    },
    tenantMember: {
      findMany: vi.fn(),
    },
    apiKey: {
      findMany: vi.fn(),
    },
    user: {
      findUnique: vi.fn(),
      findMany: vi.fn(),
    },
    backup: {
      create: vi.fn(),
      findUnique: vi.fn(),
      findMany: vi.fn(),
      delete: vi.fn(),
    },
    auditLog: {
      findMany: vi.fn(),
    },
  },
}));

import { prisma } from '../../../src/lib/db';
import {
  createBackupManifest,
  validateBackup,
  calculateChecksum,
  formatBackupFilename,
  parseBackupManifest,
  isVersionCompatible,
  type BackupManifest,
} from '../../../src/lib/backup';

describe('Backup Service', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('createBackupManifest', () => {
    it('creates a valid environment-level manifest', () => {
      const manifest = createBackupManifest({
        level: 'ENVIRONMENT',
        tenantId: 'tenant-1',
        tenantSlug: 'acme',
        environmentId: 'env-1',
        environmentSlug: 'production',
        createdBy: { id: 'user-1', email: 'user@test.com', type: 'user' },
        counts: {
          pages: 10,
          posts: 20,
          collectionItems: 5,
          media: 50,
        },
        options: {
          includeMedia: false,
          includeAuditLogs: false,
          mediaStorageType: 'urls-only',
        },
      });

      expect(manifest.id).toBeDefined();
      expect(manifest.version).toBeDefined();
      expect(manifest.format).toBe('1.0');
      expect(manifest.level).toBe('ENVIRONMENT');
      expect(manifest.tenantId).toBe('tenant-1');
      expect(manifest.environmentId).toBe('env-1');
      expect(manifest.counts.pages).toBe(10);
      expect(manifest.createdAt).toBeDefined();
    });

    it('creates a valid tenant-level manifest', () => {
      const manifest = createBackupManifest({
        level: 'TENANT',
        tenantId: 'tenant-1',
        tenantSlug: 'acme',
        createdBy: { id: 'user-1', email: 'user@test.com', type: 'user' },
        counts: {
          pages: 30,
          posts: 60,
          collectionItems: 15,
          media: 150,
          users: 5,
        },
        options: {
          includeMedia: true,
          includeAuditLogs: true,
          mediaStorageType: 'inline',
        },
      });

      expect(manifest.level).toBe('TENANT');
      expect(manifest.counts.users).toBe(5);
      expect(manifest.options.includeMedia).toBe(true);
    });

    it('creates a valid platform-level manifest', () => {
      const manifest = createBackupManifest({
        level: 'PLATFORM',
        createdBy: { id: 'admin-1', email: 'admin@test.com', type: 'user' },
        counts: {
          pages: 100,
          posts: 200,
          collectionItems: 50,
          media: 500,
          users: 20,
          tenants: 5,
        },
        options: {
          includeMedia: false,
          includeAuditLogs: false,
          mediaStorageType: 'urls-only',
        },
      });

      expect(manifest.level).toBe('PLATFORM');
      expect(manifest.counts.tenants).toBe(5);
      expect(manifest.tenantId).toBeUndefined();
    });
  });

  describe('calculateChecksum', () => {
    it('calculates SHA-256 checksum for string data', () => {
      const data = 'Hello, World!';
      const checksum = calculateChecksum(data);

      expect(checksum).toHaveLength(64); // SHA-256 hex string
      expect(checksum).toMatch(/^[a-f0-9]+$/);
    });

    it('returns consistent checksum for same data', () => {
      const data = JSON.stringify({ pages: [], posts: [] });
      const checksum1 = calculateChecksum(data);
      const checksum2 = calculateChecksum(data);

      expect(checksum1).toBe(checksum2);
    });

    it('returns different checksum for different data', () => {
      const checksum1 = calculateChecksum('data1');
      const checksum2 = calculateChecksum('data2');

      expect(checksum1).not.toBe(checksum2);
    });

    it('handles buffer input', () => {
      const buffer = Buffer.from('Hello, World!');
      const checksum = calculateChecksum(buffer);

      expect(checksum).toHaveLength(64);
    });
  });

  describe('formatBackupFilename', () => {
    it('formats environment backup filename', () => {
      const filename = formatBackupFilename('ENVIRONMENT', 'production');
      expect(filename).toMatch(/^backup-env-production-\d+\.cms\.zip$/);
    });

    it('formats tenant backup filename', () => {
      const filename = formatBackupFilename('TENANT', 'acme');
      expect(filename).toMatch(/^backup-tenant-acme-\d+\.cms\.zip$/);
    });

    it('formats platform backup filename', () => {
      const filename = formatBackupFilename('PLATFORM');
      expect(filename).toMatch(/^backup-platform-\d+\.cms\.zip$/);
    });
  });

  describe('parseBackupManifest', () => {
    it('parses valid manifest JSON', () => {
      const manifest: BackupManifest = {
        id: 'backup-1',
        version: '1.0.0',
        format: '1.0',
        level: 'ENVIRONMENT',
        tenantId: 'tenant-1',
        tenantSlug: 'acme',
        environmentId: 'env-1',
        environmentSlug: 'production',
        createdAt: new Date().toISOString(),
        createdBy: { id: 'user-1', email: 'user@test.com', type: 'user' },
        counts: { pages: 10, posts: 20, collectionItems: 5, media: 50 },
        checksums: { manifest: 'abc', content: 'def', total: 'ghi' },
        options: {
          includeMedia: false,
          includeAuditLogs: false,
          mediaStorageType: 'urls-only',
        },
      };

      const json = JSON.stringify(manifest);
      const parsed = parseBackupManifest(json);

      expect(parsed).toBeDefined();
      expect(parsed?.id).toBe('backup-1');
      expect(parsed?.level).toBe('ENVIRONMENT');
    });

    it('returns null for invalid JSON', () => {
      const parsed = parseBackupManifest('invalid json');
      expect(parsed).toBeNull();
    });

    it('returns null for missing required fields', () => {
      const parsed = parseBackupManifest(JSON.stringify({ id: 'backup-1' }));
      expect(parsed).toBeNull();
    });
  });

  describe('isVersionCompatible', () => {
    it('returns true for same version', () => {
      expect(isVersionCompatible('1.0.0', '1.0.0')).toBe(true);
    });

    it('returns true for older backup version with same major', () => {
      expect(isVersionCompatible('1.0.0', '1.2.0')).toBe(true);
      expect(isVersionCompatible('1.1.0', '1.2.0')).toBe(true);
    });

    it('returns false for newer backup version', () => {
      expect(isVersionCompatible('2.0.0', '1.0.0')).toBe(false);
      expect(isVersionCompatible('1.5.0', '1.0.0')).toBe(false);
    });

    it('returns false for different major version', () => {
      expect(isVersionCompatible('2.0.0', '1.5.0')).toBe(false);
      expect(isVersionCompatible('0.9.0', '1.0.0')).toBe(false);
    });
  });

  describe('validateBackup', () => {
    const validManifest: BackupManifest = {
      id: 'backup-1',
      version: '1.0.0',
      format: '1.0',
      level: 'ENVIRONMENT',
      tenantId: 'tenant-1',
      tenantSlug: 'acme',
      environmentId: 'env-1',
      environmentSlug: 'production',
      createdAt: new Date().toISOString(),
      createdBy: { id: 'user-1', email: 'user@test.com', type: 'user' },
      counts: { pages: 10, posts: 20, collectionItems: 5, media: 50 },
      checksums: { manifest: 'abc', content: 'def', total: 'test-checksum' },
      options: {
        includeMedia: false,
        includeAuditLogs: false,
        mediaStorageType: 'urls-only',
      },
    };

    it('validates a valid backup manifest', () => {
      const result = validateBackup(validManifest, 'test-checksum', '1.0.0');

      expect(result.valid).toBe(true);
      expect(result.errors).toHaveLength(0);
      expect(result.checksumValid).toBe(true);
      expect(result.versionCompatible).toBe(true);
    });

    it('reports checksum mismatch', () => {
      const result = validateBackup(validManifest, 'wrong-checksum', '1.0.0');

      expect(result.valid).toBe(false);
      expect(result.checksumValid).toBe(false);
      expect(result.errors.some(e => e.includes('Checksum'))).toBe(true);
    });

    it('reports version incompatibility as warning', () => {
      const olderManifest = { ...validManifest, version: '0.9.0' };
      const result = validateBackup(olderManifest, 'test-checksum', '1.0.0');

      expect(result.valid).toBe(true); // Warnings don't make it invalid
      expect(result.versionCompatible).toBe(false);
      expect(result.warnings.some(w => w.includes('older version'))).toBe(true);
    });

    it('reports newer version as error', () => {
      const newerManifest = { ...validManifest, version: '2.0.0' };
      const result = validateBackup(newerManifest, 'test-checksum', '1.0.0');

      expect(result.valid).toBe(false);
      expect(result.versionCompatible).toBe(false);
      expect(result.errors.some(e => e.includes('newer version'))).toBe(true);
    });

    it('reports missing required fields', () => {
      const invalidManifest = { ...validManifest, id: undefined } as unknown as BackupManifest;
      const result = validateBackup(invalidManifest, 'test-checksum', '1.0.0');

      expect(result.valid).toBe(false);
      expect(result.errors.some(e => e.includes('missing required'))).toBe(true);
    });
  });
});

describe('Backup Content Export', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('exportTenantMembers', () => {
    it('excludes sensitive data from export', async () => {
      // This test ensures we don't export password hashes, tokens, etc.
      const mockMembers = [
        {
          id: 'member-1',
          userId: 'user-1',
          tenantId: 'tenant-1',
          role: 'ADMIN',
          createdAt: new Date(),
          updatedAt: new Date(),
          user: {
            id: 'user-1',
            email: 'user@test.com',
            name: 'Test User',
            image: null,
            passwordHash: 'secret-hash', // Should not be exported
          },
        },
      ];

      vi.mocked(prisma.tenantMember.findMany).mockResolvedValue(mockMembers as never);

      // Import and call the actual function
      const { exportTenantMembers } = await import('../../../src/lib/backup');
      const exported = await exportTenantMembers('tenant-1');

      // Verify sensitive data is excluded
      expect(exported[0]).not.toHaveProperty('user.passwordHash');
      expect(exported[0].user.email).toBe('user@test.com');
    });
  });

  describe('exportApiKeyMetadata', () => {
    it('exports only metadata, not actual keys', async () => {
      vi.mocked(prisma.environment.findMany).mockResolvedValue([
        { id: 'env-1' },
      ] as never);

      const mockKeys = [
        {
          id: 'key-1',
          name: 'Production Read',
          type: 'READ',
          keyHash: 'secret-hash', // Should not be exported
          keyPrefix: 'cms_read_abc',
          environmentId: 'env-1',
          createdAt: new Date(),
          expiresAt: null,
        },
      ];

      vi.mocked(prisma.apiKey.findMany).mockResolvedValue(mockKeys as never);

      const { exportApiKeyMetadata } = await import('../../../src/lib/backup');
      const exported = await exportApiKeyMetadata('tenant-1');

      expect(exported[0]).not.toHaveProperty('keyHash');
      expect(exported[0].keyPrefix).toBe('cms_read_abc');
    });
  });
});

describe('Restore Validation', () => {
  describe('level matching', () => {
    it('validates environment backup can only restore to environment', async () => {
      const { validateRestoreTarget } = await import('../../../src/lib/backup');

      expect(validateRestoreTarget('ENVIRONMENT', 'ENVIRONMENT')).toBe(true);
      expect(validateRestoreTarget('ENVIRONMENT', 'TENANT')).toBe(false);
      expect(validateRestoreTarget('ENVIRONMENT', 'PLATFORM')).toBe(false);
    });

    it('validates tenant backup can only restore to tenant', async () => {
      const { validateRestoreTarget } = await import('../../../src/lib/backup');

      expect(validateRestoreTarget('TENANT', 'TENANT')).toBe(true);
      expect(validateRestoreTarget('TENANT', 'ENVIRONMENT')).toBe(false);
    });

    it('validates platform backup can restore to platform or selectively', async () => {
      const { validateRestoreTarget } = await import('../../../src/lib/backup');

      expect(validateRestoreTarget('PLATFORM', 'PLATFORM')).toBe(true);
      expect(validateRestoreTarget('PLATFORM', 'SELECTIVE')).toBe(true);
    });
  });
});
