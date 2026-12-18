import { describe, it, expect, vi } from 'vitest';
import {
  runBootstrap,
  waitForApi,
  generatePassword,
  formatCredentialsBanner,
  type BootstrapDeps,
  type BootstrapOptions,
} from '@/lib/bootstrap';

function makeDeps(overrides: Partial<BootstrapDeps> = {}): BootstrapDeps {
  return {
    findSuperAdmin: vi.fn().mockResolvedValue(null),
    findUserByEmail: vi.fn().mockResolvedValue(null),
    signUp: vi.fn().mockResolvedValue({ id: 'user_1', email: 'admin@loomwork.local' }),
    promoteToSuperAdmin: vi.fn().mockResolvedValue(undefined),
    countTenants: vi.fn().mockResolvedValue(0),
    findTenantBySlug: vi.fn().mockResolvedValue(null),
    createTenant: vi.fn().mockResolvedValue({
      id: 'tenant_1',
      environments: [{ id: 'env_dev' }, { id: 'env_stg' }, { id: 'env_prd' }],
    }),
    provisionEnvironment: vi.fn().mockResolvedValue(undefined),
    waitForApi: vi.fn().mockResolvedValue(undefined),
    generatePassword: vi.fn().mockReturnValue('generated-password-123456'),
    log: vi.fn(),
    ...overrides,
  };
}

const options: BootstrapOptions = {
  adminEmail: 'admin@loomwork.local',
  adminName: 'Loomwork Admin',
  tenantName: 'Demo',
  tenantSlug: 'demo',
  createDemoTenant: true,
};

describe('runBootstrap', () => {
  it('creates a super admin with a generated password on first run', async () => {
    const deps = makeDeps();
    const result = await runBootstrap(deps, options);

    expect(deps.signUp).toHaveBeenCalledWith({
      email: 'admin@loomwork.local',
      password: 'generated-password-123456',
      name: 'Loomwork Admin',
    });
    expect(deps.promoteToSuperAdmin).toHaveBeenCalledWith('user_1');
    expect(result.admin).toEqual({
      status: 'created',
      email: 'admin@loomwork.local',
      password: 'generated-password-123456',
      passwordSource: 'generated',
    });
  });

  it('uses a configured password and does not echo it back', async () => {
    const deps = makeDeps();
    const result = await runBootstrap(deps, { ...options, adminPassword: 'configured-password-1' });

    expect(deps.generatePassword).not.toHaveBeenCalled();
    expect(deps.signUp).toHaveBeenCalledWith(
      expect.objectContaining({ password: 'configured-password-1' })
    );
    expect(result.admin).toEqual({
      status: 'created',
      email: 'admin@loomwork.local',
      passwordSource: 'configured',
    });
  });

  it('rejects a configured password shorter than 12 characters', async () => {
    const deps = makeDeps();
    await expect(runBootstrap(deps, { ...options, adminPassword: 'short' })).rejects.toThrow(/12/);
    expect(deps.signUp).not.toHaveBeenCalled();
  });

  it('leaves an existing super admin alone and prints no password', async () => {
    const deps = makeDeps({
      findSuperAdmin: vi.fn().mockResolvedValue({ id: 'existing', email: 'owner@example.com' }),
      countTenants: vi.fn().mockResolvedValue(2),
    });
    const result = await runBootstrap(deps, options);

    expect(deps.signUp).not.toHaveBeenCalled();
    expect(deps.promoteToSuperAdmin).not.toHaveBeenCalled();
    expect(result.admin).toEqual({ status: 'existing', email: 'owner@example.com' });
  });

  it('promotes an existing user with the admin email instead of signing up again', async () => {
    const deps = makeDeps({
      findUserByEmail: vi.fn().mockResolvedValue({ id: 'user_9', email: 'admin@loomwork.local', emailVerified: true }),
    });
    const result = await runBootstrap(deps, options);

    expect(deps.signUp).not.toHaveBeenCalled();
    expect(deps.promoteToSuperAdmin).toHaveBeenCalledWith('user_9');
    expect(result.admin).toEqual({ status: 'promoted', email: 'admin@loomwork.local' });
  });

  it('refuses to promote an unverified existing user with the admin email', async () => {
    const deps = makeDeps({
      findUserByEmail: vi.fn().mockResolvedValue({ id: 'user_9', email: 'admin@loomwork.local', emailVerified: false }),
    });
    await expect(runBootstrap(deps, options)).rejects.toThrow(/unverified/);
    expect(deps.promoteToSuperAdmin).not.toHaveBeenCalled();
  });

  it('creates the demo tenant owned by the super admin after the API is up', async () => {
    const calls: string[] = [];
    const deps = makeDeps({
      waitForApi: vi.fn(async () => {
        calls.push('wait');
      }),
      createTenant: vi.fn(async () => {
        calls.push('create');
        return { id: 'tenant_1', environments: [{ id: 'a' }, { id: 'b' }, { id: 'c' }] };
      }),
    });
    const result = await runBootstrap(deps, options);

    expect(calls).toEqual(['wait', 'create']);
    expect(deps.createTenant).toHaveBeenCalledWith('Demo', 'demo', 'user_1');
    expect(result.tenant).toEqual({ status: 'created', slug: 'demo', environments: 3 });
  });

  it('re-provisions the demo tenant environments when it already exists', async () => {
    const deps = makeDeps({
      findSuperAdmin: vi.fn().mockResolvedValue({ id: 'existing', email: 'owner@example.com' }),
      countTenants: vi.fn().mockResolvedValue(1),
      findTenantBySlug: vi.fn().mockResolvedValue({
        id: 'tenant_1',
        environments: [{ id: 'env_dev' }, { id: 'env_stg' }],
      }),
    });
    const result = await runBootstrap(deps, options);

    expect(deps.createTenant).not.toHaveBeenCalled();
    expect(deps.waitForApi).toHaveBeenCalled();
    expect(deps.provisionEnvironment).toHaveBeenCalledTimes(2);
    expect(deps.provisionEnvironment).toHaveBeenCalledWith('env_dev');
    expect(deps.provisionEnvironment).toHaveBeenCalledWith('env_stg');
    expect(result.tenant).toEqual({ status: 'provisioned', slug: 'demo', environments: 2 });
  });

  it('does not recreate a demo tenant when other tenants exist (it was deleted on purpose)', async () => {
    const deps = makeDeps({
      findSuperAdmin: vi.fn().mockResolvedValue({ id: 'existing', email: 'owner@example.com' }),
      countTenants: vi.fn().mockResolvedValue(3),
    });
    const result = await runBootstrap(deps, options);

    expect(deps.createTenant).not.toHaveBeenCalled();
    expect(deps.provisionEnvironment).not.toHaveBeenCalled();
    expect(result.tenant).toEqual({ status: 'skipped', slug: 'demo' });
  });

  it('skips the demo tenant when disabled', async () => {
    const deps = makeDeps();
    const result = await runBootstrap(deps, { ...options, createDemoTenant: false });

    expect(deps.waitForApi).not.toHaveBeenCalled();
    expect(deps.createTenant).not.toHaveBeenCalled();
    expect(result.tenant).toEqual({ status: 'skipped', slug: 'demo' });
  });
});

describe('waitForApi', () => {
  it('resolves once the health endpoint answers 200', async () => {
    const fetchFn = vi
      .fn()
      .mockRejectedValueOnce(new Error('ECONNREFUSED'))
      .mockResolvedValueOnce({ ok: false, status: 503 })
      .mockResolvedValueOnce({ ok: true, status: 200 });
    const sleep = vi.fn().mockResolvedValue(undefined);

    await waitForApi('http://api:3800/', { fetchFn, sleep, attempts: 5, intervalMs: 10 });

    expect(fetchFn).toHaveBeenCalledTimes(3);
    expect(fetchFn).toHaveBeenCalledWith('http://api:3800/health');
    expect(sleep).toHaveBeenCalledTimes(2);
  });

  it('gives up after the configured number of attempts', async () => {
    const fetchFn = vi.fn().mockRejectedValue(new Error('ECONNREFUSED'));
    const sleep = vi.fn().mockResolvedValue(undefined);

    await expect(
      waitForApi('http://api:3800', { fetchFn, sleep, attempts: 3, intervalMs: 10 })
    ).rejects.toThrow(/http:\/\/api:3800\/health/);
    expect(fetchFn).toHaveBeenCalledTimes(3);
  });
});

describe('generatePassword', () => {
  it('returns a long random password', () => {
    const a = generatePassword();
    const b = generatePassword();
    expect(a.length).toBeGreaterThanOrEqual(20);
    expect(a).not.toEqual(b);
    expect(a).toMatch(/^[A-Za-z0-9_-]+$/);
  });
});

describe('formatCredentialsBanner', () => {
  it('includes the URL, email and generated password', () => {
    const text = formatCredentialsBanner('http://localhost:3801', {
      status: 'created',
      email: 'admin@loomwork.local',
      password: 'pw-123456789012',
      passwordSource: 'generated',
    });
    expect(text).toContain('http://localhost:3801');
    expect(text).toContain('admin@loomwork.local');
    expect(text).toContain('pw-123456789012');
  });

  it('never prints a configured password', () => {
    const text = formatCredentialsBanner('http://localhost:3801', {
      status: 'created',
      email: 'admin@loomwork.local',
      passwordSource: 'configured',
    });
    expect(text).toContain('LOOMWORK_ADMIN_PASSWORD');
  });

  it('says the admin already exists on later runs', () => {
    const text = formatCredentialsBanner('http://localhost:3801', {
      status: 'existing',
      email: 'owner@example.com',
    });
    expect(text).toContain('owner@example.com');
    expect(text).toMatch(/already/i);
  });
});
