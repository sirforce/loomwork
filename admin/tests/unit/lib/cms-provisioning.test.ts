import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  isProvisioningEnabled,
  provisionOrganization,
  registerToken,
  revokeToken,
  applySiteDefaults,
  setAuditRetention,
  previewAuditRetention,
} from '../../../src/lib/cms-provisioning';

describe('cms-provisioning client', () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    vi.stubEnv('CMS_API_URL', 'http://api.test:3800');
    vi.stubEnv('PROVISIONING_SECRET', 's3cret');
    fetchMock.mockReset();
    fetchMock.mockResolvedValue(new Response('{"data":{}}', { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it('is enabled only with a shared secret', () => {
    expect(isProvisioningEnabled()).toBe(true);
    vi.stubEnv('PROVISIONING_SECRET', '');
    expect(isProvisioningEnabled()).toBe(false);
  });

  it('upserts the organization for an environment', async () => {
    await provisionOrganization('env-1', { name: 'Acme / Production', slug: 'acme-production' });

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('http://api.test:3800/v2/internal/organizations/env-1');
    expect(init.method).toBe('PUT');
    expect(init.headers.Authorization).toBe('Bearer s3cret');
    expect(JSON.parse(init.body)).toEqual({ name: 'Acme / Production', slug: 'acme-production' });
  });

  it('sends the tenant and environment slugs when given (spec 058 backups layout)', async () => {
    await provisionOrganization('env-1', { name: 'Acme / Production', slug: 'acme-production', tenant_slug: 'acme', environment_slug: 'production' });
    const [, init] = fetchMock.mock.calls[0];
    expect(JSON.parse(init.body)).toEqual({ name: 'Acme / Production', slug: 'acme-production', tenant_slug: 'acme', environment_slug: 'production' });
  });

  it('registers a token for an environment', async () => {
    await registerToken('env-1', { token: 'cms_read_xyz', type: 'READ', name: 'Default Read Key' });

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('http://api.test:3800/v2/internal/organizations/env-1/tokens');
    expect(init.method).toBe('POST');
    expect(JSON.parse(init.body)).toEqual({ token: 'cms_read_xyz', type: 'READ', name: 'Default Read Key' });
  });

  it('applies site setting defaults for an environment (spec 039)', async () => {
    await applySiteDefaults('env-1', { noindex: true });
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('http://api.test:3800/v2/internal/organizations/env-1/site-defaults');
    expect(init.method).toBe('PUT');
    expect(JSON.parse(init.body)).toEqual({ noindex: true });
  });

  it('revokes a token by prefix', async () => {
    await revokeToken('env-1', 'cms_read_xy');
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('http://api.test:3800/v2/internal/organizations/env-1/tokens/cms_read_xy');
    expect(init.method).toBe('DELETE');
  });

  it('throws with the API message when a call fails', async () => {
    fetchMock.mockResolvedValueOnce(new Response('{"message":"nope"}', { status: 401 }));
    await expect(provisionOrganization('env-1', { name: 'x', slug: 'x' })).rejects.toThrow(/401.*nope/);
  });

  it('refuses to call the API when provisioning is not configured', async () => {
    vi.stubEnv('PROVISIONING_SECRET', '');
    await expect(revokeToken('env-1', 'p')).rejects.toThrow(/PROVISIONING_SECRET/);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('pushes the audit retention, naming the person (spec 056)', async () => {
    await setAuditRetention('env-1', '90d', 'owner@example.com');
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('http://api.test:3800/v2/internal/organizations/env-1/audit-retention');
    expect(init.method).toBe('PUT');
    expect(init.headers['X-Loomwork-Actor']).toBe('owner@example.com');
    expect(JSON.parse(init.body)).toEqual({ retention: '90d' });
  });

  it('asks how many API audit events a retention would prune', async () => {
    fetchMock.mockResolvedValueOnce(new Response('{"data":{"retention":"30d","count":12,"cutoff":"x"}}', { status: 200 }));
    expect(await previewAuditRetention('env-1', '30d')).toBe(12);
    expect(fetchMock.mock.calls[0][0]).toBe('http://api.test:3800/v2/internal/organizations/env-1/audit-retention/preview?retention=30d');
    expect(fetchMock.mock.calls[0][1].method).toBe('GET');
  });
});
