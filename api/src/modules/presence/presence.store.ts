/**
 * Where presence lives (spec 076 §2). Entries expire by themselves; changes are published so that every API
 * instance can tell its own streams. Two stores with one contract: Valkey (production; shared between
 * instances) and memory (one process: development and tests).
 */
import type { Redis } from 'ioredis';

export interface PresenceWho {
  type: 'person' | 'api_key' | 'system';
  /** The actor's id: a person's user id, a key's id. Who a session belongs to. */
  id: string;
  name: string;
}

export interface PresenceEntry {
  session: string;
  who: PresenceWho;
  /** The role the session was last seen with (a change ends its streams) */
  role: string;
  editing: boolean;
  since: number;
  seen: number;
}

export interface PresenceLock {
  session: string;
  who: PresenceWho;
  since: number;
}

export type PresenceEvent =
  | { type: 'state' }
  | { type: 'saved'; version: number; /** Of content; the content model has none */ locale?: string; saved_by: { type: string; name: string } | null }
  | { type: 'lock'; by: PresenceWho; from: PresenceWho | null; from_session: string | null }
  | { type: 'closed'; session: string; reason: 'role' | 'left' };

export interface PresenceStore {
  /** Add or refresh an entry. `not_yours`: the session is someone else's. `full`: the item has its fill. */
  beat(key: string, entry: PresenceEntry, ttlMs: number, max: number): Promise<{ result: 'ok' | 'full' | 'not_yours'; before: PresenceEntry | null }>;
  /** Live entries, oldest first */
  entries(key: string, now: number, ttlMs: number): Promise<PresenceEntry[]>;
  leave(key: string, session: string, actorId: string): Promise<boolean>;
  lock(key: string): Promise<PresenceLock | null>;
  /** Takes the lock when free, renews it when this session holds it. Answers with the holder afterwards. */
  hold(key: string, lock: PresenceLock, ttlMs: number): Promise<PresenceLock>;
  /** Gives the lock to this session whoever held it. Answers with the previous holder. */
  take(key: string, lock: PresenceLock, ttlMs: number): Promise<PresenceLock | null>;
  /** Lets go of the lock if this session holds it */
  release(key: string, session: string): Promise<boolean>;
  publish(key: string, event: PresenceEvent): Promise<void>;
  subscribe(key: string, listener: (event: PresenceEvent) => void): Promise<() => void>;
}

// ---------------------------------------------------------------------------------------------------------------

export class MemoryPresenceStore implements PresenceStore {
  private readonly items = new Map<string, Map<string, PresenceEntry>>();
  private readonly locks = new Map<string, { lock: PresenceLock; until: number }>();
  private readonly listeners = new Map<string, Set<(event: PresenceEvent) => void>>();
  constructor(private readonly now: () => number = Date.now) {}

  private live(key: string, ttlMs: number): Map<string, PresenceEntry> {
    const map = this.items.get(key) ?? new Map<string, PresenceEntry>();
    for (const [session, entry] of map) if (entry.seen <= this.now() - ttlMs) map.delete(session);
    if (map.size) this.items.set(key, map);
    else this.items.delete(key);
    return map;
  }

  beat(key: string, entry: PresenceEntry, ttlMs: number, max: number) {
    const map = this.live(key, ttlMs);
    const before = map.get(entry.session) ?? null;
    if (before && before.who.id !== entry.who.id) return Promise.resolve({ result: 'not_yours' as const, before });
    if (!before && map.size >= max) return Promise.resolve({ result: 'full' as const, before });
    map.set(entry.session, { ...entry, since: before?.since ?? entry.since });
    this.items.set(key, map);
    return Promise.resolve({ result: 'ok' as const, before });
  }

  entries(key: string, _now: number, ttlMs: number) {
    return Promise.resolve([...this.live(key, ttlMs).values()].sort((a, b) => a.since - b.since));
  }

  leave(key: string, session: string, actorId: string) {
    const map = this.items.get(key);
    const entry = map?.get(session);
    if (!map || !entry || entry.who.id !== actorId) return Promise.resolve(false);
    map.delete(session);
    return Promise.resolve(true);
  }

  private held(key: string): PresenceLock | null {
    const found = this.locks.get(key);
    if (found && found.until > this.now()) return found.lock;
    this.locks.delete(key);
    return null;
  }

  lock(key: string) {
    return Promise.resolve(this.held(key));
  }

  hold(key: string, lock: PresenceLock, ttlMs: number) {
    const current = this.held(key);
    if (current && current.session !== lock.session) return Promise.resolve(current);
    const mine = current ?? lock;
    this.locks.set(key, { lock: mine, until: this.now() + ttlMs });
    return Promise.resolve(mine);
  }

  take(key: string, lock: PresenceLock, ttlMs: number) {
    const before = this.held(key);
    this.locks.set(key, { lock, until: this.now() + ttlMs });
    return Promise.resolve(before);
  }

  release(key: string, session: string) {
    if (this.held(key)?.session !== session) return Promise.resolve(false);
    this.locks.delete(key);
    return Promise.resolve(true);
  }

  publish(key: string, event: PresenceEvent) {
    for (const listener of [...(this.listeners.get(key) ?? [])]) {
      try {
        listener(event);
      } catch {
        // One stream's trouble is not another's
      }
    }
    return Promise.resolve();
  }

  subscribe(key: string, listener: (event: PresenceEvent) => void) {
    const set = this.listeners.get(key) ?? new Set();
    set.add(listener);
    this.listeners.set(key, set);
    return Promise.resolve(() => {
      set.delete(listener);
      if (!set.size) this.listeners.delete(key);
    });
  }
}

// ---------------------------------------------------------------------------------------------------------------

const parse = <T>(raw: string | null | undefined): T | null => {
  if (!raw) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
};

/** Take when free, renew when mine; the holder afterwards either way */
const HOLD = `
local v = redis.call('GET', KEYS[1])
if not v then
  redis.call('SET', KEYS[1], ARGV[1], 'PX', ARGV[2])
  return ARGV[1]
end
local ok, cur = pcall(cjson.decode, v)
if ok and cur['session'] == ARGV[3] then redis.call('PEXPIRE', KEYS[1], ARGV[2]) end
return v`;

const RELEASE = `
local v = redis.call('GET', KEYS[1])
if not v then return 0 end
local ok, cur = pcall(cjson.decode, v)
if ok and cur['session'] == ARGV[1] then return redis.call('DEL', KEYS[1]) end
return 0`;

export class ValkeyPresenceStore implements PresenceStore {
  private subscriber: Redis | null = null;
  private readonly listeners = new Map<string, Set<(event: PresenceEvent) => void>>();

  constructor(private readonly redis: Redis) {}

  private static item = (key: string) => `presence:${key}`;
  private static lockKey = (key: string) => `presence-lock:${key}`;

  async beat(key: string, entry: PresenceEntry, ttlMs: number, max: number) {
    const hash = ValkeyPresenceStore.item(key);
    const before = parse<PresenceEntry>(await this.redis.hget(hash, entry.session));
    const alive = before && before.seen > entry.seen - ttlMs ? before : null;
    if (alive && alive.who.id !== entry.who.id) return { result: 'not_yours' as const, before: alive };
    if (!alive && (await this.entries(key, entry.seen, ttlMs)).length >= max) return { result: 'full' as const, before: null };
    await this.redis.multi().hset(hash, entry.session, JSON.stringify({ ...entry, since: alive?.since ?? entry.since })).pexpire(hash, ttlMs * 2).exec();
    return { result: 'ok' as const, before: alive };
  }

  async entries(key: string, now: number, ttlMs: number) {
    const hash = ValkeyPresenceStore.item(key);
    const all = await this.redis.hgetall(hash);
    const live: PresenceEntry[] = [];
    const gone: string[] = [];
    for (const [session, raw] of Object.entries(all)) {
      const entry = parse<PresenceEntry>(raw);
      if (entry && entry.seen > now - ttlMs) live.push(entry);
      else gone.push(session);
    }
    if (gone.length) await this.redis.hdel(hash, ...gone);
    return live.sort((a, b) => a.since - b.since);
  }

  async leave(key: string, session: string, actorId: string) {
    const hash = ValkeyPresenceStore.item(key);
    const entry = parse<PresenceEntry>(await this.redis.hget(hash, session));
    if (!entry || entry.who.id !== actorId) return false;
    await this.redis.hdel(hash, session);
    return true;
  }

  async lock(key: string) {
    return parse<PresenceLock>(await this.redis.get(ValkeyPresenceStore.lockKey(key)));
  }

  async hold(key: string, lock: PresenceLock, ttlMs: number) {
    const raw = (await this.redis.eval(HOLD, 1, ValkeyPresenceStore.lockKey(key), JSON.stringify(lock), String(ttlMs), lock.session)) as string;
    return parse<PresenceLock>(raw) ?? lock;
  }

  async take(key: string, lock: PresenceLock, ttlMs: number) {
    const before = await this.redis.set(ValkeyPresenceStore.lockKey(key), JSON.stringify(lock), 'PX', ttlMs, 'GET');
    return parse<PresenceLock>(before);
  }

  async release(key: string, session: string) {
    return (await this.redis.eval(RELEASE, 1, ValkeyPresenceStore.lockKey(key), session)) === 1;
  }

  async publish(key: string, event: PresenceEvent) {
    await this.redis.publish(ValkeyPresenceStore.item(key), JSON.stringify(event));
  }

  /** One extra connection for all subscriptions of this process (a connection that subscribes can do nothing else) */
  private connection(): Redis {
    if (this.subscriber) return this.subscriber;
    const sub = this.redis.duplicate();
    sub.on('error', () => undefined);
    sub.on('message', (channel: string, raw: string) => {
      const event = parse<PresenceEvent>(raw);
      if (!event) return;
      for (const listener of [...(this.listeners.get(channel) ?? [])]) {
        try {
          listener(event);
        } catch {
          // One stream's trouble is not another's
        }
      }
    });
    this.subscriber = sub;
    return sub;
  }

  /** The subscribing of each channel, so that everyone who follows it waits for the same one */
  private readonly subscribing = new Map<string, Promise<unknown>>();

  async subscribe(key: string, listener: (event: PresenceEvent) => void) {
    const channel = ValkeyPresenceStore.item(key);
    const set = this.listeners.get(channel) ?? new Set();
    set.add(listener);
    this.listeners.set(channel, set);
    const leave = () => {
      set.delete(listener);
      if (set.size) return;
      this.listeners.delete(channel);
      this.subscribing.delete(channel);
      void this.subscriber?.unsubscribe(channel).catch(() => undefined);
    };
    try {
      let pending = this.subscribing.get(channel);
      if (!pending) {
        pending = this.connection().subscribe(channel);
        this.subscribing.set(channel, pending);
      }
      await pending;
    } catch (error) {
      // Not subscribed: nobody is left listening for what will not come, and the next one tries afresh
      this.subscribing.delete(channel);
      leave();
      throw error;
    }
    return leave;
  }

  async close(): Promise<void> {
    const sub = this.subscriber;
    this.subscriber = null;
    this.listeners.clear();
    if (sub) await sub.quit().catch(() => undefined);
  }
}
