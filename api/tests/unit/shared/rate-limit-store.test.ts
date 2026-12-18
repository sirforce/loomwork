import { describe, it, expect, vi } from 'vitest';
import { MemoryRateStore, RedisRateStore, type RedisEval } from '../../../src/shared/rate-limit/store.js';

describe('MemoryRateStore', () => {
  it('allows up to max in a window, then refuses with the seconds left', async () => {
    let now = 1_000_000;
    const s = new MemoryRateStore(() => now);
    expect(await s.hit('k', 2, 60_000)).toEqual({ ok: true, retryAfter: 0 });
    expect(await s.hit('k', 2, 60_000)).toEqual({ ok: true, retryAfter: 0 });
    now += 15_000;
    expect(await s.hit('k', 2, 60_000)).toEqual({ ok: false, retryAfter: 45 });
    now += 45_000;
    expect((await s.hit('k', 2, 60_000)).ok).toBe(true);
  });

  it('release gives one hit back', async () => {
    const s = new MemoryRateStore();
    await s.hit('k', 1, 60_000);
    expect((await s.hit('k', 1, 60_000)).ok).toBe(false);
    await s.release('k');
    expect((await s.hit('k', 1, 60_000)).ok).toBe(true);
  });

  it('keeps keys apart and can be cleared', async () => {
    const s = new MemoryRateStore();
    await s.hit('a', 1, 60_000);
    expect((await s.hit('b', 1, 60_000)).ok).toBe(true);
    s.clear();
    expect((await s.hit('a', 1, 60_000)).ok).toBe(true);
  });
});

describe('RedisRateStore', () => {
  it('counts in Redis under its prefix and maps the script result', async () => {
    const evalFn = vi.fn<RedisEval['eval']>().mockResolvedValueOnce([1, 0]).mockResolvedValueOnce([0, 4200]);
    const s = new RedisRateStore({ eval: evalFn }, new MemoryRateStore());
    expect(await s.hit('v:contact:203.0.113.9', 5, 600_000)).toEqual({ ok: true, retryAfter: 0 });
    expect(await s.hit('v:contact:203.0.113.9', 5, 600_000)).toEqual({ ok: false, retryAfter: 5 });
    const [, numKeys, key, max, windowMs] = evalFn.mock.calls[0]!;
    expect([numKeys, key, max, windowMs]).toEqual([1, 'lw:limit:v:contact:203.0.113.9', '5', '600000']);
  });

  it('falls back to the memory store when Redis fails, so a Redis outage neither blocks nor unlimits', async () => {
    const evalFn = vi.fn<RedisEval['eval']>().mockRejectedValue(new Error('ECONNREFUSED'));
    const onError = vi.fn();
    const s = new RedisRateStore({ eval: evalFn }, new MemoryRateStore(), onError);
    expect((await s.hit('k', 1, 60_000)).ok).toBe(true);
    expect((await s.hit('k', 1, 60_000)).ok).toBe(false);
    await s.release('k');
    expect((await s.hit('k', 1, 60_000)).ok).toBe(true);
    expect(onError).toHaveBeenCalled();
  });
});
