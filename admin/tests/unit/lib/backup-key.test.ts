/**
 * Spec 064 §8: the tenant's backup password. The Admin never keeps it: the API derives a key pair from it once,
 * and only the public half is stored, on the tenant and on each of its environments.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('@/lib/db', () => ({
  prisma: {
    tenantMember: { findFirst: vi.fn() },
    tenant: { findUnique: vi.fn(), update: vi.fn() },
    environment: { findMany: vi.fn() },
  },
}));
vi.mock('@/lib/cms-provisioning', () => ({
  isProvisioningEnabled: vi.fn(() => true),
  deriveBackupKey: vi.fn(),
  pushBackupKey: vi.fn(),
  removeBackupKey: vi.fn(),
}));

import { prisma } from '@/lib/db';
import { deriveBackupKey, pushBackupKey, removeBackupKey } from '@/lib/cms-provisioning';
import { clearTenantBackupPassword, setTenantBackupPassword, tenantBackupKey } from '@/lib/backup/backup-key';

const password = 'correct horse battery staple';
const key = { public_key: 'cHVibGljLWtleS1ieXRlcy1ub3QtcmVhbC1idXQtMzI=', salt: 'c2FsdA==', n: 131072, r: 8, p: 1, hint: 'the horse one', fingerprint: '0123456789abcdef', set_at: '2026-12-18T10:00:00.000Z' };
const owner = { userId: 'u1', email: 'owner@example.test', isSuperAdmin: false };

describe('tenant backup password', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(prisma.tenantMember.findFirst).mockResolvedValue({ role: 'OWNER' } as never);
    vi.mocked(prisma.tenant.findUnique).mockResolvedValue({ settings: { other: 'kept' } } as never);
    vi.mocked(prisma.environment.findMany).mockResolvedValue([{ id: 'env-dev' }, { id: 'env-prod' }] as never);
    vi.mocked(deriveBackupKey).mockResolvedValue(key);
  });

  it('derives the key once in the API, gives the other environments the public half, and stores no password', async () => {
    const result = await setTenantBackupPassword({ tenantId: 't1', password, confirm: password, hint: ' the horse one ', actor: owner });
    expect(result).toEqual({ ok: true, key: { hint: 'the horse one', fingerprint: key.fingerprint, set_at: key.set_at }, synced: ['env-dev', 'env-prod'], failed: [] });
    expect(deriveBackupKey).toHaveBeenCalledTimes(1);
    expect(deriveBackupKey).toHaveBeenCalledWith('env-dev', password, 'the horse one', 'owner@example.test');
    // The second environment never sees the password
    expect(pushBackupKey).toHaveBeenCalledWith('env-prod', key, 'owner@example.test');
    expect(JSON.stringify(vi.mocked(pushBackupKey).mock.calls)).not.toContain(password);
    const stored = vi.mocked(prisma.tenant.update).mock.calls[0]![0];
    expect(stored.data.settings).toEqual({ other: 'kept', backup_key: key });
    expect(JSON.stringify(stored)).not.toContain(password);
    expect(JSON.stringify(result)).not.toContain(password);
  });

  it('is for owners and super admins only', async () => {
    vi.mocked(prisma.tenantMember.findFirst).mockResolvedValue({ role: 'ADMIN' } as never);
    expect(await setTenantBackupPassword({ tenantId: 't1', password, confirm: password, hint: null, actor: owner })).toMatchObject({ ok: false, status: 403 });
    expect(await clearTenantBackupPassword({ tenantId: 't1', actor: owner })).toMatchObject({ ok: false, status: 403 });
    expect(deriveBackupKey).not.toHaveBeenCalled();
    expect(await setTenantBackupPassword({ tenantId: 't1', password, confirm: password, hint: null, actor: { ...owner, isSuperAdmin: true } })).toMatchObject({ ok: true });
  });

  it('needs 12 characters typed twice, and a hint that does not give the password away', async () => {
    const set = (over: object) => setTenantBackupPassword({ tenantId: 't1', password, confirm: password, hint: null, actor: owner, ...over });
    expect(await set({ password: 'short', confirm: 'short' })).toMatchObject({ ok: false, status: 400, error: expect.stringMatching(/12 characters/) });
    expect(await set({ confirm: 'something else entirely' })).toMatchObject({ ok: false, status: 400, error: expect.stringMatching(/not the same/) });
    expect(await set({ hint: `It is ${password.toUpperCase()}` })).toMatchObject({ ok: false, status: 400, error: expect.stringMatching(/must not contain the password/) });
    expect(deriveBackupKey).not.toHaveBeenCalled();
    expect(prisma.tenant.update).not.toHaveBeenCalled();
  });

  it('changes nothing when the API cannot derive a key, and reports an environment it could not reach', async () => {
    vi.mocked(deriveBackupKey).mockRejectedValue(new Error('down'));
    expect(await setTenantBackupPassword({ tenantId: 't1', password, confirm: password, hint: null, actor: owner })).toMatchObject({ ok: false, status: 502 });
    expect(prisma.tenant.update).not.toHaveBeenCalled();

    vi.mocked(deriveBackupKey).mockResolvedValue(key);
    vi.mocked(pushBackupKey).mockRejectedValueOnce(new Error('down'));
    expect(await setTenantBackupPassword({ tenantId: 't1', password, confirm: password, hint: null, actor: owner })).toMatchObject({ ok: true, synced: ['env-dev'], failed: ['env-prod'] });
  });

  it('removing it clears every environment and keeps the other settings', async () => {
    vi.mocked(prisma.tenant.findUnique).mockResolvedValue({ settings: { other: 'kept', backup_key: key } } as never);
    expect(await clearTenantBackupPassword({ tenantId: 't1', actor: owner })).toMatchObject({ ok: true, key: null, synced: ['env-dev', 'env-prod'] });
    expect(removeBackupKey).toHaveBeenCalledTimes(2);
    expect(vi.mocked(prisma.tenant.update).mock.calls[0]![0].data.settings).toEqual({ other: 'kept' });
  });

  it('reads the key from the tenant settings, or nothing', () => {
    expect(tenantBackupKey({ backup_key: key })?.fingerprint).toBe(key.fingerprint);
    expect(tenantBackupKey({})).toBeNull();
    expect(tenantBackupKey({ backup_key: 'nonsense' })).toBeNull();
  });
});
