import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../../../src/lib/db', () => ({
  prisma: {
    tenant: { findMany: vi.fn() },
    auditLog: { deleteMany: vi.fn(), create: vi.fn() },
  },
}));

import { prisma } from '../../../src/lib/db';
import { pruneAdminAuditLogs } from '../../../src/lib/audit/audit-prune';

const now = new Date('2027-03-01T00:00:00Z');

describe('Admin audit prune (spec 056)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.unstubAllEnvs();
    vi.mocked(prisma.tenant.findMany).mockResolvedValue([
      { id: 't1', name: 'Acme', auditRetention: '30d' },
      { id: 't2', name: 'Globex', auditRetention: '730d' },
    ] as never);
    vi.mocked(prisma.auditLog.deleteMany).mockResolvedValueOnce({ count: 5 } as never).mockResolvedValueOnce({ count: 0 } as never);
    vi.mocked(prisma.auditLog.create).mockResolvedValue({} as never);
  });

  it('only looks at tenants that do not keep entries forever', async () => {
    await pruneAdminAuditLogs({ now });
    expect(prisma.tenant.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { NOT: { auditRetention: 'forever' } } }));
  });

  it('deletes each tenant\'s entries older than its retention', async () => {
    const result = await pruneAdminAuditLogs({ now });
    expect(prisma.auditLog.deleteMany).toHaveBeenNthCalledWith(1, { where: { tenantId: 't1', timestamp: { lt: new Date('2027-01-30T00:00:00Z') } } });
    expect(result.tenants).toEqual([
      { tenantId: 't1', retention: '30d', cutoff: '2027-01-30T00:00:00.000Z', deleted: 5 },
      { tenantId: 't2', retention: '730d', cutoff: '2025-03-01T00:00:00.000Z', deleted: 0 },
    ]);
  });

  it('records one audit.pruned entry per tenant, as the system', async () => {
    await pruneAdminAuditLogs({ now });
    expect(prisma.auditLog.create).toHaveBeenCalledTimes(2);
    expect(prisma.auditLog.create).toHaveBeenNthCalledWith(1, {
      data: expect.objectContaining({
        action: 'audit.pruned',
        category: 'SYSTEM',
        actorType: 'SYSTEM',
        actorId: 'audit-prune',
        tenantId: 't1',
        timestamp: now,
        resourceType: 'audit_log',
        metadata: { deleted: 5, retention: '30d', cutoff: '2027-01-30T00:00:00.000Z' },
      }),
    });
  });

  it('prunes entries without a tenant by AUDIT_RETENTION_UNSCOPED when set', async () => {
    vi.stubEnv('AUDIT_RETENTION_UNSCOPED', '365d');
    vi.mocked(prisma.auditLog.deleteMany).mockResolvedValueOnce({ count: 9 } as never);
    const result = await pruneAdminAuditLogs({ now });
    expect(prisma.auditLog.deleteMany).toHaveBeenLastCalledWith({ where: { tenantId: null, timestamp: { lt: new Date('2026-03-01T00:00:00Z') } } });
    expect(result.unscoped).toEqual({ retention: '365d', cutoff: '2026-03-01T00:00:00.000Z', deleted: 9 });
  });

  it('keeps entries without a tenant by default', async () => {
    const result = await pruneAdminAuditLogs({ now });
    expect(result.unscoped).toBeUndefined();
    expect(prisma.auditLog.deleteMany).toHaveBeenCalledTimes(2);
  });
});
