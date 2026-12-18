import { describe, expect, it, vi } from 'vitest';
import { CmsUnavailableError, createContentCache } from '../../src/lib/cms/cache';

describe('content cache', () => {
  const clock = () => {
    let t = 1_000_000;
    return { now: () => t, advance: (ms: number) => (t += ms) };
  };

  it('memoises a load for the TTL, then loads again', async () => {
    const c = clock();
    const cache = createContentCache({ ttlMs: 300_000, now: c.now, log: () => {} });
    const load = vi.fn().mockResolvedValueOnce('a').mockResolvedValueOnce('b');
    expect(await cache.get('k', load)).toBe('a');
    expect(await cache.get('k', load)).toBe('a');
    c.advance(300_001);
    expect(await cache.get('k', load)).toBe('b');
    expect(load).toHaveBeenCalledTimes(2);
  });

  it('lets a value shorten its own lifetime (site settings: the next banner change, spec 061)', async () => {
    const c = clock();
    const cache = createContentCache({ ttlMs: 300_000, now: c.now, log: () => {} });
    const load = vi.fn().mockResolvedValueOnce('a').mockResolvedValueOnce('b');
    const cap = (_v: string, ttl: number) => Math.min(ttl, 10_000);
    expect(await cache.get('k', load, cap)).toBe('a');
    c.advance(9_000);
    expect(await cache.get('k', load, cap)).toBe('a');
    c.advance(1_001);
    expect(await cache.get('k', load, cap)).toBe('b');
  });

  it('shares one in-flight load between concurrent requests', async () => {
    const cache = createContentCache({ ttlMs: 1000, log: () => {} });
    let resolve!: (v: string) => void;
    const load = vi.fn(() => new Promise<string>((r) => (resolve = r)));
    const a = cache.get('k', load);
    const b = cache.get('k', load);
    resolve('x');
    expect(await a).toBe('x');
    expect(await b).toBe('x');
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('serves the last good copy when the CMS fails after the TTL', async () => {
    const c = clock();
    const log = vi.fn();
    const cache = createContentCache({ ttlMs: 1000, now: c.now, log });
    await cache.get('k', async () => 'good');
    c.advance(5000);
    expect(await cache.get('k', async () => Promise.reject(new Error('ECONNREFUSED')))).toBe('good');
    expect(log).toHaveBeenCalledWith(expect.stringContaining('serving the last good copy'));
  });

  it('fails loudly when there is no copy at all', async () => {
    const cache = createContentCache({ ttlMs: 1000, log: () => {} });
    const err = await cache.get('page:home', async () => Promise.reject(new Error('ECONNREFUSED'))).catch((e) => e);
    expect(err).toBeInstanceOf(CmsUnavailableError);
    expect(err.message).toMatch(/page:home/);
    expect(err.message).toMatch(/ECONNREFUSED/);
  });

  it('invalidate() forces fresh loads but keeps the last good copy as a fallback', async () => {
    const cache = createContentCache({ ttlMs: 300_000, log: () => {} });
    await cache.get('k', async () => 'old');
    cache.invalidate();
    expect(await cache.get('k', async () => 'new')).toBe('new');
    cache.invalidate();
    expect(await cache.get('k', async () => Promise.reject(new Error('down')))).toBe('new');
  });

  it('a TTL of 0 never caches but still falls back', async () => {
    const cache = createContentCache({ ttlMs: 0, log: () => {} });
    expect(await cache.get('k', async () => 1)).toBe(1);
    expect(await cache.get('k', async () => 2)).toBe(2);
    expect(await cache.get('k', async () => Promise.reject(new Error('x')))).toBe(2);
  });

  it('evicts the least-recently-used entry when maxEntries is exceeded', async () => {
    const cache = createContentCache({ ttlMs: 300_000, maxEntries: 2, log: () => {} });
    await cache.get('a', async () => 'A');
    await cache.get('b', async () => 'B');
    await cache.get('c', async () => 'C');
    const loadA = vi.fn().mockResolvedValue('A2');
    expect(await cache.get('a', loadA)).toBe('A2');
    expect(loadA).toHaveBeenCalledTimes(1);
    expect(await cache.get('c', async () => 'C2')).toBe('C');
  });

  it('keeps null misses on a short TTL so attacker-chosen keys do not fill the cache forever', async () => {
    const c = clock();
    const cache = createContentCache({ ttlMs: 300_000, missTtlMs: 1_000, now: c.now, log: () => {} });
    const load = vi.fn().mockResolvedValue(null);
    expect(await cache.get('miss', load)).toBe(null);
    expect(await cache.get('miss', load)).toBe(null);
    expect(load).toHaveBeenCalledTimes(1);
    c.advance(1_001);
    expect(await cache.get('miss', load)).toBe(null);
    expect(load).toHaveBeenCalledTimes(2);
  });
});
