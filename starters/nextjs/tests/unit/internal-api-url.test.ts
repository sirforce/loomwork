import { afterEach, describe, expect, it, vi } from 'vitest';

/** LOOMWORK_API_INTERNAL_URL: server-to-server calls use the private address; a build without it uses the public one. */
describe('config.apiUrl', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });
  const load = async () => (await import('../../src/lib/config')).config.apiUrl;

  it('prefers the internal address when one is set', async () => {
    vi.stubEnv('LOOMWORK_API_URL', 'https://api.example.test');
    vi.stubEnv('LOOMWORK_API_INTERNAL_URL', 'http://api.internal:3800');
    expect(await load()).toBe('http://api.internal:3800');
  });

  it('uses the public address without one (and when it is blank)', async () => {
    vi.stubEnv('LOOMWORK_API_URL', 'https://api.example.test');
    vi.stubEnv('LOOMWORK_API_INTERNAL_URL', '');
    expect(await load()).toBe('https://api.example.test');
  });

  it('falls back to the local default', async () => {
    vi.stubEnv('LOOMWORK_API_URL', '');
    vi.stubEnv('LOOMWORK_API_INTERNAL_URL', '');
    expect(await load()).toBe('http://localhost:3960');
  });
});
