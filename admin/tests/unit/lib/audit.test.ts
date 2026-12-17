import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

// Mock prisma before importing anything that uses it
vi.mock('../../../src/lib/db', () => ({
  prisma: {
    auditLog: {
      create: vi.fn(),
      createMany: vi.fn(),
      findMany: vi.fn(),
      findFirst: vi.fn(),
      count: vi.fn(),
      groupBy: vi.fn(),
    },
    session: {
      findFirst: vi.fn(),
    },
  },
}));

// Mock auth
vi.mock('../../../src/lib/auth', () => ({
  auth: {
    api: {
      getSession: vi.fn(),
    },
  },
}));

// Mock next/headers
vi.mock('next/headers', () => ({
  headers: vi.fn(),
}));

import { prisma } from '../../../src/lib/db';
import {
  auditService,
  audit,
  auditSync,
  type AuditLogInput,
  type AuditContext,
} from '../../../src/lib/audit/audit-service';
import {
  queryAuditLogs,
  getAuditLogById,
  getAuditStats,
  exportAuditLogsToCSV,
  exportAuditLogsToJSON,
} from '../../../src/lib/audit/audit-query';
import {
  getSystemAuditContext,
  getApiKeyAuditContext,
} from '../../../src/lib/audit/audit-context';

describe('Audit Service', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  describe('audit()', () => {
    it('adds entry to queue and schedules flush', () => {
      const input: AuditLogInput = {
        action: 'content.page.created',
        category: 'CONTENT',
      };

      const context: AuditContext = {
        actorType: 'USER',
        actorId: 'user-123',
        tenantId: 'tenant-1',
      };

      audit(input, context);

      // Advance timers to trigger flush
      vi.advanceTimersByTime(200);

      expect(prisma.auditLog.createMany).toHaveBeenCalled();
    });

    it('sets default outcome to SUCCESS', () => {
      const input: AuditLogInput = {
        action: 'auth.login',
        category: 'AUTH',
      };

      const context: AuditContext = {
        actorType: 'USER',
        actorId: 'user-123',
      };

      audit(input, context);

      vi.advanceTimersByTime(200);

      expect(prisma.auditLog.createMany).toHaveBeenCalledWith({
        data: expect.arrayContaining([
          expect.objectContaining({
            outcome: 'SUCCESS',
          }),
        ]),
      });
    });

    it('preserves custom outcome', () => {
      const input: AuditLogInput = {
        action: 'auth.login',
        category: 'AUTH',
        outcome: 'FAILURE',
      };

      const context: AuditContext = {
        actorType: 'ANONYMOUS',
      };

      audit(input, context);

      vi.advanceTimersByTime(200);

      expect(prisma.auditLog.createMany).toHaveBeenCalledWith({
        data: expect.arrayContaining([
          expect.objectContaining({
            outcome: 'FAILURE',
          }),
        ]),
      });
    });
  });

  describe('auditSync()', () => {
    it('writes audit log immediately', async () => {
      vi.mocked(prisma.auditLog.create).mockResolvedValue({} as never);

      const input: AuditLogInput = {
        action: 'admin.tenant.deleted',
        category: 'ADMIN',
        resourceType: 'tenant',
        resourceId: 'tenant-123',
      };

      const context: AuditContext = {
        actorType: 'USER',
        actorId: 'admin-user',
        actorEmail: 'admin@example.com',
      };

      await auditSync(input, context);

      expect(prisma.auditLog.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          action: 'admin.tenant.deleted',
          category: 'ADMIN',
          actorType: 'USER',
          actorId: 'admin-user',
          actorEmail: 'admin@example.com',
          resourceType: 'tenant',
          resourceId: 'tenant-123',
        }),
      });
    });

    it('handles errors gracefully', async () => {
      const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
      vi.mocked(prisma.auditLog.create).mockRejectedValue(new Error('DB error'));

      const input: AuditLogInput = {
        action: 'test.action',
        category: 'SYSTEM',
      };

      const context: AuditContext = {
        actorType: 'SYSTEM',
      };

      // Should not throw
      await expect(auditSync(input, context)).resolves.toBeUndefined();
      expect(consoleError).toHaveBeenCalled();

      consoleError.mockRestore();
    });
  });

  describe('forceFlush()', () => {
    it('flushes all pending entries', async () => {
      vi.mocked(prisma.auditLog.createMany).mockResolvedValue({ count: 2 } as never);

      audit({ action: 'test.1', category: 'SYSTEM' }, { actorType: 'SYSTEM' });
      audit({ action: 'test.2', category: 'SYSTEM' }, { actorType: 'SYSTEM' });

      await auditService.forceFlush();

      expect(prisma.auditLog.createMany).toHaveBeenCalledWith({
        data: expect.arrayContaining([
          expect.objectContaining({ action: 'test.1' }),
          expect.objectContaining({ action: 'test.2' }),
        ]),
      });
    });
  });
});

describe('Audit Query', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('queryAuditLogs()', () => {
    it('returns paginated results', async () => {
      const mockLogs = [
        {
          id: 'log-1',
          timestamp: new Date(),
          actorType: 'USER',
          actorId: 'user-1',
          action: 'content.page.created',
          category: 'CONTENT',
          outcome: 'SUCCESS',
        },
      ];

      vi.mocked(prisma.auditLog.findMany).mockResolvedValue(mockLogs as never);
      vi.mocked(prisma.auditLog.count).mockResolvedValue(1);

      const result = await queryAuditLogs({
        tenantId: 'tenant-1',
        page: 1,
        pageSize: 50,
      });

      expect(result.data).toHaveLength(1);
      expect(result.total).toBe(1);
      expect(result.page).toBe(1);
      expect(result.pageSize).toBe(50);
      expect(result.totalPages).toBe(1);
    });

    it('applies filters correctly', async () => {
      vi.mocked(prisma.auditLog.findMany).mockResolvedValue([]);
      vi.mocked(prisma.auditLog.count).mockResolvedValue(0);

      await queryAuditLogs({
        tenantId: 'tenant-1',
        category: 'AUTH',
        outcome: 'FAILURE',
        actorType: 'USER',
      });

      expect(prisma.auditLog.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            tenantId: 'tenant-1',
            category: 'AUTH',
            outcome: 'FAILURE',
            actorType: 'USER',
          }),
        })
      );
    });

    it('applies date range filters', async () => {
      vi.mocked(prisma.auditLog.findMany).mockResolvedValue([]);
      vi.mocked(prisma.auditLog.count).mockResolvedValue(0);

      const startDate = new Date('2025-01-01');
      const endDate = new Date('2025-01-31');

      await queryAuditLogs({
        tenantId: 'tenant-1',
        startDate,
        endDate,
      });

      expect(prisma.auditLog.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            timestamp: {
              gte: startDate,
              lte: endDate,
            },
          }),
        })
      );
    });

    it('applies search filter across multiple fields', async () => {
      vi.mocked(prisma.auditLog.findMany).mockResolvedValue([]);
      vi.mocked(prisma.auditLog.count).mockResolvedValue(0);

      await queryAuditLogs({
        tenantId: 'tenant-1',
        search: 'test',
      });

      expect(prisma.auditLog.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            OR: expect.arrayContaining([
              { action: { contains: 'test', mode: 'insensitive' } },
              { actorEmail: { contains: 'test', mode: 'insensitive' } },
              { resourceName: { contains: 'test', mode: 'insensitive' } },
              { resourceId: { contains: 'test', mode: 'insensitive' } },
            ]),
          }),
        })
      );
    });

    it('orders by timestamp descending', async () => {
      vi.mocked(prisma.auditLog.findMany).mockResolvedValue([]);
      vi.mocked(prisma.auditLog.count).mockResolvedValue(0);

      await queryAuditLogs({ tenantId: 'tenant-1' });

      expect(prisma.auditLog.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          orderBy: { timestamp: 'desc' },
        })
      );
    });
  });

  describe('getAuditLogById()', () => {
    it('returns log entry when found', async () => {
      const mockLog = {
        id: 'log-1',
        timestamp: new Date(),
        action: 'test.action',
        category: 'SYSTEM',
        outcome: 'SUCCESS',
        tenantId: 'tenant-1',
      };

      vi.mocked(prisma.auditLog.findFirst).mockResolvedValue(mockLog as never);

      const result = await getAuditLogById('log-1', 'tenant-1');

      expect(result).toEqual(mockLog);
      expect(prisma.auditLog.findFirst).toHaveBeenCalledWith({
        where: {
          id: 'log-1',
          tenantId: 'tenant-1',
        },
      });
    });

    it('returns null when not found', async () => {
      vi.mocked(prisma.auditLog.findFirst).mockResolvedValue(null);

      const result = await getAuditLogById('invalid-id');

      expect(result).toBeNull();
    });
  });

  describe('getAuditStats()', () => {
    it('returns aggregated statistics', async () => {
      vi.mocked(prisma.auditLog.count).mockResolvedValue(100);
      vi.mocked(prisma.auditLog.groupBy).mockImplementation(({ by }) => {
        if (by && by[0] === 'category') {
          return Promise.resolve([
            { category: 'AUTH', _count: { id: 30 } },
            { category: 'CONTENT', _count: { id: 50 } },
            { category: 'ADMIN', _count: { id: 20 } },
          ]) as never;
        }
        return Promise.resolve([
          { outcome: 'SUCCESS', _count: { id: 90 } },
          { outcome: 'FAILURE', _count: { id: 10 } },
        ]) as never;
      });
      vi.mocked(prisma.auditLog.findMany).mockResolvedValue([]);

      const result = await getAuditStats('tenant-1');

      expect(result.totalEvents).toBe(100);
      expect(result.byCategory.AUTH).toBe(30);
      expect(result.byCategory.CONTENT).toBe(50);
      expect(result.byOutcome.SUCCESS).toBe(90);
      expect(result.byOutcome.FAILURE).toBe(10);
    });
  });
});

describe('Audit Export', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('exportAuditLogsToCSV()', () => {
    it('generates valid CSV format', async () => {
      const mockLogs = [
        {
          id: 'log-1',
          timestamp: new Date('2025-01-15T10:30:00Z'),
          actorType: 'USER',
          actorId: 'user-1',
          actorEmail: 'user@example.com',
          action: 'content.page.created',
          category: 'CONTENT',
          outcome: 'SUCCESS',
          resourceType: 'page',
          resourceId: 'page-123',
          resourceName: 'Test Page',
          ipAddress: '192.168.1.1',
          requestId: 'req_123',
        },
      ];

      vi.mocked(prisma.auditLog.findMany).mockResolvedValue(mockLogs as never);
      vi.mocked(prisma.auditLog.count).mockResolvedValue(1);

      const csv = await exportAuditLogsToCSV({ tenantId: 'tenant-1' });

      expect(csv).toContain('Timestamp,Actor Type,Actor ID,Actor Email');
      expect(csv).toContain('2025-01-15T10:30:00.000Z');
      expect(csv).toContain('USER');
      expect(csv).toContain('user@example.com');
      expect(csv).toContain('content.page.created');
    });

    it('escapes quotes in CSV values', async () => {
      const mockLogs = [
        {
          id: 'log-1',
          timestamp: new Date(),
          actorType: 'USER',
          actorId: 'user-1',
          actorEmail: null,
          action: 'test "action" here',
          category: 'CONTENT',
          outcome: 'SUCCESS',
          resourceType: null,
          resourceId: null,
          resourceName: null,
          ipAddress: null,
          requestId: null,
        },
      ];

      vi.mocked(prisma.auditLog.findMany).mockResolvedValue(mockLogs as never);
      vi.mocked(prisma.auditLog.count).mockResolvedValue(1);

      const csv = await exportAuditLogsToCSV({ tenantId: 'tenant-1' });

      expect(csv).toContain('""action""');
    });
  });

  describe('exportAuditLogsToJSON()', () => {
    it('generates valid JSON format', async () => {
      const mockLogs = [
        {
          id: 'log-1',
          timestamp: new Date('2025-01-15T10:30:00Z'),
          actorType: 'USER',
          action: 'test.action',
          category: 'SYSTEM',
          outcome: 'SUCCESS',
        },
      ];

      vi.mocked(prisma.auditLog.findMany).mockResolvedValue(mockLogs as never);
      vi.mocked(prisma.auditLog.count).mockResolvedValue(1);

      const json = await exportAuditLogsToJSON({ tenantId: 'tenant-1' });
      const parsed = JSON.parse(json);

      expect(parsed).toHaveLength(1);
      expect(parsed[0].id).toBe('log-1');
      expect(parsed[0].action).toBe('test.action');
    });
  });
});

describe('Audit Context Helpers', () => {
  describe('getSystemAuditContext()', () => {
    it('creates system context with provided IDs', () => {
      const context = getSystemAuditContext('tenant-1', 'env-1');

      expect(context.actorType).toBe('SYSTEM');
      expect(context.actorId).toBe('system');
      expect(context.tenantId).toBe('tenant-1');
      expect(context.environmentId).toBe('env-1');
      expect(context.requestId).toMatch(/^req_/);
    });

    it('creates system context without IDs', () => {
      const context = getSystemAuditContext();

      expect(context.actorType).toBe('SYSTEM');
      expect(context.actorId).toBe('system');
      expect(context.tenantId).toBeUndefined();
      expect(context.environmentId).toBeUndefined();
    });
  });

  describe('getApiKeyAuditContext()', () => {
    it('creates API key context with all fields', () => {
      const context = getApiKeyAuditContext(
        'key-123',
        'tenant-1',
        'env-1',
        '192.168.1.1',
        'My User Agent'
      );

      expect(context.actorType).toBe('API_KEY');
      expect(context.actorId).toBe('key-123');
      expect(context.tenantId).toBe('tenant-1');
      expect(context.environmentId).toBe('env-1');
      expect(context.ipAddress).toBe('192.168.1.1');
      expect(context.userAgent).toBe('My User Agent');
      expect(context.requestId).toMatch(/^req_/);
    });

    it('creates API key context without optional fields', () => {
      const context = getApiKeyAuditContext('key-123', 'tenant-1', 'env-1');

      expect(context.actorType).toBe('API_KEY');
      expect(context.ipAddress).toBeUndefined();
      expect(context.userAgent).toBeUndefined();
    });
  });
});
