/**
 * Who has an item open, and who is editing it (spec 076 §2 and §3).
 *
 * A soft lock: it tells editors to wait, and the API does not refuse a save from someone who does not hold it.
 * What protects text is `base_version` (versions/stale.ts).
 */
import { z } from 'zod';
import { ApiError } from '../../shared/errors/api-error.js';
import { redis } from '../../shared/redis/index.js';
import type { Actor } from '../../shared/actor/index.js';
import { requireContent } from '../content/by-id.js';
import type { ContentType } from '@prisma/client';
import { onContentSaved, type VersionedKind } from '../versions/stale.js';
import { MemoryPresenceStore, ValkeyPresenceStore, type PresenceEvent, type PresenceLock, type PresenceStore, type PresenceWho } from './presence.store.js';

export const HEARTBEAT_SECONDS = 10;
export const TTL_SECONDS = 30;
export const MAX_SESSIONS_PER_ITEM = 20;
const TTL_MS = TTL_SECONDS * 1000;

export const sessionSchema = z.string().regex(/^[A-Za-z0-9_-]{8,64}$/, 'A session is 8 to 64 letters, digits, "-" or "_"');
export const heartbeatSchema = z.object({ session: sessionSchema, editing: z.boolean().default(false) }).strict();
export const takeOverSchema = z.object({ session: sessionSchema }).strict();

/** Which store: `PRESENCE_STORE` (`redis` or `memory`), else Valkey in production and memory elsewhere */
export function presenceStoreKind(env: Record<string, string | undefined> = process.env): 'redis' | 'memory' {
  const v = env.PRESENCE_STORE?.trim().toLowerCase();
  if (v === 'redis' || v === 'memory') return v;
  return env.NODE_ENV === 'production' ? 'redis' : 'memory';
}

let clock: () => number = Date.now;
/** For tests: time that can be moved forward */
export function setPresenceClock(next: (() => number) | null): void {
  clock = next ?? Date.now;
}

let store: PresenceStore | null = null;
export function presenceStore(): PresenceStore {
  store ??= presenceStoreKind() === 'redis' ? new ValkeyPresenceStore(redis) : new MemoryPresenceStore(() => clock());
  return store;
}
/** For tests: another store, or the default again */
export function setPresenceStore(next: PresenceStore | null): void {
  store = next;
}

const unavailable = () => new ApiError({ status: 503, code: 'PRESENCE_UNAVAILABLE', message: 'Who else is here cannot be shown just now. Editing still works, and a save is still checked against newer versions.' });

/** A store call, with any failure of the store turned into the one answer clients are told to expect */
async function reach<T>(work: () => Promise<T>): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([
      work(),
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => reject(new Error('presence store timed out')), 2000);
      }),
    ]);
  } catch (error) {
    if (error instanceof ApiError) throw error;
    throw unavailable();
  } finally {
    clearTimeout(timer);
  }
}

export function whoOf(actor: Actor): PresenceWho {
  if (actor.type === 'admin_user') return { type: 'person', id: actor.id, name: actor.email };
  if (actor.type === 'api_key') return { type: 'api_key', id: actor.id, name: actor.label ?? 'An API key' };
  return { type: 'system', id: actor.id, name: 'Loomwork' };
}
const roleOf = (actor: Actor): string => (actor.type === 'admin_user' ? (actor.super_admin ? 'SUPER' : actor.role) : 'KEY');
/** Editors and above (and a bare key, which is the environment's Admin) may hold the lock */
const mayEdit = (actor: Actor): boolean => actor.type !== 'admin_user' || actor.super_admin === true || actor.role !== 'VIEWER';

export const presenceKey = (organizationId: string, type: ContentType, contentId: string): string => `${organizationId}:${type}:${contentId}`;
const shown = (who: PresenceWho) => ({ type: who.type, id: who.type === 'person' ? who.id : undefined, name: who.name });

export class PresenceService {
  /** The item, in the caller's environment or not at all */
  private async key(organizationId: string, type: ContentType, contentId: string): Promise<string> {
    const item = await requireContent(organizationId, type, contentId);
    return presenceKey(organizationId, type, item.id);
  }

  private async view(key: string, mine: string | null, actorId: string) {
    const s = presenceStore();
    const [entries, lock] = await Promise.all([s.entries(key, clock(), TTL_MS), s.lock(key)]);
    // A lock whose session is gone is nobody's (it would expire by itself a moment later)
    const held = lock && entries.some((e) => e.session === lock.session) ? lock : null;
    return {
      present: entries.map((e) => ({ who: shown(e.who), you: e.session === mine && e.who.id === actorId, editing: e.editing && held?.session === e.session, since: new Date(e.since).toISOString() })),
      lock: held ? { who: shown(held.who), you: held.session === mine && held.who.id === actorId, since: new Date(held.since).toISOString() } : null,
      heartbeat_seconds: HEARTBEAT_SECONDS,
      ttl_seconds: TTL_SECONDS,
    };
  }

  async state(organizationId: string, type: ContentType, contentId: string, actor: Actor, session: string | null) {
    const key = await this.key(organizationId, type, contentId);
    return reach(() => this.view(key, session, whoOf(actor).id));
  }

  async heartbeat(organizationId: string, type: ContentType, contentId: string, actor: Actor, input: z.infer<typeof heartbeatSchema>) {
    const key = await this.key(organizationId, type, contentId);
    const who = whoOf(actor);
    return reach(async () => {
      const s = presenceStore();
      const now = clock();
      const editing = input.editing && mayEdit(actor);
      const { result, before } = await s.beat(key, { session: input.session, who, role: roleOf(actor), editing, since: now, seen: now }, TTL_MS, MAX_SESSIONS_PER_ITEM);
      if (result === 'not_yours') throw ApiError.forbidden('This session belongs to someone else');
      if (result === 'full') throw new ApiError({ status: 429, code: 'PRESENCE_FULL', message: `An item shows at most ${MAX_SESSIONS_PER_ITEM} people at once` });
      const lockBefore = await s.lock(key);
      let lockAfter: PresenceLock | null = lockBefore;
      if (editing) lockAfter = await s.hold(key, { session: input.session, who, since: now }, TTL_MS);
      else if (lockBefore?.session === input.session && (await s.release(key, input.session))) lockAfter = null;
      // A session seen with another role than before: the streams opened with the old one end
      if (before && before.role !== roleOf(actor)) await s.publish(key, { type: 'closed', session: input.session, reason: 'role' });
      if (!before || before.editing !== editing || lockBefore?.session !== lockAfter?.session) await s.publish(key, { type: 'state' });
      return this.view(key, input.session, who.id);
    });
  }

  async leave(organizationId: string, type: ContentType, contentId: string, actor: Actor, session: string): Promise<void> {
    const key = await this.key(organizationId, type, contentId);
    await reach(async () => {
      const s = presenceStore();
      if (!(await s.leave(key, session, whoOf(actor).id))) return;
      await s.release(key, session);
      await s.publish(key, { type: 'closed', session, reason: 'left' });
      await s.publish(key, { type: 'state' });
    });
  }

  /** The lock moves to the caller's session. Answers with the state and who held it before. */
  async takeOver(organizationId: string, type: ContentType, contentId: string, actor: Actor, session: string) {
    const key = await this.key(organizationId, type, contentId);
    const who = whoOf(actor);
    return reach(async () => {
      const s = presenceStore();
      const now = clock();
      const { result } = await s.beat(key, { session, who, role: roleOf(actor), editing: true, since: now, seen: now }, TTL_MS, MAX_SESSIONS_PER_ITEM);
      if (result === 'not_yours') throw ApiError.forbidden('This session belongs to someone else');
      if (result === 'full') throw new ApiError({ status: 429, code: 'PRESENCE_FULL', message: `An item shows at most ${MAX_SESSIONS_PER_ITEM} people at once` });
      const before = await s.take(key, { session, who, since: now }, TTL_MS);
      const from = before && before.session !== session ? before : null;
      if (from) await s.publish(key, { type: 'lock', by: who, from: from.who, from_session: from.session });
      await s.publish(key, { type: 'state' });
      return { state: await this.view(key, session, who.id), from: from ? shown(from.who) : null };
    });
  }

  /**
   * Follows an item for a session that is present. Calls `send` for each event; ends (calling `end`) when the
   * session leaves, expires or is seen with another role. Returns the function that stops it.
   */
  async follow(
    organizationId: string,
    type: ContentType,
    contentId: string,
    actor: Actor,
    session: string,
    send: (event: string, data: unknown) => void,
    end: (reason: string) => void
  ): Promise<() => void> {
    const key = await this.key(organizationId, type, contentId);
    const who = whoOf(actor);
    const role = roleOf(actor);
    const alive = async (): Promise<boolean> => (await presenceStore().entries(key, clock(), TTL_MS)).some((e) => e.session === session && e.who.id === who.id && e.role === role);
    if (!(await reach(alive))) throw ApiError.forbidden('Send a heartbeat for this session first');

    let stopped = false;
    let unsubscribe: (() => void) | null = null;
    const timers: { check?: NodeJS.Timeout } = {};
    const stop = () => {
      if (stopped) return;
      stopped = true;
      clearInterval(timers.check);
      unsubscribe?.();
    };
    const finish = (reason: string) => {
      if (stopped) return;
      stop();
      end(reason);
    };
    let sent = '';
    /** The state, to this stream, when it is not what it was sent last */
    const state = () => {
      this.view(key, session, who.id).then(
        (view) => {
          const text = JSON.stringify(view);
          if (stopped || text === sent) return;
          sent = text;
          send('state', view);
        },
        () => finish('unavailable')
      );
    };
    const onEvent = (event: PresenceEvent) => {
      if (stopped) return;
      if (event.type === 'state') return state();
      if (event.type === 'saved') return send('saved', { version: event.version, locale: event.locale, saved_by: event.saved_by });
      if (event.type === 'lock') return send('lock', { by: shown(event.by), from: event.from ? shown(event.from) : null, you_lost_it: event.from_session === session });
      if (event.session === session) finish(event.reason);
    };
    unsubscribe = await reach(() => presenceStore().subscribe(key, onEvent));
    state();
    // A session that stopped sending heartbeats (its person was removed, its tab was closed) is gone
    timers.check = setInterval(() => {
      alive().then(
        (ok) => {
          if (!ok) finish('expired');
          else state();
        },
        () => finish('unavailable')
      );
    }, 5000);
    timers.check.unref();
    return stop;
  }
}

export const presenceService = new PresenceService();

// An item's open editors are told when it is saved, by anyone, through any route that reports its saves
const KIND: Record<VersionedKind, ContentType> = { page: 'PAGE', post: 'POST', collection_item: 'COLLECTION_ITEM' };
onContentSaved((saved) => {
  const key = presenceKey(saved.organizationId, KIND[saved.kind], saved.id);
  void presenceStore()
    .publish(key, { type: 'saved', version: saved.version, locale: saved.locale, saved_by: saved.saved_by })
    .catch(() => undefined);
});
