import { describe, it, expect, vi, beforeEach } from 'vitest';

const ensureActiveSelection = vi.hoisted(() => vi.fn());
vi.mock('../../../src/lib/active-selection', () => ({ ensureActiveSelection }));
vi.mock('../../../src/lib/db', () => ({ prisma: {} }));
vi.mock('../../../src/lib/environment-keys', () => ({
  getProxyKey: vi.fn(async (_env: string, type: 'READ' | 'WRITE') => (type === 'WRITE' ? 'cms_write_x' : 'cms_read_x')),
}));

import { getActiveEnvironmentApiKey } from '../../../src/lib/active-environment';

describe('getActiveEnvironmentApiKey', () => {
  beforeEach(() => ensureActiveSelection.mockReset());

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
});
