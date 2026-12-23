/** Spec 076: the pure parts of stale-draft protection and of presence (the in-memory store's contract). */
import { describe, it, expect, vi } from 'vitest';
import { baseFor, baseVersionSchema, guarded, savedByView, versionView } from '../../../src/modules/versions/stale.js';
import { MemoryPresenceStore, type PresenceEntry, type PresenceEvent } from '../../../src/modules/presence/presence.store.js';
import { heartbeatSchema, mayEdit, presenceKey, presenceStoreKind, sessionSchema, whoOf } from '../../../src/modules/presence/presence.service.js';
import { Prisma } from '@prisma/client';
import { maskPresence } from '../../../src/shared/privacy/mask.js';

describe('the base of a save', () => {
  it('is one number, or one per locale', () => {
    expect(baseFor(undefined, 'en')).toBeUndefined();
    expect(baseFor(4, 'de')).toBe(4);
    expect(baseFor(0, 'en')).toBe(0);
    expect(baseFor({ en: 4, de: 2 }, 'de')).toBe(2);
    expect(baseFor({ en: 4 }, 'de')).toBeUndefined();
    // A locale named like something every object has is still only what was sent
    expect(baseFor({ en: 4 }, 'constructor')).toBeUndefined();
    expect(baseFor(JSON.parse('{"__proto__": 3}') as Record<string, number>, 'toString')).toBeUndefined();
  });

  it('is checked as input', () => {
    for (const good of [0, 1, 999, { en: 1 }, { en: 1, 'pt-BR': 0 }, {}]) expect(baseVersionSchema.safeParse(good).success, JSON.stringify(good)).toBe(true);
    for (const bad of [-1, 1.5, '3', null, true, [1], { en: '1' }, { en: -1 }, 1e9, { ['x'.repeat(40)]: 1 }]) expect(baseVersionSchema.safeParse(bad).success, JSON.stringify(bad)).toBe(false);
  });

  it('who saved is shown by name, and a key never by its id', () => {
    expect(savedByView({ type: 'admin_user', id: 'usr_1', email: 'ada@example.com' })).toEqual({ type: 'person', name: 'ada@example.com' });
    expect(savedByView({ type: 'api_key', id: 'tok_secret_id', label: 'CI' })).toEqual({ type: 'api_key', name: 'CI' });
    expect(JSON.stringify(savedByView({ type: 'api_key', id: 'tok_secret_id' }))).not.toContain('tok_secret_id');
    expect(savedByView({ type: 'system', id: 'system' })).toEqual({ type: 'system', name: 'Loomwork' });
    for (const none of [null, undefined, 'ada', 7, {}, { type: 5 }, { type: 'visitor', id: 'v' }]) expect(savedByView(none)).toBeNull();
    expect(versionView(null)).toEqual({ version: 0, version_saved_at: null, version_saved_by: null });
    expect(versionView({ versionNumber: 3, createdAt: new Date('2026-12-19T10:00:00Z'), savedBy: null })).toEqual({ version: 3, version_saved_at: '2026-12-19T10:00:00.000Z', version_saved_by: null });
  });

  it('a save that lost the race for a version number is run again; any other failure is not', async () => {
    const lost = new Prisma.PrismaClientKnownRequestError('Unique constraint failed', { code: 'P2002', clientVersion: 'x', meta: { target: ['pageId', 'locale', 'versionNumber'] } });
    const save = vi.fn().mockRejectedValueOnce(lost).mockRejectedValueOnce(lost).mockResolvedValue('saved');
    expect(await guarded(save)).toBe('saved');
    expect(save).toHaveBeenCalledTimes(3);
    // Another unique constraint (a slug) is not this
    const slug = new Prisma.PrismaClientKnownRequestError('Unique constraint failed', { code: 'P2002', clientVersion: 'x', meta: { target: ['slug', 'organizationId'] } });
    const other = vi.fn().mockRejectedValue(slug);
    await expect(guarded(other)).rejects.toBe(slug);
    expect(other).toHaveBeenCalledTimes(1);
    // It gives up, in the end
    const always = vi.fn().mockRejectedValue(lost);
    await expect(guarded(always)).rejects.toBe(lost);
    expect(always).toHaveBeenCalledTimes(12);
  });
});

describe('presence: names and input', () => {
  it('a key holds the environment, the kind and the item', () => {
    expect(presenceKey('org_1', 'PAGE', 'pg_1')).toBe('org_1:PAGE:pg_1');
    expect(presenceKey('org_2', 'PAGE', 'pg_1')).not.toBe(presenceKey('org_1', 'PAGE', 'pg_1'));
    expect(presenceKey('org_1', 'POST', 'pg_1')).not.toBe(presenceKey('org_1', 'PAGE', 'pg_1'));
  });

  it('sessions are plain names, so they cannot reach into another key', () => {
    for (const good of ['abcdefgh', 'A1_b-2c3', 'x'.repeat(64)]) expect(sessionSchema.safeParse(good).success, good).toBe(true);
    for (const bad of ['short', 'x'.repeat(65), 'has space', 'a:b:c:d:e', '../../x/y', 'abc\ndefgh', 'ünïcödé-x', '', 12345678, null]) expect(sessionSchema.safeParse(bad).success, String(bad)).toBe(false);
    expect(heartbeatSchema.parse({ session: 'abcdefgh' })).toEqual({ session: 'abcdefgh', editing: false });
    expect(heartbeatSchema.safeParse({ session: 'abcdefgh', role: 'OWNER' }).success).toBe(false);
  });

  it('the store is Valkey in production and memory elsewhere, unless told', () => {
    expect(presenceStoreKind({ NODE_ENV: 'production' })).toBe('redis');
    expect(presenceStoreKind({ NODE_ENV: 'test' })).toBe('memory');
    expect(presenceStoreKind({})).toBe('memory');
    expect(presenceStoreKind({ NODE_ENV: 'production', PRESENCE_STORE: 'memory' })).toBe('memory');
    expect(presenceStoreKind({ PRESENCE_STORE: ' Redis ' })).toBe('redis');
    expect(presenceStoreKind({ NODE_ENV: 'production', PRESENCE_STORE: 'nonsense' })).toBe('redis');
  });

  it('who someone is, as others see them', () => {
    expect(whoOf({ type: 'admin_user', id: 'usr_1', email: 'ada@example.com', role: 'EDITOR' })).toEqual({ type: 'person', id: 'usr_1', name: 'ada@example.com' });
    expect(whoOf({ type: 'api_key', id: 'tok_1' })).toEqual({ type: 'api_key', id: 'tok_1', name: 'An API key' });
  });
});

describe('presence on the content model (spec 079 §6)', () => {
  const person = (role: 'VIEWER' | 'EDITOR' | 'ADMIN' | 'OWNER', superAdmin = false) => ({ type: 'admin_user' as const, id: 'usr_1', email: 'ada@example.com', role, ...(superAdmin && { super_admin: true }) });

  it('has keys of its own beside those of content', () => {
    expect(presenceKey('org_1', 'PAGE_TYPE', 'abc')).toBe('org_1:PAGE_TYPE:abc');
    expect(new Set([presenceKey('o', 'PAGE', 'x'), presenceKey('o', 'PAGE_TYPE', 'x'), presenceKey('o', 'COLLECTION', 'x'), presenceKey('o', 'COLLECTION_ITEM', 'x'), presenceKey('o', 'COMPONENT', 'x')]).size).toBe(5);
  });

  it('the lock is for who may change the thing: Editors for content, Admins for the model', () => {
    for (const type of ['PAGE', 'POST', 'COLLECTION_ITEM'] as const) expect(['VIEWER', 'EDITOR', 'ADMIN', 'OWNER'].map((r) => mayEdit(person(r as 'VIEWER'), type))).toEqual([false, true, true, true]);
    for (const type of ['PAGE_TYPE', 'COLLECTION', 'COMPONENT'] as const) {
      expect(['VIEWER', 'EDITOR', 'ADMIN', 'OWNER'].map((r) => mayEdit(person(r as 'VIEWER'), type))).toEqual([false, false, true, true]);
      expect(mayEdit(person('VIEWER', true), type)).toBe(true);
      expect(mayEdit({ type: 'api_key', id: 'tok_1' }, type)).toBe(true);
    }
  });

  it('masked for the demo visitor: names of people, in the state and in every event; nothing else', () => {
    const who = { type: 'person', id: 'usr_1', name: 'ada@example.com' };
    const state = { present: [{ who, you: false, editing: true, since: '2026-12-23T10:00:00.000Z' }], lock: { who, you: false, since: '2026-12-23T10:00:00.000Z' }, heartbeat_seconds: 10, ttl_seconds: 30 };
    const masked = maskPresence({ data: state });
    expect(JSON.stringify(masked)).not.toContain('ada@');
    expect(masked.data).toEqual({ ...state, present: [{ ...state.present[0], who: { ...who, name: 'a•••@e•••.com' } }], lock: { ...state.lock, who: { ...who, name: 'a•••@e•••.com' } } });
    expect(maskPresence({ by: who, from: null, you_lost_it: true })).toEqual({ by: { ...who, name: 'a•••@e•••.com' }, from: null, you_lost_it: true });
    expect(maskPresence({ version: 3, saved_by: { type: 'api_key', name: 'Ada Lovelace CI' } })).toEqual({ version: 3, saved_by: { type: 'api_key', name: 'A••• L••• C•••' } });
    expect(maskPresence({ reason: 'left' })).toEqual({ reason: 'left' });
    expect(maskPresence(null)).toBeNull();
  });
});

describe('the in-memory presence store', () => {
  const TTL = 30_000;
  const who = (id: string) => ({ type: 'person' as const, id, name: `${id}@example.com` });
  const entry = (session: string, id: string, at: number, over: Partial<PresenceEntry> = {}): PresenceEntry => ({ session, who: who(id), role: 'EDITOR', editing: false, since: at, seen: at, ...over });
  const make = () => {
    const clock = { now: 1_000_000 };
    return { clock, store: new MemoryPresenceStore(() => clock.now) };
  };

  it('keeps an entry for the TTL after it was last seen, and remembers when it arrived', async () => {
    const { clock, store } = make();
    expect((await store.beat('k', entry('s1', 'ada', clock.now), TTL, 20)).result).toBe('ok');
    clock.now += 20_000;
    await store.beat('k', entry('s1', 'ada', clock.now), TTL, 20);
    clock.now += 20_000;
    const live = await store.entries('k', clock.now, TTL);
    expect(live).toHaveLength(1);
    expect(live[0]!.since).toBe(1_000_000);
    clock.now += 10_001;
    expect(await store.entries('k', clock.now, TTL)).toEqual([]);
  });

  it('a session is its maker\'s, and an item has room for so many', async () => {
    const { clock, store } = make();
    await store.beat('k', entry('s1', 'ada', clock.now), TTL, 2);
    expect((await store.beat('k', entry('s1', 'grace', clock.now), TTL, 2)).result).toBe('not_yours');
    await store.beat('k', entry('s2', 'grace', clock.now), TTL, 2);
    expect((await store.beat('k', entry('s3', 'lin', clock.now), TTL, 2)).result).toBe('full');
    // Other items have their own room
    expect((await store.beat('other', entry('s3', 'lin', clock.now), TTL, 2)).result).toBe('ok');
    expect(await store.leave('k', 's1', 'grace')).toBe(false);
    expect(await store.leave('k', 's1', 'ada')).toBe(true);
    expect((await store.beat('k', entry('s3', 'lin', clock.now), TTL, 2)).result).toBe('ok');
  });

  it('the lock: first to ask holds it, only the holder renews it, anyone can take it, it expires', async () => {
    const { clock, store } = make();
    const a = { session: 's1', who: who('ada'), since: clock.now };
    const b = { session: 's2', who: who('grace'), since: clock.now };
    expect(await store.hold('k', a, TTL)).toEqual(a);
    expect(await store.hold('k', b, TTL)).toEqual(a);
    clock.now += 25_000;
    // The other asking does not keep it alive; the holder asking does
    await store.hold('k', b, TTL);
    clock.now += 6_000;
    expect(await store.lock('k')).toBeNull();
    expect(await store.hold('k', b, TTL)).toEqual(b);
    expect(await store.take('k', a, TTL)).toEqual(b);
    expect(await store.lock('k')).toEqual(a);
    expect(await store.release('k', 's2')).toBe(false);
    expect(await store.release('k', 's1')).toBe(true);
    expect(await store.take('k', b, TTL)).toBeNull();
  });

  it('publishes to the subscribers of that key only, and one that throws does not stop the rest', async () => {
    const { store } = make();
    const seen: string[] = [];
    const event: PresenceEvent = { type: 'state' };
    await store.subscribe('k', () => {
      throw new Error('broken stream');
    });
    const stop = await store.subscribe('k', () => seen.push('k'));
    await store.subscribe('other', () => seen.push('other'));
    await store.publish('k', event);
    expect(seen).toEqual(['k']);
    stop();
    await store.publish('k', event);
    expect(seen).toEqual(['k']);
  });
});
