/**
 * Spec 076 §2 and §3: who has an item open, the soft edit lock, taking over, and the event stream.
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach } from 'vitest';
import type { AddressInfo } from 'node:net';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../../src/app.js';
import { prisma } from '../../src/shared/database/client.js';
import { getAuditWriter } from '../../src/shared/audit/writer.js';
import { setPresenceClock, setPresenceStore } from '../../src/modules/presence/presence.service.js';
import { MemoryPresenceStore, type PresenceStore } from '../../src/modules/presence/presence.store.js';
import { createAccessFixture, type AccessFixture, type PersonName } from './fixtures.js';

describe('presence and the edit lock (database)', () => {
  let app: FastifyInstance;
  let origin: string;
  let fx: AccessFixture;
  let key: Record<string, string>;
  let org: string;
  let pageId: string;
  let base: string;
  /** Moves the store's clock forward, so that sessions and locks expire without waiting */
  let skew = 0;
  const S = { ada: 'session-ada-0001', grace: 'session-grace-01', vi: 'session-viewer-1', key: 'session-key-0001' };
  type Method = 'GET' | 'POST' | 'DELETE' | 'PATCH';
  const call = (method: Method, url: string, headers: Record<string, string> | null, payload?: unknown) =>
    app.inject({ method, url, ...(headers && { headers }), ...(payload !== undefined && { payload: payload as object }) });
  const as = (who: PersonName) => fx.as(who, 'aDev')!;
  const beat = (who: Record<string, string>, session: string, editing = false) => call('POST', `${base}/`, who, { session, editing });
  const names = (state: { present: Array<{ who: { name: string } }> }) => state.present.map((p) => p.who.name);

  /** A stream, read event by event */
  async function follow(headers: Record<string, string>, session: string) {
    const controller = new AbortController();
    const res = await fetch(`${origin}${base}/stream/?session=${session}`, { headers, signal: controller.signal });
    const events: Array<{ event: string; data: Record<string, unknown> }> = [];
    let ended = false;
    const done = (async () => {
      if (!res.ok || !res.body) return;
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      try {
        for (;;) {
          const { value, done: finished } = await reader.read();
          if (finished) break;
          buffer += decoder.decode(value, { stream: true });
          let cut: number;
          while ((cut = buffer.indexOf('\n\n')) !== -1) {
            const block = buffer.slice(0, cut);
            buffer = buffer.slice(cut + 2);
            const event = /^event: (.+)$/m.exec(block)?.[1];
            const data = /^data: (.+)$/m.exec(block)?.[1];
            if (event && data) events.push({ event, data: JSON.parse(data) as Record<string, unknown> });
          }
        }
      } catch {
        // aborted
      }
      ended = true;
    })();
    const until = async (test: () => boolean, ms = 8000) => {
      const end = Date.now() + ms;
      while (!test() && Date.now() < end) await new Promise((r) => setTimeout(r, 25));
      return test();
    };
    return { status: res.status, body: res.ok ? null : await res.json(), events, until, of: (name: string) => events.filter((e) => e.event === name), isEnded: () => ended, close: async () => { controller.abort(); await done; } };
  }

  beforeAll(async () => {
    app = await buildApp({ logger: false });
    await app.listen({ port: 0, host: '127.0.0.1' });
    origin = `http://127.0.0.1:${(app.server.address() as AddressInfo).port}`;
  });
  afterAll(async () => app.close());
  beforeEach(async () => {
    skew = 0;
    setPresenceClock(() => Date.now() + skew);
    setPresenceStore(new MemoryPresenceStore(() => Date.now() + skew));
    fx = await createAccessFixture();
    key = fx.bearer(fx.env.aDev.write);
    org = fx.env.aDev.id;
    await call('POST', '/v2/pages/', key, { page_type: null, slug: 'about', status: 'published', fields: { title: 'About', body: 'First' } });
    pageId = (await prisma.page.findFirstOrThrow({ where: { organizationId: org, slug: 'about' } })).id;
    base = `/v2/content/page/${pageId}/presence`;
  });
  afterEach(() => {
    setPresenceStore(null);
    setPresenceClock(null);
  });

  it('a heartbeat makes a session present; the state names people and marks the caller', async () => {
    const first = await beat(as('aEditor'), S.ada);
    expect(first.statusCode, first.body).toBe(200);
    expect(first.json().data).toMatchObject({ present: [{ who: { type: 'person', id: fx.people.aEditor.id, name: fx.people.aEditor.email }, you: true, editing: false }], lock: null, heartbeat_seconds: 10, ttl_seconds: 30 });
    await beat(as('aViewer'), S.vi);
    const seen = (await call('GET', `${base}/?session=${S.vi}`, as('aViewer'))).json().data;
    expect(names(seen)).toEqual([fx.people.aEditor.email, fx.people.aViewer.email]);
    expect(seen.present.map((p: { you: boolean }) => p.you)).toEqual([false, true]);
    // Nobody's session id is in what anyone reads
    expect(JSON.stringify(seen)).not.toContain('session-');
    // A key with no person is present as the key
    expect((await beat(key, S.key)).json().data.present[2]).toMatchObject({ who: { type: 'api_key' }, you: true });
    // Leaving
    expect((await call('DELETE', `${base}/?session=${S.ada}`, as('aEditor'))).json()).toEqual({ left: true });
    expect(names((await call('GET', `${base}/`, key)).json().data)).not.toContain(fx.people.aEditor.email);
  });

  it('a session expires thirty seconds after its last heartbeat', async () => {
    await beat(as('aEditor'), S.ada, true);
    skew = 29_000;
    expect((await call('GET', `${base}/`, key)).json().data).toMatchObject({ present: [{ editing: true }], lock: { who: { name: fx.people.aEditor.email } } });
    skew = 31_000;
    expect((await call('GET', `${base}/`, key)).json().data).toMatchObject({ present: [], lock: null });
  });

  it('the first editor holds the lock; others do not get it by asking; it expires with the heartbeat', async () => {
    expect((await beat(as('aEditor'), S.ada, true)).json().data.lock).toMatchObject({ who: { name: fx.people.aEditor.email }, you: true });
    const second = (await beat(as('aAdmin'), S.grace, true)).json().data;
    expect(second.lock).toMatchObject({ who: { name: fx.people.aEditor.email }, you: false });
    expect(second.present.map((p: { editing: boolean }) => p.editing)).toEqual([true, false]);
    // The holder renews it; when they stop, it goes to who asks next
    skew = 20_000;
    await beat(as('aEditor'), S.ada, true);
    skew = 45_000;
    expect((await call('GET', `${base}/`, key)).json().data.lock).toMatchObject({ who: { name: fx.people.aEditor.email } });
    skew = 80_000;
    expect((await beat(as('aAdmin'), S.grace, true)).json().data.lock).toMatchObject({ who: { name: fx.people.aAdmin.email }, you: true });
    // Saying one is no longer editing lets go of it
    expect((await beat(as('aAdmin'), S.grace, false)).json().data.lock).toBeNull();
  });

  it('a Viewer is present and cannot hold the lock or take it over', async () => {
    const res = (await beat(as('aViewer'), S.vi, true)).json().data;
    expect(res).toMatchObject({ present: [{ editing: false }], lock: null });
    await beat(as('aEditor'), S.ada, true);
    const refused = await call('POST', `${base}/take-over/`, as('aViewer'), { session: S.vi });
    expect(refused.statusCode).toBe(403);
    expect((await call('GET', `${base}/`, key)).json().data.lock.who.name).toBe(fx.people.aEditor.email);
  });

  it('take over: the lock moves, the one who had it is told, and it is in the audit log', async () => {
    await beat(as('aEditor'), S.ada, true);
    const stream = await follow(as('aEditor'), S.ada);
    expect(stream.status).toBe(200);
    await stream.until(() => stream.of('state').length > 0);
    const taken = await call('POST', `${base}/take-over/`, as('aAdmin'), { session: S.grace });
    expect(taken.statusCode, taken.body).toBe(200);
    expect(taken.json().data.lock).toMatchObject({ who: { name: fx.people.aAdmin.email }, you: true });
    expect(await stream.until(() => stream.of('lock').length > 0)).toBe(true);
    expect(stream.of('lock')[0]!.data).toMatchObject({ by: { name: fx.people.aAdmin.email }, from: { name: fx.people.aEditor.email }, you_lost_it: true });
    // The previous holder's next heartbeat does not take it back
    expect((await beat(as('aEditor'), S.ada, true)).json().data.lock).toMatchObject({ who: { name: fx.people.aAdmin.email }, you: false });
    await stream.close();
    await getAuditWriter().flush();
    const events = await prisma.auditEvent.findMany({ where: { organizationId: org, path: { contains: '/presence' } } });
    // The take-over, once; not the heartbeats
    expect(events.map((e) => e.action)).toEqual(['content.lock.taken_over']);
    expect(events[0]).toMatchObject({ actorLabel: fx.people.aAdmin.email, resourceType: 'page', resourceId: pageId, outcome: 'success' });
    expect(events[0]!.metadata).toMatchObject({ taken_from: fx.people.aEditor.email });
    expect(JSON.stringify(events[0])).not.toContain(S.grace);
  });

  it('a session is its maker\'s: nobody else can beat it, follow it or end it', async () => {
    await beat(as('aEditor'), S.ada, true);
    expect((await beat(as('aAdmin'), S.ada, true)).statusCode).toBe(403);
    expect((await call('POST', `${base}/take-over/`, as('aAdmin'), { session: S.ada })).statusCode).toBe(403);
    expect((await follow(as('aAdmin'), S.ada)).status).toBe(403);
    await call('DELETE', `${base}/?session=${S.ada}`, as('aAdmin'));
    expect((await call('GET', `${base}/`, key)).json().data.lock.who.name).toBe(fx.people.aEditor.email);
    // A stream needs a session that is present
    expect((await follow(as('aAdmin'), 'never-sent-a-beat')).status).toBe(403);
  });

  it('checks what it is sent', async () => {
    for (const bad of [{}, { session: 'short' }, { session: 'has spaces in it' }, { session: 'x'.repeat(65) }, { session: S.ada, editing: 'yes' }, { session: S.ada, extra: 1 }, { session: '../../other:page:1' }]) {
      expect((await call('POST', `${base}/`, key, bad)).statusCode, JSON.stringify(bad)).toBe(422);
    }
    expect((await call('DELETE', `${base}/`, key)).statusCode).toBe(422);
    expect((await call('GET', `${base}/stream/`, key)).statusCode).toBe(422);
    expect((await call('GET', `${base}/?session=bad session`, key)).statusCode).toBe(422);
    expect((await call('POST', `/v2/content/widget/${pageId}/presence/`, key, { session: S.key })).statusCode).toBe(400);
    expect((await call('POST', '/v2/content/page/nope/presence/', key, { session: S.key })).statusCode).toBe(404);
  });

  it('an item shows at most twenty sessions', async () => {
    for (let i = 0; i < 20; i++) expect((await beat(key, `session-number-${String(i).padStart(2, '0')}`)).statusCode).toBe(200);
    const full = await beat(key, 'session-number-20');
    expect(full.statusCode).toBe(429);
    expect(full.json().code).toBe('PRESENCE_FULL');
    // Those present go on
    expect((await beat(key, 'session-number-00')).statusCode).toBe(200);
  });

  it('who may: Viewers and above of this environment; nobody from another; a read key never', async () => {
    const cases: Array<[string, Method, string, object | undefined, Record<string, number>]> = [
      ['heartbeat', 'POST', '/', { session: 'session-{who}-x' }, { superAdmin: 200, aOwner: 200, aAdmin: 200, aEditor: 200, aViewer: 200, bOwner: 403, demoVisitor: 200, key: 200 }],
      ['state', 'GET', '/', undefined, { superAdmin: 200, aOwner: 200, aAdmin: 200, aEditor: 200, aViewer: 200, bOwner: 403, demoVisitor: 200, key: 200 }],
      ['take over', 'POST', '/take-over/', { session: 'session-{who}-x' }, { superAdmin: 200, aOwner: 200, aAdmin: 200, aEditor: 200, aViewer: 403, bOwner: 403, demoVisitor: 403, key: 200 }],
      ['leave', 'DELETE', '/?session=session-{who}-x', undefined, { superAdmin: 200, aOwner: 200, aAdmin: 200, aEditor: 200, aViewer: 200, bOwner: 403, demoVisitor: 200, key: 200 }],
    ];
    for (const [what, method, path, body, expected] of cases) {
      for (const [who, status] of Object.entries(expected)) {
        const headers = who === 'key' ? key : (fx.as(who as PersonName, 'aDev') ?? fx.replay(who as PersonName, 'bDev', 'aDev'));
        const fill = (text: string) => text.replaceAll('{who}', who.toLowerCase());
        expect((await call(method, `${base}${fill(path)}`, headers, body ? JSON.parse(fill(JSON.stringify(body))) : undefined)).statusCode, `${who}: ${what}`).toBe(status);
      }
    }
    for (const [method, path, body] of [['POST', '/', { session: S.key }], ['GET', '/', undefined], ['GET', `/stream/?session=${S.key}`, undefined], ['POST', '/take-over/', { session: S.key }], ['DELETE', `/?session=${S.key}`, undefined]] as const) {
      expect((await call(method, `${base}${path}`, null, body)).statusCode, `no key: ${method} ${path}`).toBe(401);
      expect((await call(method, `${base}${path}`, fx.bearer(fx.env.aDev.read), body)).statusCode, `read key: ${method} ${path}`).toBe(403);
    }
  });

  it('an item of another environment is not found, on every route; presence is per environment', async () => {
    await beat(as('aEditor'), S.ada, true);
    for (const other of [fx.bearer(fx.env.bDev.write), fx.bearer(fx.env.aProd.write), fx.as('aAdmin', 'aProd')!]) {
      expect((await call('POST', `${base}/`, other, { session: 'session-other-01' })).statusCode).toBe(404);
      expect((await call('GET', `${base}/`, other)).statusCode).toBe(404);
      expect((await call('POST', `${base}/take-over/`, other, { session: 'session-other-01' })).statusCode).toBe(404);
      expect((await call('DELETE', `${base}/?session=${S.ada}`, other)).statusCode).toBe(404);
      expect((await follow(other, S.ada)).status).toBe(404);
    }
    expect((await call('GET', `${base}/`, key)).json().data).toMatchObject({ present: [{ who: { name: fx.people.aEditor.email } }], lock: { who: { name: fx.people.aEditor.email } } });
  });

  describe('the stream', () => {
    it('sends the state on connect and after every change, and a save by anyone', async () => {
      await beat(as('aEditor'), S.ada, true);
      const stream = await follow(as('aEditor'), S.ada);
      expect(await stream.until(() => stream.of('state').length === 1)).toBe(true);
      expect(stream.of('state')[0]!.data).toMatchObject({ present: [{ you: true, editing: true }], lock: { you: true } });
      await beat(as('aViewer'), S.vi);
      expect(await stream.until(() => stream.of('state').some((e) => (e.data.present as unknown[]).length === 2))).toBe(true);
      // Someone saves the page, through the ordinary route
      const saved = await call('PATCH', '/v2/pages/*/about/', as('aAdmin'), { fields: { body: 'Second' }, base_version: 1 });
      expect(saved.statusCode).toBe(202);
      expect(await stream.until(() => stream.of('saved').length === 1)).toBe(true);
      expect(stream.of('saved')[0]!.data).toEqual({ version: 2, locale: 'en', saved_by: { type: 'person', name: fx.people.aAdmin.email } });
      // No text of the page travels on the stream
      expect(JSON.stringify(stream.events)).not.toContain('Second');
      await call('DELETE', `${base}/?session=${S.vi}`, as('aViewer'));
      expect(await stream.until(() => (stream.of('state').at(-1)!.data.present as unknown[]).length === 1)).toBe(true);
      await stream.close();
    });

    it('ends when the session leaves', async () => {
      await beat(as('aEditor'), S.ada);
      const stream = await follow(as('aEditor'), S.ada);
      await stream.until(() => stream.of('state').length > 0);
      await call('DELETE', `${base}/?session=${S.ada}`, as('aEditor'));
      expect(await stream.until(() => stream.isEnded())).toBe(true);
      expect(stream.of('closed').at(-1)!.data).toEqual({ reason: 'left' });
    });

    it('ends when the heartbeats stop (a removed member sends none: the Admin UI refuses them)', async () => {
      await beat(as('aEditor'), S.ada, true);
      const stream = await follow(as('aEditor'), S.ada);
      await stream.until(() => stream.of('state').length > 0);
      skew = 31_000;
      expect(await stream.until(() => stream.isEnded(), 9000)).toBe(true);
      expect(stream.of('closed').at(-1)!.data).toEqual({ reason: 'expired' });
      // And the lock is free for the next editor
      expect((await beat(as('aAdmin'), S.grace, true)).json().data.lock).toMatchObject({ you: true });
    }, 20_000);

    it('ends when the person\'s role changes: the stream was opened with what they could do then', async () => {
      await beat(as('aEditor'), S.ada, true);
      const stream = await follow(as('aEditor'), S.ada);
      await stream.until(() => stream.of('state').length > 0);
      // The same person, now a Viewer here (the Admin UI signs the role they hold at each request)
      const demoted = fx.asRole('aEditor', 'aDev', 'VIEWER');
      const next = await beat(demoted, S.ada, true);
      expect(next.statusCode).toBe(200);
      expect(await stream.until(() => stream.isEnded())).toBe(true);
      expect(stream.of('closed').at(-1)!.data).toEqual({ reason: 'role' });
      // As a Viewer they hold no lock, and a stream opened now is theirs as a Viewer
      expect(next.json().data).toMatchObject({ lock: null, present: [{ editing: false }] });
      const again = await follow(demoted, S.ada);
      expect(again.status).toBe(200);
      // The old signature opens nothing for this session any more
      expect((await follow(as('aEditor'), S.ada)).status).toBe(403);
      await again.close();
    });

    it('a session has at most five streams', async () => {
      await beat(key, S.key);
      const streams = [];
      for (let i = 0; i < 5; i++) streams.push(await follow(key, S.key));
      expect(streams.map((s) => s.status)).toEqual([200, 200, 200, 200, 200]);
      expect((await follow(key, S.key)).status).toBe(429);
      await streams[0]!.close();
      await new Promise((r) => setTimeout(r, 100));
      const sixth = await follow(key, S.key);
      expect(sixth.status).toBe(200);
      for (const s of [...streams.slice(1), sixth]) await s.close();
    });
  });

  it('when presence cannot be reached: 503, and editing and its protection go on', async () => {
    const down = new Proxy({} as PresenceStore, { get: () => () => Promise.reject(new Error('ECONNREFUSED')) });
    setPresenceStore(down);
    for (const [method, path, body] of [['POST', '/', { session: S.key }], ['GET', '/', undefined], ['POST', '/take-over/', { session: S.key }], ['DELETE', `/?session=${S.key}`, undefined], ['GET', `/stream/?session=${S.key}`, undefined]] as const) {
      const res = await call(method, `${base}${path}`, key, body);
      expect(res.statusCode, `${method} ${path}`).toBe(503);
      expect(res.json().code).toBe('PRESENCE_UNAVAILABLE');
    }
    expect((await call('PATCH', '/v2/pages/*/about/', key, { fields: { body: 'Second' }, base_version: 1 })).statusCode).toBe(202);
    expect((await call('PATCH', '/v2/pages/*/about/', key, { fields: { body: 'Late' }, base_version: 1 })).statusCode).toBe(409);
  });

  it('works on posts and collection items too, each item on its own', async () => {
    await prisma.author.create({ data: { organizationId: org, slug: 'ada', firstName: 'Ada', lastName: 'L', email: 'ada@example.com' } });
    await call('POST', '/v2/posts/', key, { slug: 'hello', title: 'Hello', body: 'First', status: 'draft', author: 'ada' });
    const post = await prisma.post.findFirstOrThrow({ where: { organizationId: org, slug: 'hello' } });
    expect((await call('POST', `/v2/content/post/${post.id}/presence/`, as('aEditor'), { session: S.ada, editing: true })).json().data.lock).toMatchObject({ you: true });
    // The page knows nothing of it
    expect((await call('GET', `${base}/`, key)).json().data).toMatchObject({ present: [], lock: null });
    // A page id is not a post
    expect((await call('POST', `/v2/content/post/${pageId}/presence/`, key, { session: S.key })).statusCode).toBe(404);
  });
});
