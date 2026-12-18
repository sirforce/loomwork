import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { Redis } from 'ioredis';
import { RedisRateStore } from '../../src/shared/rate-limit/store.js';

/**
 * The limit scripts against a real Redis (the docker compose Valkey on port 6380; TEST_REDIS_URL to point
 * elsewhere). Uses database 15 and only keys under a random prefix, which it deletes afterwards.
 */
const url = process.env.TEST_REDIS_URL || 'redis://localhost:6380/15';
const run = `t${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;

describe('RedisRateStore (real Redis)', () => {
  let client: Redis;
  let store: RedisRateStore;
  let failures = 0;

  beforeAll(async () => {
    client = new Redis(url, { maxRetriesPerRequest: 1, enableOfflineQueue: true, connectTimeout: 3000 });
    store = new RedisRateStore(client, undefined, () => failures++);
    await client.ping();
  });

  afterAll(async () => {
    const keys = await client.keys(`lw:limit:${run}:*`);
    if (keys.length) await client.del(...keys);
    await client.quit();
  });

  it('allows max hits, refuses the next with the seconds left, and expires', async () => {
    const key = `${run}:a`;
    expect(await store.hit(key, 2, 1500)).toEqual({ ok: true, retryAfter: 0 });
    expect(await store.hit(key, 2, 1500)).toEqual({ ok: true, retryAfter: 0 });
    const refused = await store.hit(key, 2, 1500);
    expect(refused.ok).toBe(false);
    expect(refused.retryAfter).toBeGreaterThanOrEqual(1);
    expect(refused.retryAfter).toBeLessThanOrEqual(2);
    expect(await client.pttl(`lw:limit:${key}`)).toBeGreaterThan(0);
    await new Promise((r) => setTimeout(r, 1700));
    expect((await store.hit(key, 2, 1500)).ok).toBe(true);
    expect(failures).toBe(0);
  });

  it('release gives a hit back and removes an empty counter', async () => {
    const key = `${run}:b`;
    await store.hit(key, 1, 60_000);
    expect((await store.hit(key, 1, 60_000)).ok).toBe(false);
    await store.release(key);
    expect(await client.exists(`lw:limit:${key}`)).toBe(0);
    expect((await store.hit(key, 1, 60_000)).ok).toBe(true);
  });

  it('two stores on the same Redis share one count (two API replicas)', async () => {
    const other = new RedisRateStore(client);
    const key = `${run}:c`;
    expect((await store.hit(key, 2, 60_000)).ok).toBe(true);
    expect((await other.hit(key, 2, 60_000)).ok).toBe(true);
    expect((await store.hit(key, 2, 60_000)).ok).toBe(false);
    expect((await other.hit(key, 2, 60_000)).ok).toBe(false);
  });

  it('a counter left without an expiry gets one (never a permanent block)', async () => {
    const key = `${run}:d`;
    await client.set(`lw:limit:${key}`, '5');
    expect((await store.hit(key, 5, 2000)).ok).toBe(false);
    const ttl = await client.pttl(`lw:limit:${key}`);
    expect(ttl).toBeGreaterThan(0);
    expect(ttl).toBeLessThanOrEqual(2000);
  });
});
