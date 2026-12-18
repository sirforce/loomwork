/**
 * Counters for the per-visitor and per-key limits on public endpoints (forms, commerce).
 *
 * In production they live in Redis, so every API replica shares one count and a deploy does not reset it. Tests and
 * local development without Redis use the in-memory store. When Redis fails, the Redis store falls back to memory
 * for that call: an outage neither blocks visitors nor removes the limit.
 */
import { Redis } from 'ioredis';
import { loadEnv } from '../../config/env.js';
import { redisOptionsFromUrl } from '../redis/options.js';

export interface RateResult {
  ok: boolean;
  /** Seconds until the window resets (0 when ok) */
  retryAfter: number;
}

export interface RateStore {
  /** Count one hit against `key`; refused when `max` hits are already counted in the window. */
  hit(key: string, max: number, windowMs: number): Promise<RateResult>;
  /** Give one hit back (a request rejected before any useful work). */
  release(key: string): Promise<void>;
}

interface Bucket {
  count: number;
  resetAt: number;
}

export class MemoryRateStore implements RateStore {
  private buckets = new Map<string, Bucket>();
  private lastSweep = 0;

  constructor(private now: () => number = Date.now) {}

  async hit(key: string, max: number, windowMs: number): Promise<RateResult> {
    const now = this.now();
    this.sweep(now);
    const cur = this.buckets.get(key);
    if (!cur || cur.resetAt <= now) {
      this.buckets.set(key, { count: 1, resetAt: now + windowMs });
      return { ok: true, retryAfter: 0 };
    }
    if (cur.count >= max) return { ok: false, retryAfter: Math.max(1, Math.ceil((cur.resetAt - now) / 1000)) };
    cur.count += 1;
    return { ok: true, retryAfter: 0 };
  }

  async release(key: string): Promise<void> {
    const cur = this.buckets.get(key);
    if (!cur) return;
    cur.count = Math.max(0, cur.count - 1);
    if (cur.count === 0) this.buckets.delete(key);
  }

  clear(): void {
    this.buckets.clear();
    this.lastSweep = 0;
  }

  get size(): number {
    return this.buckets.size;
  }

  /** Drop expired buckets now and then so the map cannot grow without bound. */
  private sweep(now: number): void {
    if (now - this.lastSweep < 60_000) return;
    this.lastSweep = now;
    for (const [k, b] of this.buckets) if (b.resetAt <= now) this.buckets.delete(k);
  }
}

/** The one Redis command the store needs (ioredis's `eval`). */
export interface RedisEval {
  eval(script: string, numKeys: number, ...args: string[]): Promise<unknown>;
}

const PREFIX = 'lw:limit:';

// KEYS[1] counter; ARGV[1] max, ARGV[2] window in ms. Returns { allowed (1/0), ms until reset }.
const HIT = `
local n = tonumber(redis.call('GET', KEYS[1]) or '0')
if n >= tonumber(ARGV[1]) then
  local ttl = redis.call('PTTL', KEYS[1])
  if ttl < 0 then redis.call('PEXPIRE', KEYS[1], ARGV[2]); ttl = tonumber(ARGV[2]) end
  return {0, ttl}
end
n = redis.call('INCR', KEYS[1])
if n == 1 or redis.call('PTTL', KEYS[1]) < 0 then redis.call('PEXPIRE', KEYS[1], ARGV[2]) end
return {1, 0}`;

const RELEASE = `
local n = tonumber(redis.call('GET', KEYS[1]) or '0')
if n <= 1 then redis.call('DEL', KEYS[1]) else redis.call('DECR', KEYS[1]) end
return 1`;

export class RedisRateStore implements RateStore {
  constructor(
    private client: RedisEval,
    private fallback: RateStore = new MemoryRateStore(),
    private onError: (err: unknown) => void = () => {}
  ) {}

  async hit(key: string, max: number, windowMs: number): Promise<RateResult> {
    try {
      const [allowed, ttl] = (await this.client.eval(HIT, 1, PREFIX + key, String(max), String(windowMs))) as [number, number];
      return allowed === 1 ? { ok: true, retryAfter: 0 } : { ok: false, retryAfter: Math.max(1, Math.ceil(ttl / 1000)) };
    } catch (err) {
      this.onError(err);
      return this.fallback.hit(key, max, windowMs);
    }
  }

  async release(key: string): Promise<void> {
    try {
      await this.client.eval(RELEASE, 1, PREFIX + key);
    } catch (err) {
      this.onError(err);
    }
    // A hit counted in the fallback during an outage is given back there too (no-op otherwise)
    await this.fallback.release(key);
  }
}

/** Which store to use: `RATE_LIMIT_STORE` (`redis` or `memory`), else Redis in production and memory elsewhere. */
export function rateStoreKind(env: Record<string, string | undefined> = process.env): 'redis' | 'memory' {
  const v = env.RATE_LIMIT_STORE?.trim().toLowerCase();
  if (v === 'redis' || v === 'memory') return v;
  return env.NODE_ENV === 'production' ? 'redis' : 'memory';
}

let limiterClient: Redis | undefined;

/**
 * A Redis connection for limits only. Unlike the queue connection it fails fast: no offline queue, one retry and a
 * short command timeout, so a Redis outage costs a request milliseconds and the fallback takes over.
 */
export function rateLimitRedis(): Redis {
  if (!limiterClient) {
    limiterClient = new Redis({
      ...redisOptionsFromUrl(loadEnv().REDIS_URL),
      maxRetriesPerRequest: 1,
      enableOfflineQueue: false,
      commandTimeout: 500,
      connectTimeout: 2000,
    });
    limiterClient.on('error', () => {
      // Reported per command by the store; without a listener ioredis prints every reconnect attempt
    });
  }
  return limiterClient;
}

export async function closeRateLimitRedis(): Promise<void> {
  const c = limiterClient;
  limiterClient = undefined;
  if (c) await c.quit().catch(() => c.disconnect());
}

const memory = new MemoryRateStore();
let store: RateStore | undefined;

/** The process-wide store for visitor limits. */
export function rateStore(): RateStore {
  if (!store) {
    let warned = 0;
    store =
      rateStoreKind() === 'redis'
        ? new RedisRateStore(rateLimitRedis(), memory, (err) => {
            // At most one line a minute: an outage would otherwise log on every request
            if (Date.now() - warned < 60_000) return;
            warned = Date.now();
            console.warn(`[rate-limit] Redis unavailable, counting in memory: ${err instanceof Error ? err.message : String(err)}`);
          })
        : memory;
  }
  return store;
}

/** Test helper: forget every in-memory count and re-read the configuration. */
export function resetRateStore(): void {
  memory.clear();
  store = undefined;
}

/** Test helper: number of in-memory buckets. */
export function memoryBucketCount(): number {
  return memory.size;
}
