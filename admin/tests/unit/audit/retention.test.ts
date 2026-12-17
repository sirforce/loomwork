import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../../../src/lib/db', () => ({
  prisma: {
    tenant: { findUnique: vi.fn(), update: vi.fn() },
    tenantMember: { findFirst: vi.fn() },
    environment: { findMany: vi.fn() },
    auditLog: { count: vi.fn(), create: vi.fn(), createMany: vi.fn() },
  },
}));
vi.mock('../../../src/lib/cms-provisioning', () => ({
  isProvisioningEnabled: vi.fn(() => true),
  setAuditRetention: vi.fn(async () => {}),
  previewAuditRetention: vi.fn(async () => 7),
}));

import { prisma } from '../../../src/lib/db';
import { setAuditRetention, previewAuditRetention, isProvisioningEnabled } from '../../../src/lib/cms-provisioning';
import {
  AUDIT_RETENTION_OPTIONS,
  RETENTION_WARNING,
  isShorterRetention,
  retentionCutoff,
  retentionLabel,
} from '../../../src/lib/audit/retention';
import { previewRetention, updateTenantRetention } from '../../../src/lib/audit/retention-service';

const tenant = { id: 't1', name: 'Acme Corp', auditRetention: 'forever' };
const owner = { userId: 'u1', email: 'owner@example.com', isSuperAdmin: false };

describe('audit retention options (spec 056)', () => {
  it('offers 30/60/90/180/365 days, 2 years and forever', () => {
    expect(AUDIT_RETENTION_OPTIONS.map((o) => o.value)).toEqual(['30d', '60d', '90d', '180d', '365d', '730d', 'forever']);
    expect(retentionLabel('730d')).toBe('2 years');
    expect(retentionLabel('forever')).toMatch(/forever/i);
  });

  it('says pruned entries cannot be recovered', () => {
    expect(RETENTION_WARNING).toBe(
      'Pruning permanently deletes audit entries older than the selected period. Deleted entries cannot be recovered. Export the log first if you need to keep a record.'
    );
  });

  it('knows which changes shorten retention', () => {
    expect(isShorterRetention('forever', '730d')).toBe(true);
    expect(isShorterRetention('365d', '90d')).toBe(true);
    expect(isShorterRetention('90d', '365d')).toBe(false);
    expect(isShorterRetention('90d', 'forever')).toBe(false);
    expect(isShorterRetention('90d', '90d')).toBe(false);
  });

  it('computes cutoffs', () => {
    expect(retentionCutoff('60d', new Date('2027-03-01T00:00:00Z'))?.toISOString()).toBe('2026-12-31T00:00:00.000Z');
    expect(retentionCutoff('forever')).toBeNull();
  });
});

describe('retention service (spec 056)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(isProvisioningEnabled).mockReturnValue(true);
    vi.mocked(prisma.tenant.findUnique).mockResolvedValue(tenant as never);
    vi.mocked(prisma.tenantMember.findFirst).mockResolvedValue({ role: 'OWNER' } as never);
    vi.mocked(prisma.environment.findMany).mockResolvedValue([{ id: 'e1', name: 'Development' }, { id: 'e2', name: 'Production' }] as never);
    vi.mocked(prisma.auditLog.count).mockResolvedValue(30 as never);
    vi.mocked(prisma.tenant.update).mockResolvedValue({ ...tenant, auditRetention: '90d' } as never);
  });

  it('counts what the next prune would delete, in the Admin and in each environment\'s API log', async () => {
    const preview = await previewRetention('t1', '30d');
    expect(preview).toEqual({
      retention: '30d',
      cutoff: expect.any(String),
      admin: 30,
      api: [
        { environmentId: 'e1', name: 'Development', count: 7 },
        { environmentId: 'e2', name: 'Production', count: 7 },
      ],
      total: 44,
    });
    const where = vi.mocked(prisma.auditLog.count).mock.calls[0][0]!.where as { tenantId: string; timestamp: { lt: Date } };
    expect(where.tenantId).toBe('t1');
    expect(previewAuditRetention).toHaveBeenCalledWith('e1', '30d');
  });

  it('counts nothing for forever', async () => {
    expect((await previewRetention('t1', 'forever')).total).toBe(0);
    expect(prisma.auditLog.count).not.toHaveBeenCalled();
  });

  it('still previews when an environment cannot be reached', async () => {
    vi.mocked(previewAuditRetention).mockRejectedValueOnce(new Error('down'));
    const preview = await previewRetention('t1', '30d');
    expect(preview.api[0]).toEqual({ environmentId: 'e1', name: 'Development', count: null });
    expect(preview.total).toBe(37);
  });

  it('lets only owners and super admins change it', async () => {
    vi.mocked(prisma.tenantMember.findFirst).mockResolvedValue({ role: 'ADMIN' } as never);
    expect(await updateTenantRetention({ tenantId: 't1', retention: '90d', confirmName: 'Acme Corp', actor: owner })).toMatchObject({ ok: false, status: 403 });
    vi.mocked(prisma.tenantMember.findFirst).mockResolvedValue(null as never);
    expect(await updateTenantRetention({ tenantId: 't1', retention: '90d', confirmName: 'Acme Corp', actor: owner })).toMatchObject({ ok: false, status: 403 });
    expect(await updateTenantRetention({ tenantId: 't1', retention: '90d', confirmName: 'Acme Corp', actor: { ...owner, isSuperAdmin: true } })).toMatchObject({ ok: true });
    expect(prisma.tenant.update).toHaveBeenCalledTimes(1);
  });

  it('needs the tenant name typed to shorten retention', async () => {
    const res = await updateTenantRetention({ tenantId: 't1', retention: '90d', confirmName: 'acme', actor: owner });
    expect(res).toMatchObject({ ok: false, status: 400 });
    expect(prisma.tenant.update).not.toHaveBeenCalled();
  });

  it('does not need the name to lengthen retention', async () => {
    vi.mocked(prisma.tenant.findUnique).mockResolvedValue({ ...tenant, auditRetention: '30d' } as never);
    expect(await updateTenantRetention({ tenantId: 't1', retention: 'forever', actor: owner })).toMatchObject({ ok: true });
  });

  it('rejects unknown values', async () => {
    expect(await updateTenantRetention({ tenantId: 't1', retention: '7d', confirmName: 'Acme Corp', actor: owner })).toMatchObject({ ok: false, status: 400 });
  });

  it('saves, pushes the setting to every environment\'s API organization, and records it', async () => {
    const res = await updateTenantRetention({ tenantId: 't1', retention: '90d', confirmName: 'Acme Corp', actor: owner });
    expect(res).toEqual({ ok: true, retention: '90d', previous: 'forever', synced: ['e1', 'e2'], failed: [] });
    expect(prisma.tenant.update).toHaveBeenCalledWith({ where: { id: 't1' }, data: { auditRetention: '90d' } });
    expect(setAuditRetention).toHaveBeenCalledWith('e1', '90d', 'owner@example.com');
    expect(setAuditRetention).toHaveBeenCalledWith('e2', '90d', 'owner@example.com');
  });

  it('reports environments it could not sync', async () => {
    vi.mocked(setAuditRetention).mockRejectedValueOnce(new Error('API down'));
    const res = await updateTenantRetention({ tenantId: 't1', retention: '90d', confirmName: 'Acme Corp', actor: owner });
    expect(res).toMatchObject({ ok: true, synced: ['e2'], failed: ['e1'] });
  });
});
