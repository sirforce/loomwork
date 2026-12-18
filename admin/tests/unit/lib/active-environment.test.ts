import { describe, it, expect, vi, beforeEach } from 'vitest';

const ensureActiveSelection = vi.hoisted(() => vi.fn());
const prisma = vi.hoisted(() => ({
  environment: { findUnique: vi.fn() },
  user: { findUnique: vi.fn() },
  tenantMember: { findUnique: vi.fn() },
}));
vi.mock('../../../src/lib/active-selection', () => ({ ensureActiveSelection }));
vi.mock('../../../src/lib/db', () => ({ prisma }));
vi.mock('../../../src/lib/environment-keys', () => ({
  getProxyKey: vi.fn(async (_env: string, type: 'READ' | 'WRITE') => (type === 'WRITE' ? 'cms_write_x' : 'cms_read_x')),
}));

import { getActiveEnvironmentApiKey } from '../../../src/lib/active-environment';
import { getProxyKey } from '../../../src/lib/environment-keys';

const mockedGetProxyKey = vi.mocked(getProxyKey);

describe('getActiveEnvironmentApiKey', () => {
  beforeEach(() => {
    ensureActiveSelection.mockReset();
    mockedGetProxyKey.mockClear();
    prisma.environment.findUnique.mockReset();
    prisma.user.findUnique.mockReset();
    prisma.tenantMember.findUnique.mockReset();
    prisma.user.findUnique.mockResolvedValue({ isSuperAdmin: false });
    prisma.tenantMember.findUnique.mockResolvedValue({ id: 'm-1' });
    prisma.environment.findUnique.mockResolvedValue({ id: 'e-prod', tenantId: 't-1' });
  });

  it('selects a default environment when the session has none (right after sign-in)', async () => {
    ensureActiveSelection.mockResolvedValue({ tenantId: 't-1', environmentId: 'e-prod' });
    const result = await getActiveEnvironmentApiKey('s-1', 'u-1', true);
    expect(ensureActiveSelection).toHaveBeenCalledWith('s-1', 'u-1');
    expect(result).toEqual({ apiKey: 'cms_write_x', tenantId: 't-1', environmentId: 'e-prod' });
  });

  it('still reports a missing environment when nothing can be selected', async () => {
    ensureActiveSelection.mockResolvedValue(null);
    expect(await getActiveEnvironmentApiKey('s-1', 'u-1')).toEqual({ error: 'No active environment selected' });
  });

  it('takes the tenant from the environment row, never a drifted session tenant', async () => {
    ensureActiveSelection.mockResolvedValue({ tenantId: 't-1', environmentId: 'e-2' });
    prisma.environment.findUnique.mockResolvedValue({ id: 'e-2', tenantId: 't-2' });
    expect(await getActiveEnvironmentApiKey('s-1', 'u-1', true)).toEqual({
      error: 'Active tenant and environment do not match',
    });
    expect(mockedGetProxyKey).not.toHaveBeenCalled();
  });

  it('refuses when the user is not a member of the environment\'s tenant', async () => {
    ensureActiveSelection.mockResolvedValue({ tenantId: 't-1', environmentId: 'e-1' });
    prisma.environment.findUnique.mockResolvedValue({ id: 'e-1', tenantId: 't-1' });
    prisma.tenantMember.findUnique.mockResolvedValue(null);
    expect(await getActiveEnvironmentApiKey('s-1', 'u-1', true)).toEqual({ error: 'No access to this environment' });
  });

  it('lets a super admin through without membership', async () => {
    ensureActiveSelection.mockResolvedValue({ tenantId: 't-1', environmentId: 'e-1' });
    prisma.environment.findUnique.mockResolvedValue({ id: 'e-1', tenantId: 't-1' });
    prisma.user.findUnique.mockResolvedValue({ isSuperAdmin: true });
    prisma.tenantMember.findUnique.mockResolvedValue(null);
    expect(await getActiveEnvironmentApiKey('s-1', 'u-1', false)).toEqual({
      apiKey: 'cms_read_x',
      tenantId: 't-1',
      environmentId: 'e-1',
    });
  });
});
