import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_SOURCE_URL, sourceUrl } from '@/lib/source';

describe('sourceUrl (AGPL section 13 source offer)', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('defaults to the Loomwork repository', () => {
    vi.stubEnv('NEXT_PUBLIC_LOOMWORK_SOURCE_URL', '');
    expect(sourceUrl()).toBe(DEFAULT_SOURCE_URL);
    expect(DEFAULT_SOURCE_URL).toBe('https://github.com/sirforce/loomwork');
  });

  it('uses NEXT_PUBLIC_LOOMWORK_SOURCE_URL for a modified version', () => {
    vi.stubEnv('NEXT_PUBLIC_LOOMWORK_SOURCE_URL', 'https://git.example.com/acme/loomwork-fork');
    expect(sourceUrl()).toBe('https://git.example.com/acme/loomwork-fork');
  });

  it('ignores values that are not http(s) URLs', () => {
    vi.stubEnv('NEXT_PUBLIC_LOOMWORK_SOURCE_URL', 'javascript:alert(1)');
    expect(sourceUrl()).toBe(DEFAULT_SOURCE_URL);
  });
});
