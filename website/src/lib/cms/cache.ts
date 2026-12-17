/**
 * The website's content cache. Every CMS read goes through `get(key, load)`:
 *
 * - a copy younger than the TTL (LOOMWORK_CACHE_TTL, 5 minutes) is served from memory;
 * - an older one is reloaded, and concurrent requests share one load;
 * - if the reload fails (the CMS is down or slow), the last good copy is served and the failure is logged;
 * - if there is no copy at all (a fresh server that has never reached the CMS), it throws CmsUnavailableError, which
 *   the middleware turns into a loud 503 error page rather than an empty site.
 *
 * `invalidate()` (the revalidation webhook) makes every entry stale without dropping it, so a publish while the CMS
 * is flaky still leaves something to serve.
 */
export class CmsUnavailableError extends Error {
  readonly key: string;
  constructor(key: string, cause: unknown) {
    const reason = cause instanceof Error ? cause.message : String(cause);
    super(`The Loomwork CMS could not be reached for "${key}" and there is no cached copy: ${reason}`);
    this.name = 'CmsUnavailableError';
    this.key = key;
    this.cause = cause;
  }
}

export interface ContentCacheOptions {
  ttlMs: number;
  now?: () => number;
  log?: (message: string) => void;
}

interface Entry {
  at: number;
  value: unknown;
  /** This entry's lifetime, when the value shortened the TTL. */
  ttl?: number;
}

/** Shorten a value's lifetime once it is loaded: `(value, ttlMs) => ms`. */
export type TtlCap<T> = (value: T, ttlMs: number) => number;

export function createContentCache({ ttlMs, now = Date.now, log = (m) => console.warn(m) }: ContentCacheOptions) {
  const entries = new Map<string, Entry>();
  const inflight = new Map<string, Promise<unknown>>();
  let generation = 0;

  async function load<T>(key: string, loader: () => Promise<T>, cap?: TtlCap<T>): Promise<T> {
    const gen = generation;
    try {
      const value = await loader();
      // a load that started before invalidate() still counts as good, but stays stale
      entries.set(key, { at: gen === generation ? now() : -Infinity, value, ...(cap && { ttl: cap(value, ttlMs) }) });
      return value;
    } catch (e) {
      const last = entries.get(key);
      if (last) {
        log(`[loomwork] CMS read "${key}" failed (${e instanceof Error ? e.message : String(e)}); serving the last good copy`);
        return last.value as T;
      }
      throw new CmsUnavailableError(key, e);
    } finally {
      inflight.delete(key);
    }
  }

  return {
    get<T>(key: string, loader: () => Promise<T>, cap?: TtlCap<T>): Promise<T> {
      const hit = entries.get(key);
      if (hit && ttlMs > 0 && now() - hit.at < (hit.ttl ?? ttlMs)) return Promise.resolve(hit.value as T);
      const running = inflight.get(key);
      if (running) return running as Promise<T>;
      const p = load(key, loader, cap);
      inflight.set(key, p);
      return p;
    },
    /** Make every entry stale (the next read reloads), keeping the values as a fallback. */
    invalidate() {
      generation++;
      for (const e of entries.values()) e.at = -Infinity;
    },
    size: () => entries.size,
  };
}

export type ContentCache = ReturnType<typeof createContentCache>;
