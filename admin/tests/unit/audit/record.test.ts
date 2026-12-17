import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../../../src/lib/db', () => ({
  prisma: {
    auditLog: { create: vi.fn(), createMany: vi.fn() },
    session: { findFirst: vi.fn(async () => ({ activeTenantId: 'active-t', activeEnvironmentId: 'active-e' })) },
  },
}));
vi.mock('../../../src/lib/auth', () => ({
  auth: { api: { getSession: vi.fn(async () => ({ user: { id: 'u1', email: 'ada@example.com' } })) } },
}));
vi.mock('next/headers', () => ({
  headers: vi.fn(async () => new Headers({ 'x-forwarded-for': '203.0.113.9, 10.0.0.1', 'user-agent': 'test-agent' })),
}));

import { prisma } from '../../../src/lib/db';
import { recordAudit, auditService, sanitizeAuditMetadata } from '../../../src/lib/audit';

describe('recordAudit (spec 056)', () => {
  beforeEach(() => vi.clearAllMocks());

  it('records who, what, where and request context', async () => {
    await recordAudit({ action: 'people.member.removed', category: 'ADMIN', resourceType: 'member', resourceId: 'm1', tenantId: 't1' });
    await auditService.forceFlush();
    const data = vi.mocked(prisma.auditLog.createMany).mock.calls[0][0]!.data as Array<Record<string, unknown>>;
    expect(data[0]).toMatchObject({
      action: 'people.member.removed',
      category: 'ADMIN',
      outcome: 'SUCCESS',
      actorType: 'USER',
      actorId: 'u1',
      actorEmail: 'ada@example.com',
      tenantId: 't1',
      ipAddress: '203.0.113.9',
      userAgent: 'test-agent',
      resourceId: 'm1',
    });
    expect(data[0].environmentId).toBeUndefined();
  });

  it('defaults to the session\'s active tenant and environment', async () => {
    await recordAudit({ action: 'session.x', category: 'ADMIN' });
    await auditService.forceFlush();
    const data = vi.mocked(prisma.auditLog.createMany).mock.calls[0][0]!.data as Array<Record<string, unknown>>;
    expect(data[0]).toMatchObject({ tenantId: 'active-t', environmentId: 'active-e' });
  });

  it('never throws, even when the audit store or session lookup fails', async () => {
    vi.mocked(prisma.session.findFirst).mockRejectedValueOnce(new Error('db down'));
    await expect(recordAudit({ action: 'x', category: 'ADMIN' })).resolves.toBeUndefined();
  });

  it('keeps secrets and long values out of metadata', () => {
    const meta = sanitizeAuditMetadata({
      changedFields: ['name'],
      password: 'correct horse battery staple',
      key: 'cms_write_0123456789abcdef0123456789abcdef',
      nested: { apiKey: 'x', token: 'y', count: 3 },
      note: 'z'.repeat(1000),
    });
    const json = JSON.stringify(meta);
    expect(json).not.toContain('correct horse');
    expect(json).not.toContain('cms_write_');
    expect(json).not.toContain('"token"');
    expect(meta.changedFields).toEqual(['name']);
    expect((meta.nested as Record<string, unknown>).count).toBe(3);
    expect(String(meta.note).length).toBeLessThanOrEqual(200);
  });

  it('sanitizes metadata on every write', async () => {
    await recordAudit({ action: 'x', category: 'ADMIN', metadata: { secret: 'nope', ok: 1 } });
    await auditService.forceFlush();
    const data = vi.mocked(prisma.auditLog.createMany).mock.calls[0][0]!.data as Array<Record<string, unknown>>;
    expect(data[0].metadata).toEqual({ ok: 1 });
  });
});

describe('audit batch writes (spec 056)', () => {
  beforeEach(() => vi.clearAllMocks());

  it('keeps the good rows when one row of a batch fails', async () => {
    vi.mocked(prisma.auditLog.createMany).mockRejectedValueOnce(new Error('foreign key'));
    vi.mocked(prisma.auditLog.create)
      .mockResolvedValueOnce({} as never) // first row ok
      .mockRejectedValueOnce(new Error('foreign key')) // second row: deleted tenant
      .mockResolvedValueOnce({} as never); // second row, unlinked
    await recordAudit({ action: 'a.one', category: 'ADMIN', tenantId: 't1' });
    await recordAudit({ action: 'a.two', category: 'ADMIN', tenantId: 'gone' });
    await auditService.forceFlush();
    const calls = vi.mocked(prisma.auditLog.create).mock.calls.map((c) => c[0]!.data as Record<string, unknown>);
    expect(calls.map((d) => d.action)).toEqual(['a.one', 'a.two', 'a.two']);
    expect(calls[2]).toMatchObject({ tenantId: null, metadata: { unlinked: { tenantId: 'gone' } } });
  });
});
