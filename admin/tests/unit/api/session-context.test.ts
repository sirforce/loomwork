import { describe, it, expect, vi, beforeEach } from 'vitest';

const ensureActiveSelection = vi.hoisted(() => vi.fn());
vi.mock('../../../src/lib/active-selection', () => ({ ensureActiveSelection }));
vi.mock('next/headers', () => ({ headers: vi.fn(async () => new Headers()) }));
vi.mock('../../../src/lib/auth', () => ({
  auth: { api: { getSession: vi.fn(async () => ({ user: { id: 'u-1' }, session: { id: 's-1' } })) } },
}));
const prisma = vi.hoisted(() => ({
  session: { findFirst: vi.fn(async () => ({ activeTenantId: null, activeEnvironmentId: null })) },
  user: { findUnique: vi.fn(async () => ({ isSuperAdmin: true })) },
  tenant: { findUnique: vi.fn(async () => ({ id: 't-1', name: 'Demo', slug: 'demo' })) },
  tenantMember: { findUnique: vi.fn() },
  environment: {
    findUnique: vi.fn(async () => ({ id: 'e-prod', name: 'Production', slug: 'production', type: 'PRODUCTION', color: null })),
    findFirst: vi.fn(async () => ({ id: 'e-prod', name: 'Production', slug: 'production', type: 'PRODUCTION', color: null })),
  },
}));
vi.mock('../../../src/lib/db', () => ({ prisma }));
vi.mock('../../../src/lib/permissions', async (importOriginal) => ({
  ...(await importOriginal() as object),
  getEffectiveRole: vi.fn(async () => 'EDITOR'),
}));

import { GET } from '../../../src/app/api/session/context/route';

describe('GET /api/session/context', () => {
  beforeEach(() => ensureActiveSelection.mockReset());

  it('selects a default tenant and environment for a fresh session', async () => {
    ensureActiveSelection.mockResolvedValue({ tenantId: 't-1', environmentId: 'e-prod' });
    const res = await GET();
    const body = await res.json();
    expect(ensureActiveSelection).toHaveBeenCalledWith('s-1', 'u-1');
    expect(body.tenant.id).toBe('t-1');
    expect(body.environment.id).toBe('e-prod');
    expect(body.role).toBe('SUPER_ADMIN');
  });

  it('reports no tenant when nothing can be selected', async () => {
    ensureActiveSelection.mockResolvedValue(null);
    const body = await (await GET()).json();
    expect(body).toEqual({ tenant: null, environment: null, role: null });
  });
});
