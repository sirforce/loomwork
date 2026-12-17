/**
 * A small in-memory stale-while-revalidate cache for API responses.
 *
 * Fresh entries are served as they are; stale ones are served while a refresh
 * runs in the background; `purge()` (called by the revalidation webhook) drops
 * everything so the next request fetches new content. Per server instance: on
 * serverless hosts each instance has its own copy, which the TTL keeps short-lived.
 *
 * `maxAge` caps one entry's whole life (fresh and stale-serving together), in milliseconds from when it is
 * fetched: the site settings live no longer than their `banners_next_change_at` (spec 061), so a scheduled
 * banner starts and ends on time and a copy past its next change is never served.
 */
/** How long a value may be kept at most (ms from `now`); `Infinity` for no cap. */
export type MaxAge<T> = (value: T, now: number) => number;

interface Entry<T> {
  value: T;
  fresh: number;
  stale: number;
  refreshing?: Promise<T>;
}

export class SwrCache {
  private entries = new Map<string, Entry<unknown>>();
  private inflight = new Map<string, Promise<unknown>>();
  private generation = 0;

  constructor(
    private ttlMs = 60_000,
    private staleMs = 60 * 60_000,
    private maxEntries = 500
  ) {}

  async get<T>(key: string, load: () => Promise<T>, now = Date.now(), maxAge?: MaxAge<T>): Promise<T> {
    const hit = this.entries.get(key) as Entry<T> | undefined;
    if (hit && now < hit.fresh) return hit.value;
    if (hit && now < hit.stale) {
      if (!hit.refreshing) {
        hit.refreshing = this.load(key, load, now, maxAge).catch(() => hit.value);
        hit.refreshing.finally(() => (hit.refreshing = undefined));
      }
      return hit.value;
    }
    return this.load(key, load, now, maxAge);
  }

  private load<T>(key: string, load: () => Promise<T>, now: number, maxAge?: MaxAge<T>): Promise<T> {
    const running = this.inflight.get(key) as Promise<T> | undefined;
    if (running) return running;
    const gen = this.generation;
    const p = load()
      .then((value) => {
        // Don't store results that started before a purge.
        if (gen === this.generation) this.set(key, value, now, maxAge);
        return value;
      })
      .finally(() => this.inflight.delete(key));
    this.inflight.set(key, p);
    return p;
  }

  set<T>(key: string, value: T, now = Date.now(), maxAge?: MaxAge<T>) {
    if (this.entries.size >= this.maxEntries) {
      const oldest = this.entries.keys().next().value;
      if (oldest !== undefined) this.entries.delete(oldest);
    }
    this.entries.delete(key);
    const cap = maxAge ? maxAge(value, now) : Infinity;
    this.entries.set(key, { value, fresh: now + Math.min(this.ttlMs, cap), stale: now + Math.min(this.ttlMs + this.staleMs, cap) });
  }

  purge() {
    this.generation++;
    this.entries.clear();
    this.inflight.clear();
  }

  get size() {
    return this.entries.size;
  }
}
