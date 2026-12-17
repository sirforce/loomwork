import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../../../src/lib/db', () => ({
  prisma: { environment: { findFirst: vi.fn() } },
}));
vi.mock('../../../src/lib/environment-keys', () => ({
  getProxyKey: vi.fn(async (_env: string, type: string) => (type === 'READ' ? 'cms_read_x' : 'cms_write_y')),
}));

import { prisma } from '../../../src/lib/db';
import { environmentKeys } from '../../../src/lib/environment-key-export';

describe('environmentKeys', () => {
  beforeEach(() => vi.clearAllMocks());

  it("returns an environment's read and write keys by tenant and environment slug", async () => {
    vi.mocked(prisma.environment.findFirst).mockResolvedValue({ id: 'env-1' } as never);
    expect(await environmentKeys('demo', 'development')).toEqual({ environmentId: 'env-1', read: 'cms_read_x', write: 'cms_write_y' });
    expect(prisma.environment.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { slug: 'development', tenant: { slug: 'demo' } } })
    );
  });

  it('explains when the environment does not exist', async () => {
    vi.mocked(prisma.environment.findFirst).mockResolvedValue(null as never);
    await expect(environmentKeys('demo', 'nope')).rejects.toThrow(/demo\/nope not found/);
  });
});
