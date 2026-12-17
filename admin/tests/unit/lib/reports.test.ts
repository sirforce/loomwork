import { describe, it, expect, vi, beforeEach } from 'vitest';

// Mock prisma
vi.mock('../../../src/lib/db', () => ({
  prisma: {
    tenant: {
      count: vi.fn(),
      findMany: vi.fn(),
    },
    environment: {
      count: vi.fn(),
      groupBy: vi.fn(),
    },
    user: {
      count: vi.fn(),
    },
    session: {
      count: vi.fn(),
    },
    tenantMember: {
      count: vi.fn(),
    },
    auditLog: {
      count: vi.fn(),
      groupBy: vi.fn(),
    },
  },
}));

import { prisma } from '../../../src/lib/db';
import {
  getPlatformStats,
  getTenantReport,
  getActivityReport,
  formatNumber,
  exportToCSV,
  exportToJSON,
} from '../../../src/lib/reports';

describe('Reports Service', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('getPlatformStats', () => {
    it('returns platform overview statistics', async () => {
      // Mock all the counts
      vi.mocked(prisma.tenant.count)
        .mockResolvedValueOnce(12) // total tenants
        .mockResolvedValueOnce(2)  // new this month
        .mockResolvedValueOnce(10); // active tenants

      vi.mocked(prisma.environment.groupBy).mockResolvedValue([
        { type: 'DEVELOPMENT', _count: { _all: 12 } },
        { type: 'STAGING', _count: { _all: 10 } },
        { type: 'PRODUCTION', _count: { _all: 12 } },
      ] as never);

      vi.mocked(prisma.user.count)
        .mockResolvedValueOnce(148) // total users
        .mockResolvedValueOnce(15)  // new this month
        .mockResolvedValueOnce(5);  // super admins

      vi.mocked(prisma.session.count)
        .mockResolvedValueOnce(42) // active today
        .mockResolvedValueOnce(85); // active this week

      vi.mocked(prisma.auditLog.count)
        .mockResolvedValueOnce(12400) // api calls (estimated)
        .mockResolvedValueOnce(1200)  // content edits
        .mockResolvedValueOnce(234);  // logins

      const result = await getPlatformStats();

      expect(result.tenants.total).toBe(12);
      expect(result.tenants.newThisMonth).toBe(2);
      expect(result.tenants.active).toBe(10);

      expect(result.environments.total).toBe(34);
      expect(result.environments.byType.development).toBe(12);
      expect(result.environments.byType.staging).toBe(10);
      expect(result.environments.byType.production).toBe(12);

      expect(result.users.total).toBe(148);
      expect(result.users.newThisMonth).toBe(15);
      expect(result.users.activeToday).toBe(42);
      expect(result.users.activeThisWeek).toBe(85);
      expect(result.users.superAdmins).toBe(5);
    });

    it('handles empty database', async () => {
      vi.mocked(prisma.tenant.count).mockResolvedValue(0);
      vi.mocked(prisma.environment.groupBy).mockResolvedValue([] as never);
      vi.mocked(prisma.user.count).mockResolvedValue(0);
      vi.mocked(prisma.session.count).mockResolvedValue(0);
      vi.mocked(prisma.auditLog.count).mockResolvedValue(0);

      const result = await getPlatformStats();

      expect(result.tenants.total).toBe(0);
      expect(result.environments.total).toBe(0);
      expect(result.users.total).toBe(0);
    });
  });

  describe('getTenantReport', () => {
    it('returns tenant statistics without environment expansion', async () => {
      vi.mocked(prisma.tenant.findMany).mockResolvedValue([
        {
          id: 'tenant-1',
          name: 'Acme Corp',
          slug: 'acme',
          createdAt: new Date('2024-01-01'),
          _count: { environments: 3, members: 12 },
        },
        {
          id: 'tenant-2',
          name: 'Beta Inc',
          slug: 'beta',
          createdAt: new Date('2024-02-01'),
          _count: { environments: 2, members: 8 },
        },
      ] as never);

      vi.mocked(prisma.tenantMember.count)
        .mockResolvedValueOnce(12) // tenant-1 users
        .mockResolvedValueOnce(8); // tenant-2 users

      vi.mocked(prisma.environment.count)
        .mockResolvedValueOnce(3) // tenant-1 envs
        .mockResolvedValueOnce(2); // tenant-2 envs

      vi.mocked(prisma.auditLog.count)
        .mockResolvedValueOnce(5400) // tenant-1 audit logs
        .mockResolvedValueOnce(3200); // tenant-2 audit logs

      const result = await getTenantReport({ expand: false });

      expect(result.tenants).toHaveLength(2);
      expect(result.tenants[0].name).toBe('Acme Corp');
      expect(result.tenants[0].stats.users).toBe(12);
      expect(result.tenants[0].stats.environments).toBe(3);

      expect(result.totals.tenants).toBe(2);
      expect(result.totals.users).toBe(20);
      expect(result.totals.environments).toBe(5);
    });

    it('includes environment breakdown when expanded', async () => {
      vi.mocked(prisma.tenant.findMany).mockResolvedValue([
        {
          id: 'tenant-1',
          name: 'Acme Corp',
          slug: 'acme',
          createdAt: new Date('2024-01-01'),
          _count: { environments: 3, members: 12 },
          environments: [
            { id: 'env-1', name: 'Development', slug: 'dev', type: 'DEVELOPMENT' },
            { id: 'env-2', name: 'Staging', slug: 'staging', type: 'STAGING' },
            { id: 'env-3', name: 'Production', slug: 'prod', type: 'PRODUCTION' },
          ],
        },
      ] as never);

      vi.mocked(prisma.tenantMember.count).mockResolvedValue(12);
      vi.mocked(prisma.environment.count).mockResolvedValue(3);
      vi.mocked(prisma.auditLog.count).mockResolvedValue(1800);

      const result = await getTenantReport({ expand: true });

      expect(result.tenants[0].environments).toBeDefined();
      expect(result.tenants[0].environments).toHaveLength(3);
      expect(result.tenants[0].environments![0].name).toBe('Development');
      expect(result.tenants[0].environments![0].type).toBe('DEVELOPMENT');
    });

    it('handles period filter', async () => {
      vi.mocked(prisma.tenant.findMany).mockResolvedValue([]);

      await getTenantReport({ expand: false, period: '7d' });

      // Should have been called with date filter
      expect(prisma.tenant.findMany).toHaveBeenCalled();
    });
  });

  describe('getActivityReport', () => {
    it('returns activity statistics grouped by day', async () => {
      const mockAuditData = [
        { _count: { _all: 100 }, timestamp: new Date('2024-01-01') },
        { _count: { _all: 150 }, timestamp: new Date('2024-01-02') },
        { _count: { _all: 120 }, timestamp: new Date('2024-01-03') },
      ];

      vi.mocked(prisma.auditLog.groupBy)
        .mockResolvedValueOnce(mockAuditData as never) // by day
        .mockResolvedValueOnce([] as never) // by tenant
        .mockResolvedValueOnce([] as never); // top actions

      vi.mocked(prisma.auditLog.count)
        .mockResolvedValueOnce(12400) // api calls
        .mockResolvedValueOnce(500)   // content created
        .mockResolvedValueOnce(700)   // content updated
        .mockResolvedValueOnce(50)    // content deleted
        .mockResolvedValueOnce(234)   // logins
        .mockResolvedValueOnce(12);   // failed logins

      vi.mocked(prisma.tenant.findMany).mockResolvedValue([] as never);

      const result = await getActivityReport({ period: '30d', groupBy: 'day' });

      expect(result.totals.apiCalls).toBe(12400);
      expect(result.totals.contentCreated).toBe(500);
      expect(result.totals.contentUpdated).toBe(700);
      expect(result.totals.contentDeleted).toBe(50);
      expect(result.totals.logins).toBe(234);
      expect(result.totals.failedLogins).toBe(12);

      expect(result.byDay).toBeDefined();
    });

    it('returns activity by tenant', async () => {
      vi.mocked(prisma.auditLog.groupBy)
        .mockResolvedValueOnce([
          { _count: { _all: 100 }, timestamp: new Date('2024-01-01') },
        ] as never) // by day
        .mockResolvedValueOnce([
          { tenantId: 'tenant-1', _count: { _all: 5000 } },
          { tenantId: 'tenant-2', _count: { _all: 3000 } },
        ] as never) // by tenant
        .mockResolvedValueOnce([] as never); // top actions

      vi.mocked(prisma.auditLog.count).mockResolvedValue(0);

      vi.mocked(prisma.tenant.findMany).mockResolvedValue([
        { id: 'tenant-1', name: 'Acme Corp' },
        { id: 'tenant-2', name: 'Beta Inc' },
      ] as never);

      const result = await getActivityReport({ period: '30d', groupBy: 'day' });

      expect(result.byTenant).toBeDefined();
      expect(result.byTenant).toHaveLength(2);
    });

    it('returns top actions', async () => {
      vi.mocked(prisma.auditLog.groupBy)
        .mockResolvedValueOnce([] as never) // by day
        .mockResolvedValueOnce([] as never) // by tenant
        .mockResolvedValueOnce([
          { action: 'content.page.created', _count: { action: 500 } },
          { action: 'content.page.updated', _count: { action: 300 } },
          { action: 'auth.login', _count: { action: 234 } },
        ] as never); // top actions

      vi.mocked(prisma.auditLog.count).mockResolvedValue(0);
      vi.mocked(prisma.tenant.findMany).mockResolvedValue([] as never);

      const result = await getActivityReport({ period: '30d', groupBy: 'day' });

      expect(result.topActions).toBeDefined();
      expect(result.topActions[0].action).toBe('content.page.created');
      expect(result.topActions[0].count).toBe(500);
    });
  });
});

describe('Format Utilities', () => {
  describe('formatNumber', () => {
    it('formats small numbers as-is', () => {
      expect(formatNumber(42)).toBe('42');
      expect(formatNumber(999)).toBe('999');
    });

    it('formats thousands with k suffix', () => {
      expect(formatNumber(1000)).toBe('1k');
      expect(formatNumber(1500)).toBe('1.5k');
      expect(formatNumber(12400)).toBe('12.4k');
    });

    it('formats millions with M suffix', () => {
      expect(formatNumber(1000000)).toBe('1M');
      expect(formatNumber(1500000)).toBe('1.5M');
    });

    it('handles zero', () => {
      expect(formatNumber(0)).toBe('0');
    });
  });
});

describe('Export Functions', () => {
  describe('exportToCSV', () => {
    it('generates valid CSV string', () => {
      const data = {
        tenants: [
          {
            id: 'tenant-1',
            name: 'Acme Corp',
            slug: 'acme',
            createdAt: new Date('2024-01-01'),
            stats: {
              environments: 3,
              users: 12,
              pages: 156,
              posts: 234,
              collectionItems: 45,
              media: 1200,
              auditLogs: 5400,
            },
          },
        ],
        totals: {
          tenants: 1,
          environments: 3,
          users: 12,
          pages: 156,
          posts: 234,
          collectionItems: 45,
          media: 1200,
          auditLogs: 5400,
        },
      };

      const csv = exportToCSV(data);

      expect(csv).toContain('Tenant,Environments,Users,Pages,Posts,Collections,Media,Audit Logs');
      expect(csv).toContain('Acme Corp,3,12,156,234,45,1200,5400');
      expect(csv).toContain('TOTALS,3,12,156,234,45,1200,5400');
    });

    it('handles special characters in names', () => {
      const data = {
        tenants: [
          {
            id: 'tenant-1',
            name: 'Acme, Inc.',
            slug: 'acme',
            createdAt: new Date('2024-01-01'),
            stats: {
              environments: 1,
              users: 1,
              pages: 1,
              posts: 1,
              collectionItems: 1,
              media: 1,
              auditLogs: 1,
            },
          },
        ],
        totals: {
          tenants: 1,
          environments: 1,
          users: 1,
          pages: 1,
          posts: 1,
          collectionItems: 1,
          media: 1,
          auditLogs: 1,
        },
      };

      const csv = exportToCSV(data);

      // Names with commas should be quoted
      expect(csv).toContain('"Acme, Inc."');
    });
  });

  describe('exportToJSON', () => {
    it('generates valid JSON string', () => {
      const data = {
        tenants: [
          {
            id: 'tenant-1',
            name: 'Acme Corp',
            slug: 'acme',
            createdAt: new Date('2024-01-01'),
            stats: {
              environments: 3,
              users: 12,
              pages: 156,
              posts: 234,
              collectionItems: 45,
              media: 1200,
              auditLogs: 5400,
            },
          },
        ],
        totals: {
          tenants: 1,
          environments: 3,
          users: 12,
          pages: 156,
          posts: 234,
          collectionItems: 45,
          media: 1200,
          auditLogs: 5400,
        },
      };

      const json = exportToJSON(data);
      const parsed = JSON.parse(json);

      expect(parsed.tenants).toHaveLength(1);
      expect(parsed.tenants[0].name).toBe('Acme Corp');
      expect(parsed.totals.pages).toBe(156);
    });

    it('includes metadata', () => {
      const data = {
        tenants: [],
        totals: {
          tenants: 0,
          environments: 0,
          users: 0,
          pages: 0,
          posts: 0,
          collectionItems: 0,
          media: 0,
          auditLogs: 0,
        },
      };

      const json = exportToJSON(data);
      const parsed = JSON.parse(json);

      expect(parsed.exportedAt).toBeDefined();
      expect(parsed.version).toBe('1.0');
    });
  });
});
