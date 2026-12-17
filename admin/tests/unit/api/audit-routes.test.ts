import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

vi.mock('next/headers', () => ({ headers: vi.fn(async () => new Headers()) }));
vi.mock('../../../src/lib/auth', () => ({
  auth: { api: { getSession: vi.fn(async () => ({ user: { id: 'u1', email: 'owner@example.com' } })) } },
}));
vi.mock('../../../src/lib/db', () => ({
  prisma: {
    user: { findUnique: vi.fn(async () => ({ isSuperAdmin: false })) },
    tenantMember: { findFirst: vi.fn(async () => ({ role: 'OWNER' })) },
    tenant: { findUnique: vi.fn(async () => ({ name: 'Acme Corp', auditRetention: '90d' })) },
  },
}));
vi.mock('../../../src/lib/audit', () => ({ recordAudit: vi.fn(async () => {}) }));
vi.mock('../../../src/lib/audit/unified', () => ({
  getUnifiedTimeline: vi.fn(async () => ({ entries: [{ id: 'admin:1' }], nextBefore: null, apiErrors: [] })),
  unifiedToCsv: vi.fn(() => 'timestamp,source\n'),
}));
vi.mock('../../../src/lib/audit/retention-service', () => ({
  previewRetention: vi.fn(async () => ({ total: 3 })),
  updateTenantRetention: vi.fn(async () => ({ ok: true, retention: '30d', previous: '90d', synced: ['e1'], failed: [] })),
}));

import { prisma } from '../../../src/lib/db';
import { recordAudit } from '../../../src/lib/audit';
import { getUnifiedTimeline } from '../../../src/lib/audit/unified';
import { updateTenantRetention } from '../../../src/lib/audit/retention-service';
import { GET as getLogs } from '../../../src/app/api/tenants/[tenantId]/audit-logs/route';
import { GET as getRetention, PUT as putRetention } from '../../../src/app/api/tenants/[tenantId]/audit-retention/route';

const params = { params: Promise.resolve({ tenantId: 't1' }) };

describe('audit routes (spec 056)', () => {
  beforeEach(() => vi.clearAllMocks());

  it('returns the unified timeline with filters', async () => {
    const res = await getLogs(new NextRequest('http://x/api/tenants/t1/audit-logs?environmentId=e1&source=api&outcome=DENIED&category=BOGUS&limit=500'), params);
    expect(res.status).toBe(200);
    expect(vi.mocked(getUnifiedTimeline).mock.calls[0]).toEqual([
      't1',
      expect.objectContaining({ environmentId: 'e1', source: 'api', outcome: 'DENIED', category: undefined, limit: 200 }),
    ]);
    expect(recordAudit).not.toHaveBeenCalled();
  });

  it('records exports of the audit log itself', async () => {
    const res = await getLogs(new NextRequest('http://x/api/tenants/t1/audit-logs?format=csv&source=admin'), params);
    expect(res.headers.get('content-type')).toContain('text/csv');
    expect(recordAudit).toHaveBeenCalledWith(expect.objectContaining({ action: 'audit.exported', tenantId: 't1', metadata: expect.objectContaining({ format: 'csv', count: 1, filters: ['source'] }) }));
  });

  it('keeps the audit log from editors and viewers', async () => {
    vi.mocked(prisma.tenantMember.findFirst).mockResolvedValueOnce(null as never);
    expect((await getLogs(new NextRequest('http://x/api/tenants/t1/audit-logs'), params)).status).toBe(403);
  });

  it('shows the retention, and lets owners edit it', async () => {
    const res = await getRetention(new NextRequest('http://x/api/tenants/t1/audit-retention?preview=30d'), params);
    const body = await res.json();
    expect(body).toMatchObject({ retention: '90d', tenantName: 'Acme Corp', canEdit: true, preview: { total: 3 } });
    expect(body.warning).toMatch(/cannot be recovered/);
  });

  it('shows admins the retention read-only', async () => {
    vi.mocked(prisma.tenantMember.findFirst).mockResolvedValueOnce({ role: 'ADMIN' } as never);
    const body = await (await getRetention(new NextRequest('http://x/api/tenants/t1/audit-retention'), params)).json();
    expect(body.canEdit).toBe(false);
  });

  it('records retention changes', async () => {
    const req = new NextRequest('http://x/api/tenants/t1/audit-retention', { method: 'PUT', body: JSON.stringify({ retention: '30d', confirmName: 'Acme Corp' }) });
    const res = await putRetention(req, params);
    expect(res.status).toBe(200);
    expect(updateTenantRetention).toHaveBeenCalledWith(expect.objectContaining({ tenantId: 't1', retention: '30d', confirmName: 'Acme Corp', actor: { userId: 'u1', email: 'owner@example.com', isSuperAdmin: false } }));
    expect(recordAudit).toHaveBeenCalledWith(expect.objectContaining({ action: 'settings.audit_retention.updated', metadata: expect.objectContaining({ from: '90d', to: '30d' }) }));
  });

  it('records refused retention changes as denied', async () => {
    vi.mocked(updateTenantRetention).mockResolvedValueOnce({ ok: false, status: 403, error: 'Only owners' });
    const req = new NextRequest('http://x/api/tenants/t1/audit-retention', { method: 'PUT', body: JSON.stringify({ retention: '30d' }) });
    expect((await putRetention(req, params)).status).toBe(403);
    expect(recordAudit).toHaveBeenCalledWith(expect.objectContaining({ action: 'settings.audit_retention.update_denied', outcome: 'DENIED' }));
  });
});
