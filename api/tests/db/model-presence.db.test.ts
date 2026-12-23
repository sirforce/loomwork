/**
 * Spec 079 §6 (with spec 076 §2 and §3): who has a page type, a collection or a component open, the soft edit
 * lock on it, taking over, and the event stream. The same presence as on content items, with other item types.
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

type Headers = Record<string, string>;
type Method = 'GET' | 'POST' | 'DELETE' | 'PATCH';
const text = (key: string) => ({ key, type: 'short_text' });
const SECRET = 'S3CRET-VALUE-4411';

describe('presence and the edit lock on the content model (database)', () => {
  let app: FastifyInstance;
  let origin: string;
  let fx: AccessFixture;
  let key: Headers;
  let org: string;
  let typeId: string;
  let collectionId: string;
  let componentId: string;
  /** The keys the store was asked about */
  let asked: Set<string>;
  /** Moves the store's clock forward, so that sessions and locks expire without waiting */
  let skew = 0;
  const S = { ada: 'session-ada-0001', grace: 'session-grace-01', vi: 'session-viewer-1', ed: 'session-editor-1', key: 'session-key-0001' };
  const call = (method: Method, url: string, headers: Headers | null, payload?: unknown) =>
    app.inject({ method, url, ...(headers && { headers }), ...(payload !== undefined && { payload: payload as object }) });
  const as = (who: PersonName) => fx.as(who, 'aDev')!;
  const email = (who: PersonName) => fx.people[who].email;
  const beat = (base: string, who: Headers, session: string, editing = false) => call('POST', `${base}/`, who, { session, editing });
  const names = (state: { present: Array<{ who: { name: string } }> }) => state.present.map((p) => p.who.name);

  /** The three kinds: where their presence is, and what the audit log calls them */
  const KINDS = [
    { name: 'page type', audit: 'page_type', type: 'PAGE_TYPE', base: () => `/v2/admin/page-types/${typeId}/presence`, id: () => typeId, named: () => typeId },
    { name: 'collection', audit: 'collection', type: 'COLLECTION', base: () => `/v2/admin/collections/${collectionId}/presence`, id: () => collectionId, named: () => collectionId },
    { name: 'component', audit: 'component', type: 'COMPONENT', base: () => '/v2/admin/components/hero/presence', id: () => componentId, named: () => 'hero' },
  ] as const;

  /** A stream, read event by event */
  async function follow(base: string, headers: Headers, session: string) {
    const controller = new AbortController();
    const res = await fetch(`${origin}${base}/stream/?session=${session}`, { headers, signal: controller.signal });
    const events: Array<{ event: string; data: Record<string, unknown> }> = [];
    let ended = false;
    let raw = '';
    const done = (async () => {
      if (!res.ok || !res.body) return;
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      try {
        for (;;) {
          const { value, done: finished } = await reader.read();
          if (finished) break;
          const got = decoder.decode(value, { stream: true });
          raw += got;
          buffer += got;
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
    return { status: res.status, type: res.headers.get('content-type'), body: res.ok ? null : await res.json(), events, raw: () => raw, until, of: (name: string) => events.filter((e) => e.event === name), isEnded: () => ended, close: async () => { controller.abort(); await done; } };
  }

  beforeAll(async () => {
    app = await buildApp({ logger: false });
    await app.listen({ port: 0, host: '127.0.0.1' });
    origin = `http://127.0.0.1:${(app.server.address() as AddressInfo).port}`;
  });
  afterAll(async () => app.close());
  beforeEach(async () => {
    skew = 0;
    asked = new Set();
    setPresenceClock(() => Date.now() + skew);
    const store = new MemoryPresenceStore(() => Date.now() + skew);
    // Every key the routes reach the store with is remembered
    setPresenceStore(new Proxy(store, {
      get(target, prop, receiver) {
        const value = Reflect.get(target, prop, receiver) as unknown;
        if (typeof value !== 'function') return value;
        return (...args: unknown[]) => {
          // (`entries` alone is also how a new version of the model looks whether anybody is there to be told)
          if (typeof args[0] === 'string' && prop !== 'entries') asked.add(args[0]);
          return (value as (...a: unknown[]) => unknown).apply(target, args);
        };
      },
    }));
    fx = await createAccessFixture();
    key = fx.bearer(fx.env.aDev.write);
    org = fx.env.aDev.id;
    const made = async (url: string, payload: object, headers = key) => {
      const res = await call('POST', url, headers, payload);
      if (res.statusCode >= 300) throw new Error(`${url}: ${res.statusCode} ${res.body}`);
      return res.json().data as { id: string };
    };
    await made('/v2/admin/components/', { key: 'hero', name: 'Hero', fields: [text('big')] });
    typeId = (await made('/v2/admin/page-types/', { name: 'Tour', slug: 'tour', schema: { fields: [text('price')] } })).id;
    collectionId = (await made('/v2/admin/collections/', { name: 'FAQ', key: 'faq', schema: { fields: [text('question')] } })).id;
    componentId = (await prisma.component.findFirstOrThrow({ where: { organizationId: org, key: 'hero' } })).id;
    // Another tenant has a component of the same key
    await made('/v2/admin/components/', { key: 'hero', fields: [] }, fx.bearer(fx.env.bDev.write));
  });
  afterEach(() => {
    setPresenceStore(null);
    setPresenceClock(null);
  });

  describe.each(KINDS)('on a $name', (kind) => {
    it('a heartbeat makes a session present; the state names people and marks the caller; leaving ends it', async () => {
      const base = kind.base();
      const first = await beat(base, as('aAdmin'), S.ada);
      expect(first.statusCode, first.body).toBe(200);
      expect(first.json().data).toEqual({ present: [{ who: { type: 'person', id: fx.people.aAdmin.id, name: email('aAdmin') }, you: true, editing: false, since: expect.any(String) }], lock: null, heartbeat_seconds: 10, ttl_seconds: 30 });
      await beat(base, as('aViewer'), S.vi);
      const seen = (await call('GET', `${base}/?session=${S.vi}`, as('aViewer'))).json().data;
      expect(names(seen)).toEqual([email('aAdmin'), email('aViewer')]);
      expect(seen.present.map((p: { you: boolean }) => p.you)).toEqual([false, true]);
      expect(JSON.stringify(seen)).not.toContain('session-');
      expect((await beat(base, key, S.key)).json().data.present[2]).toMatchObject({ who: { type: 'api_key' }, you: true });
      expect((await call('DELETE', `${base}/?session=${S.ada}`, as('aAdmin'))).json()).toEqual({ left: true });
      expect(names((await call('GET', `${base}/`, key)).json().data)).not.toContain(email('aAdmin'));
      // One key in the store: this organization, this kind, the row's id (never what the address said)
      expect([...asked]).toEqual([`${org}:${kind.type}:${kind.id()}`]);
    });

    it('only who may change the model holds the lock: a Viewer and an Editor are present without it', async () => {
      const base = kind.base();
      expect((await beat(base, as('aViewer'), S.vi, true)).json().data).toMatchObject({ present: [{ editing: false }], lock: null });
      expect((await beat(base, as('aEditor'), S.ed, true)).json().data).toMatchObject({ present: [{ editing: false }, { editing: false }], lock: null });
      expect((await beat(base, as('aAdmin'), S.ada, true)).json().data.lock).toMatchObject({ who: { name: email('aAdmin') }, you: true });
      // The next one who asks does not get it
      const second = (await beat(base, as('aOwner'), S.grace, true)).json().data;
      expect(second.lock).toMatchObject({ who: { name: email('aAdmin') }, you: false });
      expect(second.present.map((p: { editing: boolean }) => p.editing)).toEqual([false, false, true, false]);
      // Nor do those below Admin by taking over: 403, and they are still here, and nothing moved
      for (const [who, session] of [['aViewer', S.vi], ['aEditor', S.ed], ['demoVisitor', 'session-demo-001']] as const) {
        const refused = await call('POST', `${base}/take-over/`, as(who), { session });
        expect(refused.statusCode, who).toBe(403);
        expect(refused.json().code).toBe('INSUFFICIENT_PERMISSIONS');
        expect(refused.body).not.toContain(email('aAdmin'));
      }
      const after = (await call('GET', `${base}/`, key)).json().data;
      expect(after.lock.who.name).toBe(email('aAdmin'));
      expect(names(after)).toEqual([email('aViewer'), email('aEditor'), email('aAdmin'), email('aOwner')]);
      // A super admin and a bare key may
      expect((await call('POST', `${base}/take-over/`, as('superAdmin'), { session: 'session-super-01' })).statusCode).toBe(200);
      expect((await call('POST', `${base}/take-over/`, key, { session: S.key })).json().data.lock).toMatchObject({ who: { type: 'api_key' }, you: true });
    });

    it('take over: the lock moves, the one who had it is told, and it is in the audit log', async () => {
      const base = kind.base();
      await beat(base, as('aAdmin'), S.ada, true);
      const stream = await follow(base, as('aAdmin'), S.ada);
      expect(stream.status).toBe(200);
      expect(stream.type).toMatch(/^text\/event-stream/);
      await stream.until(() => stream.of('state').length > 0);
      const taken = await call('POST', `${base}/take-over/`, as('aOwner'), { session: S.grace });
      expect(taken.statusCode, taken.body).toBe(200);
      expect(taken.json().data.lock).toMatchObject({ who: { name: email('aOwner') }, you: true });
      expect(await stream.until(() => stream.of('lock').length > 0)).toBe(true);
      expect(stream.of('lock')[0]!.data).toEqual({ by: { type: 'person', id: fx.people.aOwner.id, name: email('aOwner') }, from: { type: 'person', id: fx.people.aAdmin.id, name: email('aAdmin') }, you_lost_it: true });
      // The previous holder's next heartbeat does not take it back
      expect((await beat(base, as('aAdmin'), S.ada, true)).json().data.lock).toMatchObject({ who: { name: email('aOwner') }, you: false });
      await stream.close();
      await call('DELETE', `${base}/?session=${S.ada}`, as('aAdmin'));
      await getAuditWriter().flush();
      const events = await prisma.auditEvent.findMany({ where: { organizationId: org, path: { contains: '/presence' } } });
      // The take-over, once; not the heartbeats, not the leave
      expect(events.map((e) => e.action)).toEqual([`schema.${kind.audit}.lock_taken_over`]);
      expect(events[0]).toMatchObject({ actorLabel: email('aOwner'), resourceType: kind.audit, resourceId: kind.named(), outcome: 'success' });
      expect(events[0]!.metadata).toMatchObject({ taken_from: email('aAdmin') });
      expect(JSON.stringify(events[0])).not.toContain(S.grace);
    });

    it('the lock goes when its holder leaves, and when their heartbeat stops', async () => {
      const base = kind.base();
      await beat(base, as('aAdmin'), S.ada, true);
      await beat(base, as('aOwner'), S.grace, true);
      await call('DELETE', `${base}/?session=${S.ada}`, as('aAdmin'));
      expect((await call('GET', `${base}/`, key)).json().data).toMatchObject({ lock: null, present: [{ who: { name: email('aOwner') } }] });
      // The one who waited gets it with the next heartbeat
      expect((await beat(base, as('aOwner'), S.grace, true)).json().data.lock).toMatchObject({ who: { name: email('aOwner') }, you: true });
      // ...and holds it while they send heartbeats
      skew = 20_000;
      await beat(base, as('aOwner'), S.grace, true);
      skew = 45_000;
      expect((await call('GET', `${base}/`, key)).json().data.lock).toMatchObject({ who: { name: email('aOwner') } });
      // Thirty seconds without one: gone, with the session
      skew = 80_000;
      expect((await call('GET', `${base}/`, key)).json().data).toEqual({ present: [], lock: null, heartbeat_seconds: 10, ttl_seconds: 30 });
      expect((await beat(base, as('aAdmin'), S.ada, true)).json().data.lock).toMatchObject({ who: { name: email('aAdmin') }, you: true });
    });

    it("another organization's and another environment's caller finds nothing, on every route", async () => {
      const base = kind.base();
      await beat(base, as('aAdmin'), S.ada, true);
      const nowhere = base.replace(kind.named(), kind.name === 'component' ? 'no-such-component' : 'no-such-id-0000000000000');
      const others = [fx.bearer(fx.env.aProd.write), fx.as('aOwner', 'aProd')!, fx.as('superAdmin', 'aProd')!, ...(kind.name === 'component' ? [] : [fx.bearer(fx.env.bDev.write), fx.as('bOwner', 'bDev')!])];
      for (const other of others) {
        for (const [method, path, body] of [['POST', '/', { session: 'session-other-01', editing: true }], ['GET', '/', undefined], ['POST', '/take-over/', { session: 'session-other-01' }], ['DELETE', `/?session=${S.ada}`, undefined], ['GET', `/stream/?session=${S.ada}`, undefined]] as const) {
          const res = await call(method, `${base}${path}`, other, body);
          expect(res.statusCode, `${method} ${path}`).toBe(404);
          // The same answer as for a thing that exists nowhere
          expect(res.json()).toEqual((await call(method, `${nowhere}${path}`, other, body)).json());
          expect(res.body).not.toContain(email('aAdmin'));
        }
      }
      // Nothing of it reached the store, and who is here is as it was
      expect([...asked]).toEqual([`${org}:${kind.type}:${kind.id()}`]);
      expect((await call('GET', `${base}/`, key)).json().data).toMatchObject({ present: [{ who: { name: email('aAdmin') } }], lock: { who: { name: email('aAdmin') } } });
    });

    it('who may: Viewers and above of this environment; a read key and no key never', async () => {
      const base = kind.base();
      const cases: Array<[string, Method, string, object | undefined, Record<string, number>]> = [
        ['heartbeat', 'POST', '/', { session: 'session-{who}-x' }, { superAdmin: 200, aOwner: 200, aAdmin: 200, aEditor: 200, aViewer: 200, bOwner: 403, demoVisitor: 200, key: 200 }],
        ['state', 'GET', '/', undefined, { superAdmin: 200, aOwner: 200, aAdmin: 200, aEditor: 200, aViewer: 200, bOwner: 403, demoVisitor: 200, key: 200 }],
        ['take over', 'POST', '/take-over/', { session: 'session-{who}-x' }, { superAdmin: 200, aOwner: 200, aAdmin: 200, aEditor: 403, aViewer: 403, bOwner: 403, demoVisitor: 403, key: 200 }],
        ['leave', 'DELETE', '/?session=session-{who}-x', undefined, { superAdmin: 200, aOwner: 200, aAdmin: 200, aEditor: 200, aViewer: 200, bOwner: 403, demoVisitor: 200, key: 200 }],
      ];
      for (const [what, method, path, body, expected] of cases) {
        for (const [who, status] of Object.entries(expected)) {
          const headers = who === 'key' ? key : (fx.as(who as PersonName, 'aDev') ?? fx.replay(who as PersonName, 'bDev', 'aDev'));
          const fill = (value: string) => value.replaceAll('{who}', who.toLowerCase());
          expect((await call(method, `${base}${fill(path)}`, headers, body ? JSON.parse(fill(JSON.stringify(body))) : undefined)).statusCode, `${who}: ${what}`).toBe(status);
        }
      }
      for (const [method, path, body] of [['POST', '/', { session: S.key }], ['GET', '/', undefined], ['GET', `/stream/?session=${S.key}`, undefined], ['POST', '/take-over/', { session: S.key }], ['DELETE', `/?session=${S.key}`, undefined]] as const) {
        expect((await call(method, `${base}${path}`, null, body)).statusCode, `no key: ${method} ${path}`).toBe(401);
        for (const read of [fx.bearer(fx.env.aDev.read), { ...as('aOwner'), ...fx.bearer(fx.env.aDev.read) }]) expect((await call(method, `${base}${path}`, read, body)).statusCode, `read key: ${method} ${path}`).toBe(403);
      }
    });

    it('a save reaches the streams of everyone who has it open, with who saved and no value', async () => {
      const base = kind.base();
      await beat(base, as('aAdmin'), S.ada, true);
      await beat(base, as('aOwner'), S.grace);
      const [mine, theirs] = [await follow(base, as('aAdmin'), S.ada), await follow(base, as('aOwner'), S.grace)];
      await theirs.until(() => theirs.of('state').length > 0);
      const fields = [text(kind.name === 'component' ? 'big' : kind.name === 'collection' ? 'question' : 'price'), { key: 'more', type: 'short_text', default: SECRET }];
      const [url, body] = kind.name === 'component' ? ['/v2/admin/components/hero/', { fields }] : [`/v2/admin/${kind.name === 'page type' ? 'page-types' : 'collections'}/${kind.id()}`, { schema: { fields } }];
      const version = async () => (await prisma.modelVersion.findFirstOrThrow({ where: { [`${kind.audit === 'page_type' ? 'pageType' : kind.audit}Id`]: kind.id() }, orderBy: { number: 'desc' } })).number;
      const before = await version();
      // The holder saves
      const saved = await call('PATCH', url, as('aAdmin'), { ...body, base_version: before });
      expect(saved.statusCode, saved.body).toBe(200);
      expect(await theirs.until(() => theirs.of('saved').length === 1)).toBe(true);
      expect(theirs.of('saved')[0]!.data).toEqual({ version: before + 1, saved_by: { type: 'person', name: email('aAdmin') } });
      expect(await mine.until(() => mine.of('saved').length === 1)).toBe(true);
      // The lock is soft: someone who does not hold it saves too, and that is told as well
      const second = await call('PATCH', url, as('aOwner'), { ...(kind.name === 'component' ? { fields: fields.slice(0, 1) } : { schema: { fields: fields.slice(0, 1) } }), base_version: before + 1 });
      expect(second.statusCode, second.body).toBe(200);
      expect(await mine.until(() => mine.of('saved').length === 2)).toBe(true);
      expect(mine.of('saved')[1]!.data).toEqual({ version: before + 2, saved_by: { type: 'person', name: email('aOwner') } });
      // A save that is refused as stale is not a save, and neither is one that does not validate
      expect((await call('PATCH', url, as('aOwner'), { ...body, base_version: before })).statusCode).toBe(409);
      expect((await call('PATCH', url, as('aOwner'), kind.name === 'component' ? { fields: 'none' } : { schema: { fields: 'none' } })).statusCode).toBe(400);
      await new Promise((r) => setTimeout(r, 400));
      expect(theirs.of('saved')).toHaveLength(2);
      // Nothing that was typed into the definition travels
      expect(mine.raw() + theirs.raw()).not.toContain(SECRET);
      expect(mine.raw()).not.toContain('more');
      await mine.close();
      await theirs.close();
    });

    it('deleted while it is open: every route answers 404, and the stream ends with the session', async () => {
      const base = kind.base();
      await beat(base, as('aAdmin'), S.ada, true);
      const stream = await follow(base, as('aAdmin'), S.ada);
      await stream.until(() => stream.of('state').length > 0);
      const gone = await call('DELETE', kind.name === 'component' ? '/v2/admin/components/hero/' : `/v2/admin/${kind.name === 'page type' ? 'page-types' : 'collections'}/${kind.id()}`, as('aOwner'));
      expect(gone.statusCode, gone.body).toBeLessThan(300);
      for (const [method, path, body] of [['POST', '/', { session: S.ada, editing: true }], ['GET', '/', undefined], ['POST', '/take-over/', { session: S.ada }], ['DELETE', `/?session=${S.ada}`, undefined], ['GET', `/stream/?session=${S.ada}`, undefined]] as const) {
        expect((await call(method, `${base}${path}`, as('aAdmin'), body)).statusCode, `${method} ${path}`).toBe(404);
      }
      // No heartbeat is accepted any more: the session runs out, and its stream is ended
      skew = 31_000;
      expect(await stream.until(() => stream.isEnded(), 9000)).toBe(true);
      expect(stream.of('closed').at(-1)!.data).toEqual({ reason: 'expired' });
    }, 20_000);
  });

  it('two sessions of one person are two: the second tab reads while the first edits, and can take over', async () => {
    const base = KINDS[0].base();
    const ada = as('aAdmin');
    expect((await beat(base, ada, S.ada, true)).json().data.lock).toMatchObject({ you: true });
    const second = (await beat(base, ada, S.grace, true)).json().data;
    expect(second.present).toHaveLength(2);
    expect(second.present.map((p: { you: boolean }) => p.you)).toEqual([false, true]);
    expect(second.lock).toMatchObject({ who: { name: email('aAdmin') }, you: false });
    const stream = await follow(base, ada, S.ada);
    await stream.until(() => stream.of('state').length > 0);
    expect((await call('POST', `${base}/take-over/`, ada, { session: S.grace })).json().data.lock).toMatchObject({ you: true });
    expect(await stream.until(() => stream.of('lock').length > 0)).toBe(true);
    expect(stream.of('lock')[0]!.data).toMatchObject({ you_lost_it: true, by: { name: email('aAdmin') } });
    // One leaving does not end the other
    await call('DELETE', `${base}/?session=${S.ada}`, ada);
    expect((await call('GET', `${base}/?session=${S.grace}`, ada)).json().data).toMatchObject({ present: [{ you: true, editing: true }], lock: { you: true } });
    await stream.close();
  });

  it('a session is its maker\'s: nobody else can beat it, follow it or end it', async () => {
    const base = KINDS[1].base();
    await beat(base, as('aAdmin'), S.ada, true);
    expect((await beat(base, as('aOwner'), S.ada, true)).statusCode).toBe(403);
    expect((await call('POST', `${base}/take-over/`, as('aOwner'), { session: S.ada })).statusCode).toBe(403);
    expect((await follow(base, as('aOwner'), S.ada)).status).toBe(403);
    await call('DELETE', `${base}/?session=${S.ada}`, as('aOwner'));
    expect((await call('GET', `${base}/`, key)).json().data.lock.who.name).toBe(email('aAdmin'));
    expect((await follow(base, as('aOwner'), 'never-sent-a-beat')).status).toBe(403);
  });

  it('each thing has its own presence: a page type, a collection and a component of one name apart, and another tenant\'s "hero"', async () => {
    await beat(KINDS[0].base(), as('aAdmin'), S.ada, true);
    for (const kind of KINDS.slice(1)) expect((await call('GET', `${kind.base()}/`, key)).json().data).toMatchObject({ present: [], lock: null });
    // An id of one kind is not a thing of another
    expect((await call('GET', `/v2/admin/collections/${typeId}/presence/`, key)).statusCode).toBe(404);
    expect((await call('GET', `/v2/admin/page-types/${collectionId}/presence/`, key)).statusCode).toBe(404);
    expect((await call('GET', `/v2/admin/components/${typeId}/presence/`, key)).statusCode).toBe(404);
    expect((await call('GET', `/v2/content/page/${typeId}/presence/`, key)).statusCode).toBe(404);
    // Both tenants have a component "hero"
    await beat(KINDS[2].base(), as('aAdmin'), S.ada, true);
    const theirs = await beat(KINDS[2].base(), fx.as('bOwner', 'bDev')!, S.grace, true);
    expect(theirs.json().data).toMatchObject({ present: [{ who: { name: email('bOwner') }, you: true }], lock: { you: true } });
    expect(theirs.body).not.toContain(email('aAdmin'));
    expect(names((await call('GET', `${KINDS[2].base()}/`, key)).json().data)).toEqual([email('aAdmin')]);
  });

  it('a component key with odd characters finds nothing and reaches no store; one that looks like a built-in works', async () => {
    const made = await call('POST', '/v2/admin/components/', key, { key: 'constructor', fields: [] });
    expect(made.statusCode, made.body).toBe(201);
    const real = await beat('/v2/admin/components/constructor/presence', as('aAdmin'), S.ada, true);
    expect(real.statusCode, real.body).toBe(200);
    expect(real.json().data.lock).toMatchObject({ you: true });
    const row = await prisma.component.findFirstOrThrow({ where: { organizationId: org, key: 'constructor' } });
    expect([...asked]).toEqual([`${org}:COMPONENT:${row.id}`]);
    asked.clear();
    const odd = ['__proto__', 'toString', 'hasOwnProperty', 'HERO', 'hero%20', 'hero%00', `hero:${componentId}`, `${org}:COMPONENT:${componentId}`, `COMPONENT:${componentId}`, componentId, '*', 'hero%2F..%2Fhero', '..%2F..%2Fpage-types', '%E2%80%AEhero', 'h%C3%A9ro', "hero'--", 'x'.repeat(101), 'x'.repeat(5000)];
    for (const name of odd) {
      for (const [method, path, body] of [['POST', '/', { session: S.ada, editing: true }], ['GET', '/', undefined], ['POST', '/take-over/', { session: S.ada }], ['DELETE', `/?session=${S.ada}`, undefined], ['GET', `/stream/?session=${S.ada}`, undefined]] as const) {
        const res = await call(method, `/v2/admin/components/${name}/presence${path}`, as('aAdmin'), body);
        // (414: a name longer than the server reads in an address at all)
        expect(name.length > 100 ? [414] : [400, 404], `${method} ${name.slice(0, 40)}: ${res.statusCode}`).toContain(res.statusCode);
        expect(res.headers['content-type']).toMatch(/json/);
      }
    }
    expect([...asked]).toEqual([]);
    // A NUL in the id of a type is not a question for the database either
    for (const of of ['page-types', 'collections']) expect((await call('GET', `/v2/admin/${of}/abc%00def/presence/`, key)).statusCode).toBe(404);
  });

  it('the demo visitor (masked) is told no address: in the state, in what a heartbeat answers, on the stream', async () => {
    const demo = { ...as('demoVisitor'), 'X-Loomwork-Mask-Personal-Data': 'true' };
    await prisma.author.create({ data: { organizationId: org, slug: 'ada', firstName: 'Ada', lastName: 'L', email: 'ada@example.com' } });
    await call('POST', '/v2/pages/', key, { page_type: 'tour', slug: 'rome', status: 'draft', fields: { title: 'Rome', price: '1' } });
    const page = await prisma.page.findFirstOrThrow({ where: { organizationId: org, slug: 'rome' } });
    // (The content item's presence too: the same routes)
    for (const base of [...KINDS.map((k) => k.base()), `/v2/content/page/${page.id}/presence`]) {
      await beat(base, as('aAdmin'), S.ada, true);
      await beat(base, as('aOwner'), S.grace);
      const here = await beat(base, demo, 'session-demo-001', true);
      expect(here.statusCode, here.body).toBe(200);
      const state = await call('GET', `${base}/?session=session-demo-001`, demo);
      const refused = await call('POST', `${base}/take-over/`, demo, { session: 'session-demo-001' });
      expect(refused.statusCode).toBe(403);
      const stream = await follow(base, demo, 'session-demo-001');
      expect(stream.status).toBe(200);
      await stream.until(() => stream.of('state').length > 0);
      await call('POST', `${base}/take-over/`, as('aOwner'), { session: S.grace });
      expect(await stream.until(() => stream.of('lock').length > 0)).toBe(true);
      if (base.includes('/page-types/')) {
        await call('PATCH', `/v2/admin/page-types/${typeId}`, as('aOwner'), { name: 'Tours' });
        expect(await stream.until(() => stream.of('saved').length > 0)).toBe(true);
      }
      await stream.close();
      for (const said of [here.body, state.body, refused.body, stream.raw()]) {
        expect(said, base).not.toContain('@a.test');
        expect(said).not.toContain('@loomwork.test');
      }
      // People are there, masked; the visitor's own session is marked
      expect(state.json().data.present.map((p: { who: { name: string }; you: boolean }) => [p.who.name, p.you])).toEqual([['a•••@a•••.test', false], ['o•••@a•••.test', false], ['d•••@l•••.test', true]]);
      expect(stream.of('lock')[0]!.data).toMatchObject({ by: { name: 'o•••@a•••.test' }, from: { name: 'a•••@a•••.test' }, you_lost_it: false });
      // A member who does not ask for masking sees them
      expect((await call('GET', `${base}/`, as('aViewer'))).body).toContain(email('aAdmin'));
      // A read key asking for masking gets nothing more than without
      expect((await call('GET', `${base}/`, { ...fx.bearer(fx.env.aDev.read), 'X-Loomwork-Mask-Personal-Data': 'true' })).statusCode).toBe(403);
    }
  });

  it('checks what it is sent', async () => {
    const base = KINDS[0].base();
    for (const bad of [{}, { session: 'short' }, { session: 'has spaces in it' }, { session: 'x'.repeat(65) }, { session: S.ada, editing: 'yes' }, { session: S.ada, extra: 1 }, { session: `../../${org}:PAGE_TYPE:${typeId}` }]) {
      expect((await call('POST', `${base}/`, key, bad)).statusCode, JSON.stringify(bad)).toBe(422);
      expect((await call('POST', `${base}/take-over/`, key, bad)).statusCode, JSON.stringify(bad)).toBe(422);
    }
    expect((await call('DELETE', `${base}/`, key)).statusCode).toBe(422);
    expect((await call('GET', `${base}/stream/`, key)).statusCode).toBe(422);
    expect((await call('GET', `${base}/?session=bad session`, key)).statusCode).toBe(422);
    expect([...asked]).toEqual([]);
  });

  it('a thing shows at most twenty sessions, and a session has at most five streams', async () => {
    const base = KINDS[2].base();
    for (let i = 0; i < 20; i++) expect((await beat(base, key, `session-number-${String(i).padStart(2, '0')}`)).statusCode).toBe(200);
    const full = await beat(base, key, 'session-number-20');
    expect(full.statusCode).toBe(429);
    expect(full.json().code).toBe('PRESENCE_FULL');
    const streams = [];
    for (let i = 0; i < 5; i++) streams.push(await follow(base, key, 'session-number-00'));
    expect(streams.map((s) => s.status)).toEqual([200, 200, 200, 200, 200]);
    const sixth = await follow(base, key, 'session-number-00');
    expect(sixth.status).toBe(429);
    expect(sixth.body).toMatchObject({ code: 'PRESENCE_FULL' });
    // Another thing does not give the session more
    await beat(KINDS[0].base(), key, 'session-number-00');
    expect((await follow(KINDS[0].base(), key, 'session-number-00')).status).toBe(429);
    await streams[0]!.close();
    await new Promise((r) => setTimeout(r, 100));
    const again = await follow(base, key, 'session-number-00');
    expect(again.status).toBe(200);
    for (const s of [...streams.slice(1), again]) await s.close();
  });

  it('a stream ends when the person\'s role changes', async () => {
    const base = KINDS[0].base();
    await beat(base, as('aAdmin'), S.ada, true);
    const stream = await follow(base, as('aAdmin'), S.ada);
    await stream.until(() => stream.of('state').length > 0);
    const demoted = fx.asRole('aAdmin', 'aDev', 'EDITOR');
    const next = await beat(base, demoted, S.ada, true);
    expect(next.statusCode).toBe(200);
    expect(await stream.until(() => stream.isEnded())).toBe(true);
    expect(stream.of('closed').at(-1)!.data).toEqual({ reason: 'role' });
    // As an Editor they hold no lock on the model
    expect(next.json().data).toMatchObject({ lock: null, present: [{ editing: false }] });
  });

  it('when presence cannot be reached: 503 as JSON, and saving and its protection go on', async () => {
    const down = new Proxy({} as PresenceStore, { get: () => () => Promise.reject(new Error('ECONNREFUSED')) });
    setPresenceStore(down);
    for (const kind of KINDS) {
      for (const [method, path, body] of [['POST', '/', { session: S.key }], ['GET', '/', undefined], ['POST', '/take-over/', { session: S.key }], ['DELETE', `/?session=${S.key}`, undefined], ['GET', `/stream/?session=${S.key}`, undefined]] as const) {
        const res = await call(method, `${kind.base()}${path}`, key, body);
        expect(res.statusCode, `${method} ${path}`).toBe(503);
        expect(res.json().code).toBe('PRESENCE_UNAVAILABLE');
      }
    }
    expect((await call('PATCH', `/v2/admin/page-types/${typeId}`, key, { schema: { fields: [text('price'), text('more')] }, base_version: 1 })).statusCode).toBe(200);
    const late = await call('PATCH', `/v2/admin/page-types/${typeId}`, key, { schema: { fields: [text('price')] }, base_version: 1 });
    expect(late.statusCode).toBe(409);
    expect(late.json().code).toBe('STALE_MODEL');
  });
});
