import { afterEach, describe, expect, it, vi } from 'vitest';

const load = async () => (await import('../../next.config')).default;

describe('next.config images', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  it('optimises images by default (production media is publicly reachable)', async () => {
    vi.stubEnv('LOOMWORK_IMAGES_UNOPTIMIZED', '');
    expect((await load()).images?.unoptimized).toBeFalsy();
  });

  it('serves media directly when LOOMWORK_IMAGES_UNOPTIMIZED=true (media the server cannot reach, e.g. a local stack)', async () => {
    vi.stubEnv('LOOMWORK_IMAGES_UNOPTIMIZED', 'true');
    expect((await load()).images?.unoptimized).toBe(true);
  });
});
