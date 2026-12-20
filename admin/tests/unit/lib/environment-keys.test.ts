import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../../../src/lib/db', () => ({
  prisma: {
    environment: { findUnique: vi.fn() },
    apiKey: { create: vi.fn(), findFirst: vi.fn(), findMany: vi.fn() },
  },
}));
vi.mock('../../../src/lib/cms-provisioning', () => ({
  isProvisioningEnabled: vi.fn(() => true),
  provisionOrganization: vi.fn(async () => {}),
  registerToken: vi.fn(async () => {}),
  revokeToken: vi.fn(async () => {}),
  applySiteDefaults: vi.fn(async () => {}),
}));

import { prisma } from '../../../src/lib/db';
import * as provisioning from '../../../src/lib/cms-provisioning';
import {
  issueEnvironmentKey,
  revokeEnvironmentKey,
  provisionEnvironment,
  getProxyKey,
} from '../../../src/lib/environment-keys';
import { open, seal } from '../../../src/lib/secret-box';

const env = { id: 'env-1', tenantId: 'tenant-acme', name: 'Production', slug: 'production', type: 'PRODUCTION', tenant: { name: 'Acme', slug: 'acme' } };

describe('environment-keys', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(provisioning.isProvisioningEnabled).mockReturnValue(true);
    vi.mocked(prisma.environment.findUnique).mockResolvedValue(env as never);
    vi.mocked(prisma.apiKey.create).mockImplementation((async ({ data }: { data: object }) => ({ id: 'k1', ...data })) as never);
  });

  it('issues a key in the API format, stores it encrypted and registers it', async () => {
    const { key, record } = await issueEnvironmentKey({ environmentId: 'env-1', type: 'WRITE', name: 'Deploy' });

    expect(key).toMatch(/^cms_write_[a-f0-9]{32}$/);
    const data = vi.mocked(prisma.apiKey.create).mock.calls[0][0].data as unknown as Record<string, string>;
    expect(data.keyPrefix).toBe(key.slice(0, 16));
    expect(data.keyHash).toHaveLength(64);
    expect(open(data.keyEncrypted)).toBe(key);
    expect(provisioning.registerToken).toHaveBeenCalledWith('env-1', { token: key, type: 'WRITE', name: 'Deploy' });
    expect(record.id).toBe('k1');
  });

  it('accepts an explicit key value (migration) and still registers it', async () => {
    const explicit = 'cms_read_0123456789abcdef0123456789abcdef';
    const { key } = await issueEnvironmentKey({ environmentId: 'env-1', type: 'READ', name: 'Migrated', key: explicit });
    expect(key).toBe(explicit);
    expect(provisioning.registerToken).toHaveBeenCalledWith('env-1', expect.objectContaining({ token: explicit }));
  });

  it('skips registration when provisioning is not configured', async () => {
    vi.mocked(provisioning.isProvisioningEnabled).mockReturnValue(false);
    await issueEnvironmentKey({ environmentId: 'env-1', type: 'READ', name: 'Local' });
    expect(provisioning.registerToken).not.toHaveBeenCalled();
  });

  it('revokes a key in the API by its hash', async () => {
    await revokeEnvironmentKey({ environmentId: 'env-1', keyHash: 'abc' });
    expect(provisioning.revokeToken).toHaveBeenCalledWith('env-1', 'abc');
  });

  it('provisions an environment: organization plus default read and write keys', async () => {
    vi.mocked(prisma.apiKey.findMany).mockResolvedValue([] as never);
    await provisionEnvironment('env-1');

    expect(provisioning.provisionOrganization).toHaveBeenCalledWith('env-1', {
      name: 'Acme / Production',
      slug: 'acme-production',
      tenant_slug: 'acme',
      environment_slug: 'production',
      // Spec 078: the API is told which tenant the environment belongs to
      tenant_id: 'tenant-acme',
    });
    const types = vi.mocked(prisma.apiKey.create).mock.calls.map((c) => (c[0].data as { type: string }).type);
    expect(types.sort()).toEqual(['READ', 'WRITE']);
  });

  it('keeps production environments indexable', async () => {
    vi.mocked(prisma.apiKey.findMany).mockResolvedValue([] as never);
    await provisionEnvironment('env-1');
    expect(provisioning.applySiteDefaults).not.toHaveBeenCalled();
  });

  it('defaults non-production environments to noindex, without overriding an explicit setting', async () => {
    vi.mocked(prisma.environment.findUnique).mockResolvedValue({ ...env, name: 'Staging', slug: 'staging', type: 'STAGING' } as never);
    vi.mocked(prisma.apiKey.findMany).mockResolvedValue([] as never);
    await provisionEnvironment('env-1');
    // The API applies defaults only where the environment has no value yet
    expect(provisioning.applySiteDefaults).toHaveBeenCalledWith('env-1', { noindex: true });
  });

  it('skips site defaults when provisioning is not configured', async () => {
    vi.mocked(provisioning.isProvisioningEnabled).mockReturnValue(false);
    vi.mocked(prisma.environment.findUnique).mockResolvedValue({ ...env, type: 'DEVELOPMENT' } as never);
    vi.mocked(prisma.apiKey.findMany).mockResolvedValue([] as never);
    await provisionEnvironment('env-1');
    expect(provisioning.applySiteDefaults).not.toHaveBeenCalled();
  });

  it('re-registers existing keys with the API (repairs a reset API database)', async () => {
    const read = 'cms_read_' + '1'.repeat(32);
    const write = 'cms_write_' + '2'.repeat(32);
    vi.mocked(prisma.apiKey.findMany).mockResolvedValue([
      { type: 'READ', name: 'Default Read Key', keyEncrypted: seal(read) },
      { type: 'WRITE', name: 'Default Write Key', keyEncrypted: seal(write) },
    ] as never);

    await provisionEnvironment('env-1');

    expect(provisioning.registerToken).toHaveBeenCalledWith('env-1', { token: read, type: 'READ', name: 'Default Read Key' });
    expect(provisioning.registerToken).toHaveBeenCalledWith('env-1', { token: write, type: 'WRITE', name: 'Default Write Key' });
    expect(prisma.apiKey.create).not.toHaveBeenCalled();
  });

  it('does not create default keys twice', async () => {
    vi.mocked(prisma.apiKey.findMany).mockResolvedValue([
      { type: 'READ', name: 'r', keyEncrypted: seal('cms_read_' + 'a'.repeat(32)) },
      { type: 'WRITE', name: 'w', keyEncrypted: seal('cms_write_' + 'b'.repeat(32)) },
    ] as never);
    await provisionEnvironment('env-1');
    expect(prisma.apiKey.create).not.toHaveBeenCalled();
  });

  it('returns the decrypted active primary key for the proxy', async () => {
    vi.mocked(prisma.apiKey.findFirst).mockResolvedValue({ keyEncrypted: seal('cms_read_' + 'a'.repeat(32)) } as never);
    expect(await getProxyKey('env-1', 'READ')).toBe('cms_read_' + 'a'.repeat(32));

    const where = vi.mocked(prisma.apiKey.findFirst).mock.calls[0][0]!.where as Record<string, unknown>;
    expect(where).toMatchObject({ environmentId: 'env-1', type: 'READ', status: 'ACTIVE', keyEncrypted: { not: null } });
  });

  it('returns null when the environment has no usable key', async () => {
    vi.mocked(prisma.apiKey.findFirst).mockResolvedValue(null as never);
    expect(await getProxyKey('env-1', 'WRITE')).toBeNull();
  });
});
