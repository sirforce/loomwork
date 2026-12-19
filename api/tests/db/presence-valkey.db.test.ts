/**
 * Spec 076: the presence store that production uses, against a real Valkey (the one of the development
 * services, `docker/docker-compose.yml`, on database 15 so that nothing of development is touched). Two store
 * objects stand for two API instances: what one publishes, the other's subscribers hear.
 *
 *   TEST_REDIS_URL=redis://host:port/15   to point somewhere else
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import { Redis } from 'ioredis';
import { ValkeyPresenceStore, type PresenceEntry, type PresenceEvent } from '../../src/modules/presence/presence.store.js';

const URL = process.env.TEST_REDIS_URL ?? `redis://localhost:${process.env.REDIS_PORT ?? '6380'}/15`;
const TTL = 30_000;
const who = (id: string) => ({ type: 'person' as const, id, name: `${id}@example.com` });
const entry = (session: string, id: string, at: number, over: Partial<PresenceEntry> = {}): PresenceEntry => ({ session, who: who(id), role: 'EDITOR', editing: false, since: at, seen: at, ...over });

describe('the Valkey presence store (database)', () => {
  let one: Redis;
  let two: Redis;
  let a: ValkeyPresenceStore;
  let b: ValkeyPresenceStore;
  let key: string;

  beforeAll(async () => {
    one = new Redis(URL, { maxRetriesPerRequest: 2, lazyConnect: true });
    two = new Redis(URL, { maxRetriesPerRequest: 2, lazyConnect: true });
    await one.connect();
    await two.connect();
    a = new ValkeyPresenceStore(one);
    b = new ValkeyPresenceStore(two);
  });
  afterAll(async () => {
    await a.close();
    await b.close();
    await one.quit();
    await two.quit();
  });
  beforeEach(async () => {
    key = `test-org-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}:PAGE:pg1`;
  });
  const cleanup = async () => {
    await one.del(`presence:${key}`, `presence-lock:${key}`);
  };

  it('keeps entries under the item\'s key for the TTL, whichever instance asks', async () => {
    const now = Date.now();
    expect((await a.beat(key, entry('s1', 'ada', now), TTL, 20)).result).toBe('ok');
    expect((await b.beat(key, entry('s2', 'grace', now + 1), TTL, 20)).result).toBe('ok');
    expect((await b.entries(key, now + 2, TTL)).map((e) => e.who.id)).toEqual(['ada', 'grace']);
    // The key itself expires, so that nothing is left when everyone is gone
    const ttl = await one.pttl(`presence:${key}`);
    expect(ttl).toBeGreaterThan(TTL);
    expect(ttl).toBeLessThanOrEqual(TTL * 2);
    // Seen long ago: gone from what is read, and removed
    expect(await a.entries(key, now + TTL + 5, TTL)).toEqual([]);
    expect(await one.hlen(`presence:${key}`)).toBe(0);
    await cleanup();
  });

  it('a session is its maker\'s, a refresh keeps when it arrived, and an item has room for so many', async () => {
    const now = Date.now();
    await a.beat(key, entry('s1', 'ada', now), TTL, 2);
    expect((await b.beat(key, entry('s1', 'grace', now), TTL, 2)).result).toBe('not_yours');
    const again = await b.beat(key, entry('s1', 'ada', now + 5000, { editing: true }), TTL, 2);
    expect(again).toMatchObject({ result: 'ok', before: { editing: false } });
    expect((await a.entries(key, now + 5000, TTL))[0]).toMatchObject({ since: now, seen: now + 5000, editing: true });
    await a.beat(key, entry('s2', 'grace', now), TTL, 2);
    expect((await a.beat(key, entry('s3', 'lin', now), TTL, 2)).result).toBe('full');
    expect(await a.leave(key, 's2', 'ada')).toBe(false);
    expect(await b.leave(key, 's2', 'grace')).toBe(true);
    expect((await a.beat(key, entry('s3', 'lin', now), TTL, 2)).result).toBe('ok');
    await cleanup();
  });

  it('the lock: first to ask holds it, only the holder renews it, anyone can take it, it expires by itself', async () => {
    const now = Date.now();
    const ada = { session: 's1', who: who('ada'), since: now };
    const grace = { session: 's2', who: who('grace'), since: now };
    expect(await a.hold(key, ada, 400)).toEqual(ada);
    // From the other instance: not theirs to get by asking, and asking does not keep it alive
    expect(await b.hold(key, grace, 60_000)).toEqual(ada);
    expect(await one.pttl(`presence-lock:${key}`)).toBeLessThanOrEqual(400);
    // The holder renews: the time is extended and who holds it since when is kept
    expect(await a.hold(key, { ...ada, since: now + 99 }, 900)).toEqual(ada);
    expect(await one.pttl(`presence-lock:${key}`)).toBeGreaterThan(400);
    expect(await b.release(key, 's2')).toBe(false);
    expect(await b.lock(key)).toEqual(ada);
    // Taken over: the previous holder is what comes back
    expect(await b.take(key, grace, 300)).toEqual(ada);
    expect(await a.lock(key)).toEqual(grace);
    expect(await a.release(key, 's1')).toBe(false);
    // It expires by itself
    await new Promise((resolve) => setTimeout(resolve, 450));
    expect(await a.lock(key)).toBeNull();
    expect(await a.take(key, ada, 300)).toBeNull();
    expect(await a.release(key, 's1')).toBe(true);
    await cleanup();
  });

  it('of many asking at the same instant, one holds the lock', async () => {
    const now = Date.now();
    const results = await Promise.all(Array.from({ length: 12 }, (_v, i) => (i % 2 ? a : b).hold(key, { session: `s${i}`, who: who(`u${i}`), since: now }, TTL)));
    expect(new Set(results.map((r) => r.session)).size).toBe(1);
    expect((await a.lock(key))!.session).toBe(results[0]!.session);
    await cleanup();
  });

  it('what one instance publishes, the other\'s subscribers hear, for that item only', async () => {
    const heardA: PresenceEvent[] = [];
    const heardB: PresenceEvent[] = [];
    const elsewhere: PresenceEvent[] = [];
    const stopA = await a.subscribe(key, (e) => heardA.push(e));
    const stopB = await b.subscribe(key, (e) => heardB.push(e));
    const stopB2 = await b.subscribe(key, () => {
      throw new Error('a broken stream');
    });
    const stopOther = await b.subscribe(`${key}-other`, (e) => elsewhere.push(e));
    await a.publish(key, { type: 'saved', version: 4, locale: 'en', saved_by: { type: 'person', name: 'ada@example.com' } });
    await b.publish(key, { type: 'state' });
    await expect.poll(() => heardA.length, { timeout: 3000 }).toBe(2);
    await expect.poll(() => heardB.length, { timeout: 3000 }).toBe(2);
    expect(heardB[0]).toEqual({ type: 'saved', version: 4, locale: 'en', saved_by: { type: 'person', name: 'ada@example.com' } });
    expect(elsewhere).toEqual([]);
    // After the last one leaves, nothing is heard, and following again works
    stopA();
    stopB();
    stopB2();
    await new Promise((resolve) => setTimeout(resolve, 100));
    await a.publish(key, { type: 'state' });
    await new Promise((resolve) => setTimeout(resolve, 150));
    expect(heardB).toHaveLength(2);
    const again: PresenceEvent[] = [];
    const stopAgain = await b.subscribe(key, (e) => again.push(e));
    await a.publish(key, { type: 'state' });
    await expect.poll(() => again.length, { timeout: 3000 }).toBe(1);
    stopAgain();
    stopOther();
    await cleanup();
  });

  it('what is stored that is not ours to read is treated as absent, not as an error', async () => {
    await one.hset(`presence:${key}`, 'junk-session', 'not json');
    await one.set(`presence-lock:${key}`, '{{{', 'PX', 5000);
    expect(await a.entries(key, Date.now(), TTL)).toEqual([]);
    expect(await a.lock(key)).toBeNull();
    // A lock that cannot be read is not renewed by anyone, and can be taken
    const mine = { session: 's1', who: who('ada'), since: Date.now() };
    await a.hold(key, mine, 5000);
    expect(await a.take(key, mine, 5000)).toBeNull();
    expect(await a.lock(key)).toEqual(mine);
    await cleanup();
  });
});
