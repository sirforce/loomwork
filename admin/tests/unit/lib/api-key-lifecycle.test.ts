/**
 * Spec 049: every key the Admin UI creates is registered with the CMS API, and
 * every key it revokes, rotates out or expires is revoked there.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../../../src/lib/db', () => ({
  prisma: {
    apiKey: {
      findUnique: vi.fn(),
      findFirst: vi.fn(),
      findMany: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      updateMany: vi.fn(),
    },
    environment: { findUnique: vi.fn() },
  },
}));
vi.mock('../../../src/lib/cms-provisioning', () => ({
  isProvisioningEnabled: vi.fn(() => true),
  provisionOrganization: vi.fn(async () => {}),
  registerToken: vi.fn(async () => {}),
  revokeToken: vi.fn(async () => {}),
}));

import { prisma } from '../../../src/lib/db';
import { registerToken, revokeToken } from '../../../src/lib/cms-provisioning';
import {
  generateSecondaryKey,
  revokeApiKey,
  rotateApiKey,
  setApiKey,
  processExpiredKeys,
  createInitialKeys,
} from '../../../src/lib/api-key-rotation';

const primary = {
  id: 'p1',
  type: 'READ',
  role: 'PRIMARY',
  status: 'ACTIVE',
  environmentId: 'env-1',
  keyHash: 'hash-p1',
};

describe('API key lifecycle reaches the CMS API', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(prisma.apiKey.create).mockImplementation((async ({ data }: { data: object }) => ({ id: 'new', ...data })) as never);
    vi.mocked(prisma.apiKey.update).mockImplementation((async ({ where, data }: { where: { id: string }; data: object }) => ({ id: where.id, ...data })) as never);
    vi.mocked(prisma.apiKey.updateMany).mockResolvedValue({ count: 0 } as never);
  });

  it('registers a new secondary key', async () => {
    vi.mocked(prisma.apiKey.findUnique).mockResolvedValue(primary as never);
    vi.mocked(prisma.apiKey.findFirst).mockResolvedValue(null as never);

    const created = await generateSecondaryKey('p1', { name: 'Next', gracePeriodDays: 7, createdById: 'u1' });

    expect(created.key).toMatch(/^cms_read_[a-f0-9]{32}$/);
    expect(registerToken).toHaveBeenCalledWith(
      'env-1',
      expect.objectContaining({ token: created.key, type: 'READ', name: 'Next', expires_at: expect.any(String) })
    );
  });

  it('revokes a key in the API when it is revoked', async () => {
    vi.mocked(prisma.apiKey.findUnique).mockResolvedValue(primary as never);
    await revokeApiKey('p1', { revokedById: 'u1', reason: 'leaked' });
    expect(revokeToken).toHaveBeenCalledWith('env-1', 'hash-p1');
  });

  it('revokes the old primary at once when rotating without a grace period', async () => {
    vi.mocked(prisma.apiKey.findUnique).mockResolvedValue(primary as never);
    vi.mocked(prisma.apiKey.findFirst).mockResolvedValue({ ...primary, id: 's1', role: 'SECONDARY', keyHash: 'hash-s1' } as never);

    await rotateApiKey('p1', { graceHours: 0, rotatedById: 'u1' });

    expect(revokeToken).toHaveBeenCalledWith('env-1', 'hash-p1');
  });

  it('keeps the old primary working in the API during a grace period', async () => {
    vi.mocked(prisma.apiKey.findUnique).mockResolvedValue(primary as never);
    vi.mocked(prisma.apiKey.findFirst).mockResolvedValue({ ...primary, id: 's1', role: 'SECONDARY' } as never);

    await rotateApiKey('p1', { graceHours: 24, rotatedById: 'u1' });

    expect(revokeToken).not.toHaveBeenCalled();
  });

  it('registers an explicitly set key and revokes the one it replaces', async () => {
    vi.mocked(prisma.environment.findUnique).mockResolvedValue({ id: 'env-1', tenantId: 't1' } as never);
    vi.mocked(prisma.apiKey.findFirst)
      .mockResolvedValueOnce(null as never) // no duplicate
      .mockResolvedValueOnce(primary as never); // existing primary

    const key = 'cms_read_0123456789abcdef0123456789abcdef';
    await setApiKey({
      tenantId: 't1',
      environmentId: 'env-1',
      type: 'READ',
      key,
      reason: 'migration',
      createdById: 'u1',
      replaceExisting: true,
    } as never);

    expect(revokeToken).toHaveBeenCalledWith('env-1', 'hash-p1');
    expect(registerToken).toHaveBeenCalledWith('env-1', expect.objectContaining({ token: key, type: 'READ' }));
  });

  it('revokes expired secondary and rotated keys in the API', async () => {
    vi.mocked(prisma.apiKey.findMany)
      .mockResolvedValueOnce([{ environmentId: 'env-1', keyHash: 'h-sec' }] as never)
      .mockResolvedValueOnce([{ environmentId: 'env-2', keyHash: 'h-rot' }] as never);

    await processExpiredKeys();

    expect(revokeToken).toHaveBeenCalledWith('env-1', 'h-sec');
    expect(revokeToken).toHaveBeenCalledWith('env-2', 'h-rot');
  });

  it('registers both initial keys of a new environment', async () => {
    const { readKey, writeKey } = await createInitialKeys('env-1', 'u1');
    expect(registerToken).toHaveBeenCalledWith('env-1', expect.objectContaining({ token: readKey, type: 'READ' }));
    expect(registerToken).toHaveBeenCalledWith('env-1', expect.objectContaining({ token: writeKey, type: 'WRITE' }));
  });
});
