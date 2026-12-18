import { describe, it, expect, vi, beforeEach } from 'vitest';

const prisma = vi.hoisted(() => ({
  session: { findFirst: vi.fn(), update: vi.fn(async () => ({})), updateMany: vi.fn(async () => ({ count: 1 })) },
  user: { findUnique: vi.fn() },
  tenant: { findUnique: vi.fn(), findFirst: vi.fn() },
  tenantMember: { findFirst: vi.fn(), findUnique: vi.fn() },
  environment: { findFirst: vi.fn(), findUnique: vi.fn(), findMany: vi.fn() },
}));
vi.mock('../../../src/lib/db', () => ({ prisma }));

import { ensureActiveSelection, pickDefaultEnvironment, pickEnvironmentForTenantSwitch } from '../../../src/lib/active-selection';

const env = (id: string, type: string, isDefault = false) => ({ id, type, isDefault });

describe('pickDefaultEnvironment', () => {
  it('prefers the environment marked as default', () => {
    expect(pickDefaultEnvironment([env('d', 'DEVELOPMENT'), env('p', 'PRODUCTION'), env('s', 'STAGING', true)])?.id).toBe('s');
  });
  it('falls back to Production', () => {
    expect(pickDefaultEnvironment([env('d', 'DEVELOPMENT'), env('p', 'PRODUCTION')])?.id).toBe('p');
  });
  it('falls back to the first environment', () => {
    expect(pickDefaultEnvironment([env('d', 'DEVELOPMENT'), env('s', 'STAGING')])?.id).toBe('d');
  });
  it('returns null without environments', () => {
    expect(pickDefaultEnvironment([])).toBeNull();
  });
});

describe('ensureActiveSelection', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    prisma.user.findUnique.mockResolvedValue({ isSuperAdmin: false });
    prisma.tenant.findUnique.mockResolvedValue({ id: 't-1' });
    prisma.tenantMember.findUnique.mockResolvedValue({ id: 'm-1' });
  });

  it('keeps a complete selection untouched when the environment belongs to the tenant', async () => {
    prisma.session.findFirst.mockResolvedValue({ id: 's-1', activeTenantId: 't-1', activeEnvironmentId: 'e-1' });
    prisma.environment.findUnique.mockResolvedValue({ id: 'e-1', tenantId: 't-1' });
    expect(await ensureActiveSelection('s-1', 'u-1')).toEqual({ tenantId: 't-1', environmentId: 'e-1' });
    expect(prisma.session.update).not.toHaveBeenCalled();
  });

  it('re-selects when the session environment belongs to another tenant', async () => {
    prisma.session.findFirst.mockResolvedValue({ id: 's-1', activeTenantId: 't-1', activeEnvironmentId: 'e-foreign' });
    prisma.environment.findUnique.mockResolvedValue({ id: 'e-foreign', tenantId: 't-other' });
    prisma.environment.findMany.mockResolvedValue([env('e-prod', 'PRODUCTION', true)]);
    expect(await ensureActiveSelection('s-1', 'u-1')).toEqual({ tenantId: 't-1', environmentId: 'e-prod' });
  });

  it("selects the active tenant's default environment and persists it", async () => {
    prisma.session.findFirst.mockResolvedValue({ id: 's-1', activeTenantId: 't-1', activeEnvironmentId: null });
    prisma.environment.findMany.mockResolvedValue([env('e-dev', 'DEVELOPMENT'), env('e-prod', 'PRODUCTION', true)]);
    expect(await ensureActiveSelection('s-1', 'u-1')).toEqual({ tenantId: 't-1', environmentId: 'e-prod' });
    expect(prisma.environment.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { tenantId: 't-1' } }));
    expect(prisma.session.update).toHaveBeenCalledWith({
      where: { id: 's-1' },
      data: { activeTenantId: 't-1', activeEnvironmentId: 'e-prod' },
    });
  });

  it("uses a member's first tenant when none is active", async () => {
    prisma.session.findFirst.mockResolvedValue({ id: 's-1', activeTenantId: null, activeEnvironmentId: null });
    prisma.tenantMember.findFirst.mockResolvedValue({ tenantId: 't-9' });
    prisma.environment.findMany.mockResolvedValue([env('e-dev', 'DEVELOPMENT'), env('e-prod', 'PRODUCTION')]);
    expect(await ensureActiveSelection('s-1', 'u-1')).toEqual({ tenantId: 't-9', environmentId: 'e-prod' });
    expect(prisma.tenant.findFirst).not.toHaveBeenCalled();
  });

  it('gives a super admin without memberships the first tenant', async () => {
    prisma.session.findFirst.mockResolvedValue({ id: 's-1', activeTenantId: null, activeEnvironmentId: null });
    prisma.user.findUnique.mockResolvedValue({ isSuperAdmin: true });
    prisma.tenantMember.findFirst.mockResolvedValue(null);
    prisma.tenant.findFirst.mockResolvedValue({ id: 't-first' });
    prisma.environment.findMany.mockResolvedValue([env('e-1', 'STAGING')]);
    expect(await ensureActiveSelection('s-1', 'u-1')).toEqual({ tenantId: 't-first', environmentId: 'e-1' });
  });

  it('replaces an active tenant the user can no longer open', async () => {
    prisma.session.findFirst.mockResolvedValue({ id: 's-1', activeTenantId: 't-gone', activeEnvironmentId: null });
    prisma.tenantMember.findUnique.mockResolvedValue(null);
    prisma.tenantMember.findFirst.mockResolvedValue({ tenantId: 't-2' });
    prisma.environment.findMany.mockResolvedValue([env('e-2', 'PRODUCTION')]);
    expect(await ensureActiveSelection('s-1', 'u-1')).toEqual({ tenantId: 't-2', environmentId: 'e-2' });
  });

  it('returns null when the user has no tenant at all', async () => {
    prisma.session.findFirst.mockResolvedValue({ id: 's-1', activeTenantId: null, activeEnvironmentId: null });
    prisma.tenantMember.findFirst.mockResolvedValue(null);
    expect(await ensureActiveSelection('s-1', 'u-1')).toBeNull();
    expect(prisma.session.update).not.toHaveBeenCalled();
  });

  it('returns null when the tenant has no environments', async () => {
    prisma.session.findFirst.mockResolvedValue({ id: 's-1', activeTenantId: 't-1', activeEnvironmentId: null });
    prisma.environment.findMany.mockResolvedValue([]);
    expect(await ensureActiveSelection('s-1', 'u-1')).toBeNull();
  });

  it('returns null without any session record', async () => {
    prisma.session.findFirst.mockResolvedValue(null);
    expect(await ensureActiveSelection(undefined, 'u-1')).toBeNull();
  });
});

describe('pickEnvironmentForTenantSwitch', () => {
  const envs = [
    { id: 'dev', type: 'DEVELOPMENT', isDefault: true },
    { id: 'stg', type: 'STAGING', isDefault: false },
    { id: 'prod', type: 'PRODUCTION', isDefault: false },
  ];

  it('keeps the kind of environment the person is working in', () => {
    expect(pickEnvironmentForTenantSwitch(envs, 'PRODUCTION')?.id).toBe('prod');
    expect(pickEnvironmentForTenantSwitch(envs, 'STAGING')?.id).toBe('stg');
    expect(pickEnvironmentForTenantSwitch(envs, 'DEVELOPMENT')?.id).toBe('dev');
  });

  it('falls back to the tenant default, then Production, when there is no such environment or none was active', () => {
    expect(pickEnvironmentForTenantSwitch(envs, null)?.id).toBe('dev');
    expect(pickEnvironmentForTenantSwitch(envs, undefined)?.id).toBe('dev');
    expect(pickEnvironmentForTenantSwitch(envs, 'CUSTOM')?.id).toBe('dev');
    const noDefault = envs.map((e) => ({ ...e, isDefault: false }));
    expect(pickEnvironmentForTenantSwitch(noDefault, null)?.id).toBe('prod');
    expect(pickEnvironmentForTenantSwitch([{ id: 'only', type: 'DEVELOPMENT', isDefault: false }], 'PRODUCTION')?.id).toBe('only');
    expect(pickEnvironmentForTenantSwitch([], 'PRODUCTION')).toBeNull();
  });
});

