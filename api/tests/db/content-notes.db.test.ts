/**
 * Spec 071 against a real database: review notes on content, with the shared authorization fixture.
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach, onTestFinished, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../../src/app.js';
import { prisma } from '../../src/shared/database/client.js';
import { AuditWriter, prismaAuditSink, setAuditWriter, getAuditWriter } from '../../src/shared/audit/writer.js';
import { resetRateStore } from '../../src/shared/rate-limit/store.js';
import { routeDoc } from '../../src/shared/http/route-docs.js';
import { createAccessFixture, inProduction, PEOPLE, type AccessFixture, type EnvName, type PersonName } from './fixtures.js';
import { problems } from './conforms.js';
import { setMembersSource, type Mentionable } from '../../src/modules/notes/members.js';
import { NOTE_MAIL_PER_HOUR, setNoteMailer, type NoteMail } from '../../src/modules/notes/notes.service.js';
import { hardDeleteById } from '../../src/modules/content/by-id.js';
import { WebhooksService } from '../../src/modules/webhooks/webhooks.service.js';

const queued = vi.hoisted(() => vi.fn(async () => ({ id: 'job' })));
vi.mock('../../src/jobs/webhooks/webhook.queue.js', () => ({ getWebhookQueue: () => ({ add: queued }) }));

const NO_SUCH = 'no-such-id-0000000000000';
type Method = 'GET' | 'POST' | 'PATCH' | 'DELETE';

interface Seed {
  page: string;
  /** Written by the Editor, open, with one reply by the Editor */
  noteE: string;
  replyE: string;
  /** Written by the Viewer, open */
  noteV: string;
  /** Written by the Editor, resolved */
  resolved: string;
}

describe('review notes (database)', () => {
  let app: FastifyInstance;
  let fx: AccessFixture;
  let seed: Seed;
  let prod: Seed;
  let other: Seed;
  let mail: NoteMail[];
  let from = 0;
  const remoteAddress = () => `10.71.${Math.floor(from / 250)}.${(from++ % 250) + 1}`;
  const call = (method: Method, url: string, headers: Record<string, string> | null, payload?: unknown) =>
    app.inject({ method, url, remoteAddress: remoteAddress(), ...(headers && { headers }), ...(payload !== undefined && { payload: payload as object }) });
  const notesUrl = (s: Seed, rest = '') => `/v2/content/page/${s.page}/notes/${rest}`;

  /** The members the Admin UI would name for an environment: everyone with a role there, super admins apart */
  const membersOf = (env: EnvName): Mentionable[] =>
    Object.values(PEOPLE)
      .filter((p) => !p.superAdmin && p.roles[env])
      .map((p) => ({ email: p.email, name: p.name, role: p.roles[env]! }));

  async function seedEnvironment(env: EnvName): Promise<Seed> {
    const organizationId = fx.env[env].id;
    const type = await prisma.pageType.create({ data: { organizationId, name: 'Landing', slug: 'landing', schema: { fields: [] } } });
    const page = await prisma.page.create({
      data: {
        organizationId, slug: 'launch', status: 'DRAFT', pageTypeId: type.id,
        versions: { create: [{ locale: 'en', versionNumber: 1, status: 'DRAFT', isDraft: true, title: 'Launch', fields: { headline: 'Launch day', price: '12', sections: [{ heading: 'One' }, { heading: 'Two' }] } }] },
      },
    });
    const author = (person: PersonName) => ({ type: 'admin_user', id: PEOPLE[person].id, email: PEOPLE[person].email });
    const base = { organizationId, contentType: 'PAGE' as const, contentId: page.id };
    const noteE = await prisma.contentNote.create({ data: { ...base, type: 'bug', body: 'The price is wrong', author: author('aEditor'), anchorField: 'fields.price', locale: 'en' } });
    const replyE = await prisma.contentNoteReply.create({ data: { noteId: noteE.id, body: 'Looking', author: author('aEditor') } });
    const noteV = await prisma.contentNote.create({ data: { ...base, type: 'question', body: 'Is this the final headline?', author: author('aViewer') } });
    const resolved = await prisma.contentNote.create({ data: { ...base, type: 'task', body: 'Add alt text', author: author('aEditor'), status: 'resolved', resolvedAt: new Date(), resolvedBy: author('aEditor') } });
    return { page: page.id, noteE: noteE.id, replyE: replyE.id, noteV: noteV.id, resolved: resolved.id };
  }
  const snapshot = async () => JSON.stringify(await prisma.contentNote.findMany({ orderBy: { id: 'asc' }, include: { replies: { orderBy: { id: 'asc' } } } }));

  beforeAll(async () => {
    app = await buildApp({ logger: false });
    await app.ready();
  });
  afterAll(async () => app.close());

  beforeEach(async () => {
    fx = await createAccessFixture();
    resetRateStore();
    mail = [];
    setNoteMailer(async (m) => void mail.push(m));
    const byExternal = new Map((['aDev', 'aProd', 'bDev'] as EnvName[]).map((e) => [fx.env[e].externalId, e]));
    setMembersSource(async (environmentId) => (byExternal.has(environmentId) ? membersOf(byExternal.get(environmentId)!) : null));
    seed = await seedEnvironment('aDev');
    prod = await seedEnvironment('aProd');
    other = await seedEnvironment('bDev');
  });
  afterEach(() => {
    setNoteMailer(undefined);
    setMembersSource(null);
    vi.unstubAllEnvs();
  });

  // -------------------------------------------------------------------------------------------------------
  describe('who may do what', () => {
    interface RouteCase {
      name: string;
      method: Method;
      url: (s: Seed) => string;
      body?: object;
      ok: number;
      /** Who gets `ok`; everyone else with a role here gets 403 */
      allowed: PersonName[];
      documented: string;
    }
    const EVERYONE: PersonName[] = ['superAdmin', 'aOwner', 'aAdmin', 'aEditor', 'aViewer', 'demoVisitor'];
    const EDITORS: PersonName[] = ['superAdmin', 'aOwner', 'aAdmin', 'aEditor'];
    const ADMINS: PersonName[] = ['superAdmin', 'aOwner', 'aAdmin'];
    const B = '/v2/content/:contentType/:contentId/notes';
    const ROUTES: RouteCase[] = [
      { name: 'list notes', method: 'GET', url: (s) => notesUrl(s), ok: 200, allowed: EVERYONE, documented: `GET ${B}/` },
      { name: 'read a note', method: 'GET', url: (s) => notesUrl(s, `${s.noteE}/`), ok: 200, allowed: EVERYONE, documented: `GET ${B}/:noteId/` },
      { name: 'add a note', method: 'POST', url: (s) => notesUrl(s), body: { type: 'suggestion', body: 'Shorter intro?' }, ok: 201, allowed: EVERYONE, documented: `POST ${B}/` },
      { name: 'reply', method: 'POST', url: (s) => notesUrl(s, `${s.noteE}/replies/`), body: { body: 'Agreed' }, ok: 201, allowed: EVERYONE, documented: `POST ${B}/:noteId/replies/` },
      { name: "edit the Editor's note", method: 'PATCH', url: (s) => notesUrl(s, `${s.noteE}/`), body: { body: 'The price is last year\'s' }, ok: 200, allowed: ['aEditor'], documented: `PATCH ${B}/:noteId/` },
      { name: "edit the Viewer's note", method: 'PATCH', url: (s) => notesUrl(s, `${s.noteV}/`), body: { type: 'information' }, ok: 200, allowed: ['aViewer'], documented: `PATCH ${B}/:noteId/` },
      { name: "edit the Editor's reply", method: 'PATCH', url: (s) => notesUrl(s, `${s.noteE}/replies/${s.replyE}/`), body: { body: 'Looking now' }, ok: 200, allowed: ['aEditor'], documented: `PATCH ${B}/:noteId/replies/:replyId/` },
      { name: 'resolve', method: 'POST', url: (s) => notesUrl(s, `${s.noteV}/resolve/`), body: {}, ok: 200, allowed: EDITORS, documented: `POST ${B}/:noteId/resolve/` },
      { name: 'reopen', method: 'POST', url: (s) => notesUrl(s, `${s.resolved}/reopen/`), body: {}, ok: 200, allowed: EDITORS, documented: `POST ${B}/:noteId/reopen/` },
      { name: 'delete a note', method: 'DELETE', url: (s) => notesUrl(s, `${s.noteE}/`), ok: 204, allowed: ADMINS, documented: `DELETE ${B}/:noteId/` },
      { name: 'delete a reply', method: 'DELETE', url: (s) => notesUrl(s, `${s.noteE}/replies/${s.replyE}/`), ok: 204, allowed: ADMINS, documented: `DELETE ${B}/:noteId/replies/:replyId/` },
      { name: 'open counts', method: 'GET', url: () => '/v2/admin/content-notes/summary/?type=page', ok: 200, allowed: EVERYONE, documented: 'GET /v2/admin/content-notes/summary/' },
      { name: 'who can be mentioned', method: 'GET', url: () => '/v2/admin/content-notes/mentionable/', ok: 200, allowed: EVERYONE, documented: 'GET /v2/admin/content-notes/mentionable/' },
    ];

    describe.each(ROUTES)('$method $name', (route) => {
      it.each(Object.keys(PEOPLE) as PersonName[])('%s', async (person) => {
        const headers = fx.as(person, 'aDev');
        const before = await snapshot();
        const res = await call(route.method, route.url(seed), headers, route.body);
        // No role in this environment: the Admin UI never calls for them, so they arrive with nothing
        const expected = !headers ? 401 : route.allowed.includes(person) ? route.ok : 403;
        expect([person, res.statusCode]).toEqual([person, expected]);
        if (expected !== route.ok && route.method !== 'GET') expect(await snapshot()).toBe(before);
        if (expected === route.ok && route.ok !== 204) {
          const schema = routeDoc(route.documented.split(' ')[0]!, route.documented.split(' ')[1]!)?.response?.[route.ok];
          expect(schema, `${route.documented} is documented`).toBeTruthy();
          expect(problems(schema as never, res.json())).toEqual([]);
        }
      });

      it('needs a write key', async () => {
        const before = await snapshot();
        const attempts: Array<[string, Record<string, string> | null, number]> = [
          ['no key', null, 401],
          ['a malformed key', { Authorization: 'Bearer nonsense' }, 401],
          ['a revoked key', fx.bearer(fx.keys.revoked), 401],
          ['an expired key', fx.bearer(fx.keys.expired), 401],
          ['a read key', fx.bearer(fx.env.aDev.read), 403],
          ['a read key with an owner\'s signature', { ...fx.as('aOwner', 'aDev')!, ...fx.bearer(fx.env.aDev.read) }, 403],
          ['an identity signed for another environment', fx.replay('aOwner', 'aProd', 'aDev'), 403],
        ];
        for (const [name, headers, status] of attempts) expect([name, (await call(route.method, route.url(seed), headers, route.body)).statusCode]).toEqual([name, status]);
        expect(await snapshot()).toBe(before);
      });

      it('a bare write key acts as an Admin, but is not the author of what people wrote', async () => {
        const res = await call(route.method, route.url(seed), fx.bearer(fx.env.aDev.write), route.body);
        expect(res.statusCode).toBe(route.method === 'PATCH' ? 403 : route.ok);
      });

      it('a rotated-in second key is as good as the first', async () => {
        const res = await call(route.method, route.url(seed), fx.bearer(fx.keys.rotated), route.body);
        expect(res.statusCode).toBe(route.method === 'PATCH' ? 403 : route.ok);
      });

      it('a role held in another environment does not carry over', async () => {
        // The Editor is a Viewer in A-Prod: there they can do only what a Viewer can
        const res = await call(route.method, route.url(prod), fx.as('aEditor', 'aProd'), route.body);
        const viewerMay = route.allowed.includes('aViewer') && route.allowed.includes('aEditor');
        const ownThere = route.method === 'PATCH' && route.allowed.includes('aEditor');
        expect(res.statusCode).toBe(viewerMay || ownThere ? route.ok : 403);
      });

      it('refuses a forged identity in production', async () => {
        await inProduction(async () => {
          const forged = { ...fx.bearer(fx.env.aDev.write), 'X-Loomwork-Actor': PEOPLE.aOwner.email, 'X-Loomwork-Actor-Id': PEOPLE.aOwner.id, 'X-Loomwork-Actor-Role': 'OWNER', 'X-Loomwork-Actor-Signature': 'v1=' + '0'.repeat(64) };
          const res = await call(route.method, route.url(seed), forged, route.body);
          expect(res.statusCode).toBe(403);
        });
      });
    });

    it('covers every notes route the API has', () => {
      const registered = (app as unknown as { routeInventory: Array<{ method: string; url: string }> }).routeInventory
        .filter((r) => /\/notes\/|\/content-notes\//.test(r.url) && !/submissions/.test(r.url) && r.method !== 'HEAD' && r.method !== 'OPTIONS')
        .map((r) => `${r.method} ${r.url}`)
        .sort();
      expect(registered).toEqual([...new Set(ROUTES.map((r) => r.documented))].sort());
    });
  });

  // -------------------------------------------------------------------------------------------------------
  describe('another environment, another tenant', () => {
    it.each([
      ['A-Prod', () => prod],
      ['tenant B', () => other],
    ] as Array<[string, () => Seed]>)('ids from %s answer exactly as ids that do not exist, and nothing changes', async (_name, foreign) => {
      const f = foreign();
      const key = fx.bearer(fx.env.aDev.write);
      const owner = fx.as('aOwner', 'aDev')!;
      const before = await snapshot();
      const pairs: Array<[Method, (page: string, note: string, reply: string) => string, object | undefined]> = [
        ['GET', (p) => `/v2/content/page/${p}/notes/`, undefined],
        ['POST', (p) => `/v2/content/page/${p}/notes/`, { type: 'bug', body: 'x' }],
        ['GET', (p, n) => `/v2/content/page/${p}/notes/${n}/`, undefined],
        ['PATCH', (p, n) => `/v2/content/page/${p}/notes/${n}/`, { body: 'x' }],
        ['POST', (p, n) => `/v2/content/page/${p}/notes/${n}/resolve/`, {}],
        ['POST', (p, n) => `/v2/content/page/${p}/notes/${n}/reopen/`, {}],
        ['DELETE', (p, n) => `/v2/content/page/${p}/notes/${n}/`, undefined],
        ['POST', (p, n) => `/v2/content/page/${p}/notes/${n}/replies/`, { body: 'x' }],
        ['PATCH', (p, n, r) => `/v2/content/page/${p}/notes/${n}/replies/${r}/`, { body: 'x' }],
        ['DELETE', (p, n, r) => `/v2/content/page/${p}/notes/${n}/replies/${r}/`, undefined],
      ];
      for (const [method, url, body] of pairs) {
        for (const headers of [key, owner]) {
          // Their item
          const theirs = await call(method, url(f.page, f.noteE, f.replyE), headers, body);
          const missing = await call(method, url(NO_SUCH, NO_SUCH, NO_SUCH), headers, body);
          expect([method, theirs.statusCode, theirs.body]).toEqual([method, 404, missing.body]);
          // Their note or reply under an item of ours
          if (url(seed.page, 'N', 'R').includes('N')) {
            const mixed = await call(method, url(seed.page, f.noteE, f.replyE), headers, body);
            expect([method, mixed.statusCode]).toEqual([method, 404]);
          }
        }
        // Our note, their reply
        if (url('P', 'N', 'R').includes('R')) expect((await call(method, url(seed.page, seed.noteE, f.replyE), key, body)).statusCode).toBe(404);
      }
      expect(await snapshot()).toBe(before);
    });

    it('a note is found only under its own item and type', async () => {
      const key = fx.bearer(fx.env.aDev.write);
      const second = await prisma.page.create({ data: { organizationId: fx.env.aDev.id, slug: 'second', status: 'DRAFT', versions: { create: [{ locale: 'en', versionNumber: 1, status: 'DRAFT', isDraft: true, title: 'Second', fields: {} }] } } });
      expect((await call('GET', `/v2/content/page/${second.id}/notes/${seed.noteE}/`, key)).statusCode).toBe(404);
      expect((await call('GET', `/v2/content/post/${seed.page}/notes/${seed.noteE}/`, key)).statusCode).toBe(404);
      expect((await call('GET', `/v2/content/media/${seed.page}/notes/`, key)).statusCode).toBe(400);
      expect((await call('POST', `/v2/content/page/${second.id}/notes/${seed.noteE}/resolve/`, key, {})).statusCode).toBe(404);
      expect((await prisma.contentNote.findUniqueOrThrow({ where: { id: seed.noteE } })).status).toBe('open');
    });

    it('counts and members are this environment\'s only', async () => {
      const summary = (await call('GET', '/v2/admin/content-notes/summary/?type=page', fx.bearer(fx.env.aDev.write))).json().data;
      expect(summary).toEqual([{ type: 'page', id: seed.page, slug: 'launch', page_type: 'landing', open: 2, open_bugs: 1 }]);
      const people = (await call('GET', '/v2/admin/content-notes/mentionable/', fx.bearer(fx.env.bDev.write))).json().data as Mentionable[];
      expect(people.map((p) => p.email)).toEqual([PEOPLE.bOwner.email]);
    });
  });

  // -------------------------------------------------------------------------------------------------------
  describe('mentions', () => {
    const editor = () => fx.as('aEditor', 'aDev')!;

    it('mails each mentioned member once, with a link that opens the note, and not the author', async () => {
      vi.stubEnv('ADMIN_PUBLIC_URL', 'https://admin.example/');
      const res = await call('POST', notesUrl(seed), editor(), { type: 'question', body: 'Can you check this?\nSecond line', mentions: [PEOPLE.aAdmin.email, 'VIEWER@a.test', PEOPLE.aAdmin.email, PEOPLE.aEditor.email] });
      expect(res.statusCode).toBe(201);
      const note = res.json().data;
      expect(res.json().mail).toBe('sent');
      expect(note.mentions).toEqual([PEOPLE.aAdmin.email, PEOPLE.aViewer.email, PEOPLE.aEditor.email]);
      expect(mail.map((m) => m.to)).toEqual([[PEOPLE.aAdmin.email], [PEOPLE.aViewer.email]]);
      expect(mail[0]!.subject).toBe(`${PEOPLE.aEditor.email} mentioned you on "Launch"`);
      expect(mail[0]!.text).toContain('Can you check this?\nSecond line');
      expect(mail[0]!.text).toContain(`https://admin.example/open/${fx.env.aDev.externalId}/content/pages/landing/launch?note=${note.id}`);
    });

    it.each([
      ['a member of another tenant', () => PEOPLE.bOwner.email],
      ['someone with no membership', () => PEOPLE.nobody.email],
      ['a super admin who is not a member', () => PEOPLE.superAdmin.email],
      ['an address nobody has', () => 'stranger@elsewhere.test'],
    ])('refuses to mention %s: nothing is saved, nothing is sent, and the answer is the same', async (_name, address) => {
      const before = await snapshot();
      for (const [url, body] of [
        [notesUrl(seed), { type: 'bug', body: 'x', mentions: [PEOPLE.aAdmin.email, address()] }],
        [notesUrl(seed, `${seed.noteE}/replies/`), { body: 'x', mentions: [address()] }],
      ] as Array<[string, object]>) {
        for (const headers of [editor(), fx.bearer(fx.env.aDev.write)]) {
          const res = await call('POST', url, headers, body);
          expect(res.statusCode).toBe(422);
          expect(res.json()).toMatchObject({ code: 'MENTION_NOT_A_MEMBER', message: 'Only members of this environment can be mentioned.' });
          expect(res.body).not.toContain(address());
        }
      }
      expect(await snapshot()).toBe(before);
      expect(mail).toEqual([]);
    });

    it('a member of A-Dev only cannot be mentioned in A-Prod by their role elsewhere', async () => {
      // Everyone of tenant A has a role in both; tenant B's owner has none in A
      const res = await call('POST', notesUrl(prod), fx.as('aOwner', 'aProd'), { type: 'bug', body: 'x', mentions: [PEOPLE.bOwner.email] });
      expect(res.statusCode).toBe(422);
    });

    it('refuses mentions when the members cannot be looked up, and still takes a note without them', async () => {
      setMembersSource(async () => null);
      const refused = await call('POST', notesUrl(seed), editor(), { type: 'bug', body: 'x', mentions: [PEOPLE.aAdmin.email] });
      expect(refused.statusCode).toBe(503);
      expect(refused.json().code).toBe('MEMBERS_UNAVAILABLE');
      expect((await call('GET', '/v2/admin/content-notes/mentionable/', editor())).statusCode).toBe(503);
      expect((await call('POST', notesUrl(seed), editor(), { type: 'bug', body: 'x' })).statusCode).toBe(201);
      expect((await call('POST', notesUrl(seed), editor(), { type: 'bug', body: 'x', mentions: [] })).statusCode).toBe(201);
      expect(mail).toEqual([]);
    });

    it('believes only a signed answer from the Admin UI', async () => {
      setMembersSource(null);
      vi.stubEnv('ADMIN_INTERNAL_URL', 'http://admin.internal:3801');
      vi.stubEnv('PROVISIONING_SECRET', 'access-fixture-provisioning-secret-0123456789');
      const answers: Array<(signature: string, body: string) => Response> = [];
      const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
        const next = answers.shift()!;
        return next(String(new Headers(init?.headers).get('x-loomwork-signature')), String(init?.body));
      });
      onTestFinished(() => fetchMock.mockRestore());
      const members = JSON.stringify({ members: [{ email: PEOPLE.aAdmin.email, name: 'Admin', role: 'ADMIN' }] });
      const { createHmac } = await import('node:crypto');
      const sign = (question: string, text: string) => `v1=${createHmac('sha256', 'access-fixture-provisioning-secret-0123456789').update(`members-answer:${question}:${text}`).digest('hex')}`;
      const body = { type: 'bug', body: 'x', mentions: [PEOPLE.aAdmin.email] };
      // Unsigned, wrongly signed, signed for another question, an error: all refused
      answers.push(() => new Response(members, { status: 200 }));
      answers.push(() => new Response(members, { status: 200, headers: { 'X-Loomwork-Signature': 'v1=' + 'a'.repeat(64) } }));
      answers.push(() => new Response(members, { status: 200, headers: { 'X-Loomwork-Signature': sign('t=1,v1=' + 'b'.repeat(64), members) } }));
      answers.push(() => new Response('nope', { status: 500 }));
      for (let i = 0; i < 4; i++) expect((await call('POST', notesUrl(seed), editor(), body)).statusCode).toBe(503);
      // Signed over this very question: believed
      answers.push((question) => new Response(members, { status: 200, headers: { 'X-Loomwork-Signature': sign(question, members) } }));
      expect((await call('POST', notesUrl(seed), editor(), body)).statusCode).toBe(201);
      const asked = fetchMock.mock.calls[0]!;
      expect(String(asked[0])).toBe('http://admin.internal:3801/api/internal/members');
      expect(JSON.parse(String(asked[1]!.body))).toEqual({ environment_id: fx.env.aDev.externalId });
    });

    it('a reply mails only people the thread has not mentioned before', async () => {
      const first = (await call('POST', notesUrl(seed), editor(), { type: 'bug', body: 'x', mentions: [PEOPLE.aAdmin.email] })).json().data;
      mail = [];
      const res = await call('POST', notesUrl(seed, `${first.id}/replies/`), fx.as('aViewer', 'aDev'), { body: 'And you two', mentions: [PEOPLE.aAdmin.email, PEOPLE.aOwner.email] });
      expect(res.statusCode).toBe(201);
      expect(mail.map((m) => m.to[0])).toEqual([PEOPLE.aOwner.email]);
      expect(mail[0]!.text).toContain('a reply to a review note');
      expect(res.json().data.replies.at(-1)).toMatchObject({ body: 'And you two', mentions: [PEOPLE.aAdmin.email, PEOPLE.aOwner.email], author: { email: PEOPLE.aViewer.email } });
    });

    it('editing sends no mail and keeps the mentions', async () => {
      const note = (await call('POST', notesUrl(seed), editor(), { type: 'bug', body: 'x', mentions: [PEOPLE.aAdmin.email] })).json().data;
      mail = [];
      const edited = await call('PATCH', notesUrl(seed, `${note.id}/`), editor(), { body: 'y', type: 'task' });
      expect(edited.json().data).toMatchObject({ body: 'y', type: 'task', mentions: [PEOPLE.aAdmin.email] });
      expect(edited.json().data.edited_at).not.toBeNull();
      expect((await call('PATCH', notesUrl(seed, `${note.id}/`), editor(), { mentions: [PEOPLE.aOwner.email] })).statusCode).toBe(400);
      expect(mail).toEqual([]);
    });

    it('says so when mail is not configured or the hourly limit is reached; the note is saved either way', async () => {
      setNoteMailer(null);
      const none = await call('POST', notesUrl(seed), editor(), { type: 'bug', body: 'x', mentions: [PEOPLE.aAdmin.email] });
      expect([none.statusCode, none.json().mail]).toEqual([201, 'not_configured']);
      setNoteMailer(async (m) => void mail.push(m));
      const { rateStore } = await import('../../src/shared/rate-limit/store.js');
      for (let i = 0; i < NOTE_MAIL_PER_HOUR; i++) await rateStore().hit(`note-mail:${fx.env.aDev.id}`, NOTE_MAIL_PER_HOUR, 3_600_000);
      const limited = await call('POST', notesUrl(seed, `${seed.noteV}/replies/`), editor(), { body: 'x', mentions: [PEOPLE.aAdmin.email] });
      expect([limited.statusCode, limited.json().mail]).toEqual([201, 'limited']);
      expect(mail).toEqual([]);
      // Another environment has its own allowance
      expect((await call('POST', notesUrl(prod), fx.as('aOwner', 'aProd'), { type: 'bug', body: 'x', mentions: [PEOPLE.aAdmin.email] })).json().mail).toBe('sent');
    });

    it('one person is mailed at most ten times an hour, whoever mentions them; others still get theirs', async () => {
      for (let i = 0; i < 10; i++) expect((await call('POST', notesUrl(seed), i % 2 ? editor() : fx.as('aViewer', 'aDev'), { type: 'other', body: `Note ${i}`, mentions: [PEOPLE.aAdmin.email] })).json().mail).toBe('sent');
      mail = [];
      const both = await call('POST', notesUrl(seed), editor(), { type: 'other', body: 'Eleventh', mentions: [PEOPLE.aAdmin.email, PEOPLE.aOwner.email] });
      expect([both.statusCode, both.json().mail]).toEqual([201, 'limited']);
      expect(mail.map((m) => m.to[0])).toEqual([PEOPLE.aOwner.email]);
    });

    it('one address that fails does not stop the mail to the others', async () => {
      setNoteMailer(async (m) => {
        if (m.to[0] === PEOPLE.aAdmin.email) throw new Error('mailbox full');
        mail.push(m);
      });
      const res = await call('POST', notesUrl(seed), editor(), { type: 'bug', body: 'x', mentions: [PEOPLE.aAdmin.email, PEOPLE.aOwner.email, PEOPLE.aViewer.email] });
      expect([res.statusCode, res.json().mail]).toEqual([201, 'sent']);
      expect(mail.map((m) => m.to[0])).toEqual([PEOPLE.aOwner.email, PEOPLE.aViewer.email]);
    });

    it('a failing mail server does not fail the note', async () => {
      setNoteMailer(async () => {
        throw new Error('smtp down');
      });
      const res = await call('POST', notesUrl(seed), editor(), { type: 'bug', body: 'x', mentions: [PEOPLE.aAdmin.email] });
      expect([res.statusCode, res.json().mail]).toEqual([201, 'none']);
    });

    it('the demo visitor sees people masked', async () => {
      await call('POST', notesUrl(seed), editor(), { type: 'bug', body: `Ask ${PEOPLE.aAdmin.email} about it`, mentions: [PEOPLE.aAdmin.email] });
      const visitor = { ...fx.as('demoVisitor', 'aDev')!, 'X-Loomwork-Mask-Personal-Data': 'true' };
      const list = await call('GET', notesUrl(seed), visitor);
      const people = await call('GET', '/v2/admin/content-notes/mentionable/', visitor);
      for (const res of [list, people]) {
        expect(res.statusCode).toBe(200);
        for (const person of Object.values(PEOPLE)) expect(res.body).not.toContain(person.email);
      }
      expect(list.json().data[0].body).toMatch(/^Ask .+ about it$/);
    });
  });

  // -------------------------------------------------------------------------------------------------------
  describe('notes and threads', () => {
    const key = () => fx.bearer(fx.env.aDev.write);
    const editor = () => fx.as('aEditor', 'aDev')!;

    it('creates a note with everything it can hold, and lists newest first with replies oldest first', async () => {
      const res = await call('POST', notesUrl(seed), editor(), { type: 'bug', body: '  Wrong heading  ', locale: 'en', version: 1, anchor: { field: 'fields.sections', block: '1' } });
      expect(res.statusCode).toBe(201);
      const note = res.json().data;
      expect(note).toMatchObject({ type: 'bug', status: 'open', body: 'Wrong heading', locale: 'en', version: 1, anchor: { field: 'fields.sections', block: '1' }, anchor_lost: null, mentions: [], replies: [], resolved_at: null, resolved_by: null, edited_at: null });
      expect(note.author).toEqual({ type: 'admin_user', id: PEOPLE.aEditor.id, email: PEOPLE.aEditor.email });
      await call('POST', notesUrl(seed, `${note.id}/replies/`), fx.as('aViewer', 'aDev'), { body: 'first' });
      await call('POST', notesUrl(seed, `${note.id}/replies/`), editor(), { body: 'second' });
      const list = (await call('GET', notesUrl(seed), key())).json().data;
      expect(list[0].id).toBe(note.id);
      expect(list[0].replies.map((r: { body: string }) => r.body)).toEqual(['first', 'second']);
      expect(list).toHaveLength(4);
    });

    it('filters by status, type and locale', async () => {
      const ids = async (query: string) => ((await call('GET', notesUrl(seed, query), key())).json().data as Array<{ id: string }>).map((n) => n.id).sort();
      expect(await ids('?status=open')).toEqual([seed.noteE, seed.noteV].sort());
      expect(await ids('?status=resolved')).toEqual([seed.resolved]);
      expect(await ids('?type=bug')).toEqual([seed.noteE]);
      expect(await ids('?locale=en')).toEqual([seed.noteE]);
      expect(await ids('?status=open&type=task')).toEqual([]);
      for (const bad of ['?status=closed', '?type=idea', '?locale=../en']) expect((await call('GET', notesUrl(seed, bad), key())).statusCode).toBe(400);
      // A parameter the route does not know (a cache-buster) is ignored
      expect(await ids('?status=open&_=1766150000&page_size=50')).toEqual([seed.noteE, seed.noteV].sort());
    });

    it.each([
      ['no body', { type: 'bug' }],
      ['an empty body', { type: 'bug', body: '   ' }],
      ['a body over 5,000 characters', { type: 'bug', body: 'x'.repeat(5001) }],
      ['no type', { body: 'x' }],
      ['an unknown type', { type: 'idea', body: 'x' }],
      ['a version without a locale', { type: 'bug', body: 'x', version: 1 }],
      ['a version that does not exist', { type: 'bug', body: 'x', locale: 'en', version: 9 }],
      ['a locale the item does not have', { type: 'bug', body: 'x', locale: 'fr' }],
      ['a malformed locale', { type: 'bug', body: 'x', locale: '../en' }],
      ['an anchor that is not a field path', { type: 'bug', body: 'x', anchor: { field: 'fields..price' } }],
      ['an anchor into the prototype', { type: 'bug', body: 'x', anchor: { field: '__proto__.x' } }],
      ['a block that is not a position', { type: 'bug', body: 'x', anchor: { field: 'fields.sections', block: '-1' } }],
      ['an unknown anchor key', { type: 'bug', body: 'x', anchor: { field: 'fields.price', path: 'x' } }],
      ['more than twenty mentions', { type: 'bug', body: 'x', mentions: Array.from({ length: 21 }, (_, i) => `p${i}@a.test`) }],
      ['a mention that is not an address', { type: 'bug', body: 'x', mentions: ['admin'] }],
      ['an unknown key', { type: 'bug', body: 'x', status: 'resolved' }],
      ['an author', { type: 'bug', body: 'x', author: { type: 'admin_user', id: 'usr_a_owner', email: 'owner@a.test' } }],
      ['an array', [{ type: 'bug', body: 'x' }]],
    ])('refuses a note with %s', async (_name, body) => {
      const before = await snapshot();
      const res = await call('POST', notesUrl(seed), editor(), body);
      expect(res.statusCode).toBe(400);
      expect(await snapshot()).toBe(before);
    });

    it.each([
      ['a field the item does not have', { field: 'fields.subtitle' }],
      ['a nested key that is not there', { field: 'fields.sections.heading' }],
      ['an inherited property', { field: 'fields.constructor' }],
      ['a block past the end of the list', { field: 'fields.sections', block: '2' }],
      ['a block on a field that is not a list', { field: 'fields.price', block: '0' }],
      ['a post field on a page', { field: 'body' }],
    ])('refuses an anchor on %s', async (_name, anchor) => {
      const res = await call('POST', notesUrl(seed), editor(), { type: 'bug', body: 'x', anchor });
      expect([res.statusCode, res.json().code]).toEqual([422, 'ANCHOR_NOT_FOUND']);
    });

    it('anchors on a page title, on post fields, and on collection item fields', async () => {
      expect((await call('POST', notesUrl(seed), editor(), { type: 'bug', body: 'x', anchor: { field: 'title' } })).statusCode).toBe(201);
      const org = fx.env.aDev.id;
      const author = await prisma.author.create({ data: { organizationId: org, slug: 'ada', firstName: 'Ada', lastName: 'Example', email: 'ada@example.test' } });
      const post = await prisma.post.create({ data: { organizationId: org, slug: 'news', authorId: author.id, versions: { create: [{ locale: 'en', versionNumber: 1, status: 'DRAFT', isDraft: true, title: 'News', body: '<p>x</p>' }] } } });
      const collection = await prisma.collection.create({ data: { organizationId: org, key: 'menu', name: 'Menu', schema: { fields: [] } } });
      const item = await prisma.collectionItem.create({ data: { organizationId: org, collectionId: collection.id, numericId: 1, versions: { create: [{ locale: 'en', versionNumber: 1, status: 'DRAFT', isDraft: true, fields: { name: 'Flat white' } }] } } });
      const add = (url: string, anchor: object) => call('POST', url, editor(), { type: 'bug', body: 'x', anchor });
      expect((await add(`/v2/content/post/${post.id}/notes/`, { field: 'body' })).statusCode).toBe(201);
      expect((await add(`/v2/content/post/${post.id}/notes/`, { field: 'fields.body' })).statusCode).toBe(422);
      expect((await add(`/v2/content/post/${post.id}/notes/`, { field: 'body', block: '0' })).statusCode).toBe(422);
      expect((await add(`/v2/content/collection_item/${item.id}/notes/`, { field: 'fields.name' })).statusCode).toBe(201);
      expect((await add(`/v2/content/collection_item/${item.id}/notes/`, { field: 'title' })).statusCode).toBe(422);
      expect((await call('GET', '/v2/admin/content-notes/summary/?type=post', key())).json().data).toEqual([{ type: 'post', id: post.id, slug: 'news', open: 1, open_bugs: 1 }]);
      expect((await call('GET', '/v2/admin/content-notes/summary/?type=collection_item', key())).json().data).toEqual([{ type: 'collection_item', id: item.id, collection: 'menu', item: 1, open: 1, open_bugs: 1 }]);
      expect((await call('GET', '/v2/admin/content-notes/summary/', key())).statusCode).toBe(400);
    });

    it('a note whose field or block is removed stays, as a whole-item note that says what it was on; reading stores nothing', async () => {
      const onPrice = seed.noteE;
      const onBlock = (await call('POST', notesUrl(seed), editor(), { type: 'bug', body: 'Second section', anchor: { field: 'fields.sections', block: '1' } })).json().data.id;
      const onList = (await call('POST', notesUrl(seed), editor(), { type: 'bug', body: 'The sections', anchor: { field: 'fields.sections' } })).json().data.id;
      // A later save drops the price and the second section
      await prisma.pageVersion.create({ data: { pageId: seed.page, locale: 'en', versionNumber: 2, status: 'DRAFT', isDraft: true, title: 'Launch', fields: { headline: 'Launch day', sections: [{ heading: 'One' }] } } });
      const before = await snapshot();
      const list = (await call('GET', notesUrl(seed), key())).json().data as Array<{ id: string; anchor: unknown; anchor_lost: unknown; body: string }>;
      const by = (id: string) => list.find((n) => n.id === id)!;
      expect(by(onPrice)).toMatchObject({ anchor: null, anchor_lost: { field: 'fields.price' }, body: 'The price is wrong' });
      expect(by(onBlock)).toMatchObject({ anchor: null, anchor_lost: { field: 'fields.sections', block: '1' } });
      expect(by(onList)).toMatchObject({ anchor: { field: 'fields.sections' }, anchor_lost: null });
      expect((await call('GET', notesUrl(seed, `${onPrice}/`), key())).json().data).toMatchObject({ anchor: null, anchor_lost: { field: 'fields.price' } });
      // Reading changed nothing in the database
      expect(await snapshot()).toBe(before);
      // The price comes back (a mistake corrected): the note is on it again
      await prisma.pageVersion.create({ data: { pageId: seed.page, locale: 'en', versionNumber: 3, status: 'DRAFT', isDraft: true, title: 'Launch', fields: { headline: 'x', price: '15', sections: [] } } });
      expect((await call('GET', notesUrl(seed, `${onPrice}/`), key())).json().data).toMatchObject({ anchor: { field: 'fields.price' }, anchor_lost: null });
      expect((await call('GET', notesUrl(seed, `${onBlock}/`), key())).json().data).toMatchObject({ anchor: null, anchor_lost: { field: 'fields.sections', block: '1' } });
    });

    it('a note with no locale is judged by the default locale, not by whichever locale was saved most', async () => {
      await prisma.organization.update({ where: { id: fx.env.aDev.id }, data: { settings: { locales: ['en', 'fr'], default_locale: 'en' } } });
      // French is many versions ahead and has one section; English has two
      await prisma.pageVersion.create({ data: { pageId: seed.page, locale: 'fr', versionNumber: 9, status: 'DRAFT', isDraft: true, title: 'Lancement', fields: { headline: 'Jour J', sections: [{ heading: 'Un' }] } } });
      const second = await call('POST', notesUrl(seed), editor(), { type: 'bug', body: 'Second section', anchor: { field: 'fields.sections', block: '1' } });
      expect(second.statusCode).toBe(201);
      expect((await call('GET', notesUrl(seed, `${second.json().data.id}/`), key())).json().data.anchor).toEqual({ field: 'fields.sections', block: '1' });
      // Said to be about French, it is judged by French
      expect((await call('POST', notesUrl(seed), editor(), { type: 'bug', body: 'x', locale: 'fr', anchor: { field: 'fields.sections', block: '1' } })).statusCode).toBe(422);
      expect((await call('POST', notesUrl(seed), editor(), { type: 'bug', body: 'x', locale: 'fr', anchor: { field: 'fields.sections', block: '0' } })).statusCode).toBe(201);
    });

    it('the type decides which fields exist: an empty one takes a note, one taken out of the type loses its notes', async () => {
      const type = await prisma.pageType.findFirstOrThrow({ where: { organizationId: fx.env.aDev.id, slug: 'landing' } });
      const define = (keys: string[]) => prisma.pageType.update({ where: { id: type.id }, data: { schema: { fields: keys.map((key) => ({ key, name: key, type: 'short_text' })) } } });
      await define(['headline', 'price', 'subtitle', 'sections']);
      // Defined, never filled in
      const onEmpty = await call('POST', notesUrl(seed), editor(), { type: 'task', body: 'Add a subtitle', anchor: { field: 'fields.subtitle' } });
      expect(onEmpty.statusCode).toBe(201);
      // Not defined
      expect((await call('POST', notesUrl(seed), editor(), { type: 'task', body: 'x', anchor: { field: 'fields.byline' } })).statusCode).toBe(422);
      // The price leaves the type; the saved content still holds "12"
      await define(['headline', 'subtitle', 'sections']);
      const list = (await call('GET', notesUrl(seed), key())).json().data as Array<{ id: string; anchor: unknown; anchor_lost: unknown }>;
      expect(list.find((n) => n.id === seed.noteE)).toMatchObject({ anchor: null, anchor_lost: { field: 'fields.price' } });
      expect(await prisma.contentNote.findUniqueOrThrow({ where: { id: seed.noteE } })).toMatchObject({ anchorField: 'fields.price' });
      expect(list.find((n) => n.id === onEmpty.json().data.id)).toMatchObject({ anchor: { field: 'fields.subtitle' }, anchor_lost: null });
      expect((await call('POST', notesUrl(seed), editor(), { type: 'bug', body: 'x', anchor: { field: 'fields.price' } })).statusCode).toBe(422);
    });

    it('resolve and reopen: who and when are kept, a resolved note takes no replies, and repeating changes nothing', async () => {
      const resolved = await call('POST', notesUrl(seed, `${seed.noteV}/resolve/`), editor(), {});
      expect(resolved.json().data).toMatchObject({ status: 'resolved', resolved_by: { email: PEOPLE.aEditor.email } });
      const at = resolved.json().data.resolved_at;
      expect(at).not.toBeNull();
      const again = await call('POST', notesUrl(seed, `${seed.noteV}/resolve/`), fx.as('aAdmin', 'aDev'), {});
      expect(again.json().data).toMatchObject({ status: 'resolved', resolved_at: at, resolved_by: { email: PEOPLE.aEditor.email } });
      const reply = await call('POST', notesUrl(seed, `${seed.noteV}/replies/`), editor(), { body: 'late' });
      expect([reply.statusCode, reply.json().code]).toEqual([409, 'NOTE_RESOLVED']);
      const reopened = await call('POST', notesUrl(seed, `${seed.noteV}/reopen/`), editor(), {});
      expect(reopened.json().data).toMatchObject({ status: 'open', resolved_at: null, resolved_by: null });
      expect((await call('POST', notesUrl(seed, `${seed.noteV}/replies/`), editor(), { body: 'now' })).statusCode).toBe(201);
      expect((await call('POST', notesUrl(seed, `${seed.noteV}/resolve/`), editor(), { comment: 'x' })).statusCode).toBe(400);
    });

    it('two people resolving at once: one resolution, announced once', async () => {
      const trigger = vi.spyOn(WebhooksService.prototype, 'trigger').mockResolvedValue();
      onTestFinished(() => trigger.mockRestore());
      const results = await Promise.all([
        call('POST', notesUrl(seed, `${seed.noteV}/resolve/`), editor(), {}),
        call('POST', notesUrl(seed, `${seed.noteV}/resolve/`), fx.as('aAdmin', 'aDev'), {}),
        call('POST', notesUrl(seed, `${seed.noteV}/resolve/`), fx.as('aOwner', 'aDev'), {}),
      ]);
      expect(results.map((r) => r.statusCode)).toEqual([200, 200, 200]);
      expect(new Set(results.map((r) => r.json().data.resolved_by.email)).size).toBe(1);
      expect(trigger.mock.calls.filter((c) => c[1] === 'note.resolved')).toHaveLength(1);
    });

    it('deleting a note takes its replies; deleting a reply leaves the note', async () => {
      expect((await call('DELETE', notesUrl(seed, `${seed.noteE}/replies/${seed.replyE}/`), key())).statusCode).toBe(204);
      expect((await call('GET', notesUrl(seed, `${seed.noteE}/`), key())).json().data.replies).toEqual([]);
      expect((await call('DELETE', notesUrl(seed, `${seed.noteE}/replies/${seed.replyE}/`), key())).statusCode).toBe(404);
      await call('POST', notesUrl(seed, `${seed.noteE}/replies/`), editor(), { body: 'x' });
      expect((await call('DELETE', notesUrl(seed, `${seed.noteE}/`), key())).statusCode).toBe(204);
      expect(await prisma.contentNoteReply.count({ where: { noteId: seed.noteE } })).toBe(0);
      expect((await call('DELETE', notesUrl(seed, `${seed.noteE}/`), key())).statusCode).toBe(404);
    });

    it('a key is the author of what it writes, and only of that', async () => {
      const mine = (await call('POST', notesUrl(seed), key(), { type: 'task', body: 'From a script' })).json().data;
      expect(mine.author.type).toBe('api_key');
      expect(JSON.stringify(mine.author)).not.toContain(fx.env.aDev.write);
      expect((await call('PATCH', notesUrl(seed, `${mine.id}/`), key(), { body: 'Edited by the script' })).statusCode).toBe(200);
      expect((await call('PATCH', notesUrl(seed, `${mine.id}/`), fx.bearer(fx.keys.rotated), { body: 'Another key' })).statusCode).toBe(403);
      expect((await call('PATCH', notesUrl(seed, `${mine.id}/`), fx.as('aOwner', 'aDev'), { body: 'An owner' })).statusCode).toBe(403);
    });

    it('holds at most 500 notes on an item and 200 replies on a note', async () => {
      const base = { organizationId: fx.env.aDev.id, contentType: 'PAGE' as const, contentId: seed.page, type: 'other', body: 'x', author: { type: 'system', id: 'seed' } };
      await prisma.contentNote.createMany({ data: Array.from({ length: 497 }, () => base) });
      const full = await call('POST', notesUrl(seed), editor(), { type: 'bug', body: 'x' });
      expect([full.statusCode, full.json().code]).toEqual([409, 'TOO_MANY_NOTES']);
      await prisma.contentNoteReply.createMany({ data: Array.from({ length: 199 }, () => ({ noteId: seed.noteE, body: 'x', author: { type: 'system', id: 'seed' } })) });
      const reply = await call('POST', notesUrl(seed, `${seed.noteE}/replies/`), editor(), { body: 'x' });
      expect([reply.statusCode, reply.json().code]).toEqual([409, 'TOO_MANY_REPLIES']);
    });

    it('writes are counted per person, not per address: sixty in ten minutes, and one person\'s limit is not another\'s', async () => {
      // Everyone behind the Admin UI comes from its one address
      const same = (method: Method, url: string, headers: Record<string, string>, payload?: object) => app.inject({ method, url, headers, remoteAddress: '10.71.250.1', ...(payload && { payload }) });
      const viewer = fx.as('aViewer', 'aDev')!;
      const statuses: number[] = [];
      for (let i = 0; i < 61; i++) statuses.push((await same('POST', notesUrl(seed), viewer, { type: 'other', body: `n${i}` })).statusCode);
      expect(statuses.slice(0, 60).every((c) => c === 201)).toBe(true);
      expect(statuses[60]).toBe(429);
      // Each kind of write has its own count: they can still reply
      expect((await same('POST', notesUrl(seed, `${seed.noteE}/replies/`), viewer, { body: 'a reply' })).statusCode).toBe(201);
      // The Editor, from the same address, is not held back by it; nor is reading
      expect((await same('POST', notesUrl(seed), editor(), { type: 'other', body: 'still fine' })).statusCode).toBe(201);
      expect((await same('GET', notesUrl(seed), viewer)).statusCode).toBe(200);
      // The same person in another environment has their own count
      expect((await same('POST', notesUrl(prod), fx.as('aViewer', 'aProd')!, { type: 'other', body: 'x' })).statusCode).toBe(201);
    }, 60_000);

    it('a page without a type has notes like any other, and is found by the editor\'s address for it', async () => {
      const page = await prisma.page.create({ data: { organizationId: fx.env.aDev.id, slug: 'about.us', status: 'DRAFT', versions: { create: [{ locale: 'en', versionNumber: 1, status: 'DRAFT', isDraft: true, title: 'About', fields: { body: 'Hello' } }] } } });
      const found = await call('GET', '/v2/admin/content-items/?type=page&page_type=*&slug=about.us&page_size=1', key());
      expect(found.json().data).toMatchObject([{ id: page.id, page_type: null }]);
      // A typed page is not "typeless"
      expect((await call('GET', '/v2/admin/content-items/?type=page&page_type=*&slug=launch', key())).json().data).toEqual([]);
      vi.stubEnv('ADMIN_PUBLIC_URL', 'https://admin.example');
      const res = await call('POST', `/v2/content/page/${page.id}/notes/`, editor(), { type: 'bug', body: 'x', anchor: { field: 'fields.body' }, mentions: [PEOPLE.aAdmin.email] });
      expect(res.statusCode).toBe(201);
      expect(mail[0]!.text).toContain(`https://admin.example/open/${fx.env.aDev.externalId}/content/pages/*/about.us?note=${res.json().data.id}`);
      expect((await call('GET', '/v2/admin/content-notes/summary/?type=page', key())).json().data).toContainEqual({ type: 'page', id: page.id, slug: 'about.us', page_type: null, open: 1, open_bugs: 1 });
    });

    it('text is kept as text', async () => {
      const body = '<script>alert(1)</script> & "quotes" {{name}} @everyone\n\tindented';
      const note = (await call('POST', notesUrl(seed), editor(), { type: 'other', body })).json().data;
      expect(note.body).toBe(body);
    });
  });

  // -------------------------------------------------------------------------------------------------------
  describe('nowhere else', () => {
    it('delivery routes never carry notes, with any key, preview or not', async () => {
      await prisma.page.update({ where: { id: seed.page }, data: { status: 'PUBLISHED', publishedAt: new Date() } });
      await prisma.pageVersion.updateMany({ where: { pageId: seed.page }, data: { isDraft: false, status: 'PUBLISHED' } });
      const read = await call('GET', `/v2/pages/landing/launch/?auth_token=${fx.env.aDev.read}`, null);
      const list = await call('GET', `/v2/pages/landing/?auth_token=${fx.env.aDev.read}`, null);
      const preview = await call('GET', '/v2/pages/landing/launch/?preview=1', fx.bearer(fx.env.aDev.write));
      const items = await call('GET', '/v2/admin/content-items/?type=page', fx.bearer(fx.env.aDev.write));
      for (const res of [read, list, preview, items]) {
        expect(res.statusCode).toBe(200);
        expect(res.body).not.toContain('The price is wrong');
        expect(res.body).not.toMatch(/"notes?"/);
      }
    });

    it('audit entries name the note and who, never the text or the addresses', async () => {
      setAuditWriter(new AuditWriter({ sink: prismaAuditSink, flushIntervalMs: 60_000 }));
      onTestFinished(() => setAuditWriter(null));
      const editor = fx.as('aEditor', 'aDev')!;
      const note = (await call('POST', notesUrl(seed), editor, { type: 'bug', body: 'A very private remark', mentions: [PEOPLE.aAdmin.email] })).json().data;
      await call('PATCH', notesUrl(seed, `${note.id}/`), editor, { body: 'Another private remark' });
      const reply = (await call('POST', notesUrl(seed, `${note.id}/replies/`), editor, { body: 'A private reply' })).json().reply_id;
      await call('PATCH', notesUrl(seed, `${note.id}/replies/${reply}/`), editor, { body: 'Private again' });
      await call('POST', notesUrl(seed, `${note.id}/resolve/`), editor, {});
      await call('POST', notesUrl(seed, `${note.id}/reopen/`), editor, {});
      await call('DELETE', notesUrl(seed, `${note.id}/replies/${reply}/`), fx.as('aAdmin', 'aDev'));
      await call('DELETE', notesUrl(seed, `${note.id}/`), fx.as('aAdmin', 'aDev'));
      await call('DELETE', notesUrl(seed, `${seed.noteV}/`), fx.as('aViewer', 'aDev'));
      await getAuditWriter().flush();
      const events = await prisma.auditEvent.findMany({ where: { organizationId: fx.env.aDev.id }, orderBy: { timestamp: 'asc' } });
      expect(events.map((e) => [e.action, e.outcome])).toEqual([
        ['content.note.created', 'success'],
        ['content.note.updated', 'success'],
        ['content.note.reply_created', 'success'],
        ['content.note.reply_updated', 'success'],
        ['content.note.resolved', 'success'],
        ['content.note.reopened', 'success'],
        ['content.note.reply_deleted', 'success'],
        ['content.note.deleted', 'success'],
        ['access.denied', 'denied'],
      ]);
      expect(events[1]).toMatchObject({ actorLabel: PEOPLE.aEditor.email, resourceType: 'content_note', resourceId: note.id });
      const text = JSON.stringify(events);
      expect(text).not.toMatch(/private/i);
      // Field names and counts are recorded ({ mentions: 1 }), never who. The mentioned person appears only where they acted themselves (the two deletes)
      expect(events.filter((e) => JSON.stringify(e).includes(PEOPLE.aAdmin.email)).map((e) => e.action)).toEqual(['content.note.reply_deleted', 'content.note.deleted']);
    });

    it('webhooks get the note without its text or addresses; hooks get the text', async () => {
      const trigger = vi.spyOn(WebhooksService.prototype, 'trigger').mockResolvedValue();
      onTestFinished(() => trigger.mockRestore());
      const editor = fx.as('aEditor', 'aDev')!;
      const note = (await call('POST', notesUrl(seed), editor, { type: 'bug', body: 'Secret plans', anchor: { field: 'fields.price' }, mentions: [PEOPLE.aAdmin.email] })).json().data;
      await call('POST', notesUrl(seed, `${note.id}/replies/`), editor, { body: 'A reply' });
      await call('PATCH', notesUrl(seed, `${note.id}/`), editor, { body: 'Edited' });
      await call('POST', notesUrl(seed, `${note.id}/resolve/`), editor, {});
      await call('POST', notesUrl(seed, `${note.id}/reopen/`), editor, {});
      expect(trigger.mock.calls.map((c) => [c[0], c[1]])).toEqual([[fx.env.aDev.id, 'note.created'], [fx.env.aDev.id, 'note.resolved']]);
      expect(trigger.mock.calls[0]![2]).toEqual({
        type: 'note', id: note.id, note_type: 'bug', status: 'open', anchor: { field: 'fields.price' }, locale: null,
        content: { type: 'page', id: seed.page, title: 'Launch' },
        actor: { type: 'admin_user', id: PEOPLE.aEditor.id, email: PEOPLE.aEditor.email },
      });
      expect(JSON.stringify(trigger.mock.calls)).not.toMatch(/Secret plans|Edited|admin@a\.test/);
      expect(trigger.mock.calls[1]![2]).toMatchObject({ id: note.id, status: 'resolved' });
    });

    it('a subscribed webhook is queued for note events, and for note.all', async () => {
      const hook = (name: string, events: string[]) =>
        prisma.webhook.create({ data: { organizationId: fx.env.aDev.id, name, url: `https://hooks.example/${name}`, secret: 's'.repeat(32), events: events as never, isActive: true } });
      const created = await hook('created', ['NOTE_CREATED']);
      const all = await hook('all', ['NOTE_ALL']);
      await hook('pages', ['PAGE_PUBLISHED']);
      await prisma.webhook.create({ data: { organizationId: fx.env.bDev.id, name: 'theirs', url: 'https://hooks.example/theirs', secret: 's'.repeat(32), events: ['NOTE_ALL'], isActive: true } });
      queued.mockClear();
      const editor = fx.as('aEditor', 'aDev')!;
      const note = (await call('POST', notesUrl(seed), editor, { type: 'bug', body: 'Not for a receiver' })).json().data;
      const sent = () => queued.mock.calls.map((c) => [(c[1] as { webhookId: string }).webhookId, (c[1] as { payload: { event: string } }).payload.event]).sort();
      expect(sent()).toEqual([[all.id, 'note.created'], [created.id, 'note.created']].sort());
      queued.mockClear();
      await call('POST', notesUrl(seed, `${note.id}/resolve/`), editor, {});
      expect(sent()).toEqual([[all.id, 'note.resolved']]);
      expect(JSON.stringify(queued.mock.calls)).not.toContain('Not for a receiver');
    });

    it('hooks are told about a new and a resolved note, with the text', async () => {
      const runner = await import('../../src/shared/hooks/runner.js');
      const after = vi.spyOn(runner, 'runAfter').mockResolvedValue();
      onTestFinished(() => after.mockRestore());
      const editor = fx.as('aEditor', 'aDev')!;
      const note = (await call('POST', notesUrl(seed), editor, { type: 'task', body: 'Add alt text', anchor: { field: 'fields.headline' } })).json().data;
      await call('POST', notesUrl(seed, `${note.id}/resolve/`), editor, {});
      await call('POST', notesUrl(seed, `${note.id}/resolve/`), editor, {});
      expect(after.mock.calls.map((c) => c[0].event)).toEqual(['notes:note:after_create', 'notes:note:after_resolve']);
      expect(after.mock.calls[0]![0]).toMatchObject({
        organizationId: fx.env.aDev.id,
        target: { note_id: note.id, note_type: 'task', status: 'open', content_type: 'page', content_id: seed.page },
        input: { body: 'Add alt text', anchor: { field: 'fields.headline' }, locale: null },
        actor: { type: 'admin_user', email: PEOPLE.aEditor.email },
      });
    });

    it('a content export has no notes; a complete backup has their text and no people; a Replace restore puts them back', async () => {
      const { exportPackage } = await import('../../src/modules/transfer/export.service.js');
      const { importPackage } = await import('../../src/modules/transfer/import.service.js');
      const org = fx.env.aDev.id;
      await call('POST', notesUrl(seed, `${seed.noteE}/replies/`), fx.as('aViewer', 'aDev'), { body: 'Me too', mentions: [PEOPLE.aAdmin.email] });
      const plain = await exportPackage(org, { includeMedia: 'inline' });
      expect(JSON.stringify(plain)).not.toContain('The price is wrong');
      expect(plain.notes).toBeUndefined();
      const backup = await exportPackage(org, { includeMedia: 'inline', complete: true });
      expect(backup.notes).toHaveLength(3);
      const packed = backup.notes!.find((n) => n.body === 'The price is wrong')!;
      expect(packed).toEqual({
        ref: seed.noteE, content_type: 'page', page_type: 'landing', slug: 'launch', type: 'bug', body: 'The price is wrong', status: 'open', locale: 'en', version: null,
        anchor: { field: 'fields.price' }, resolved_at: null, edited_at: null, created_at: expect.any(String),
        replies: [{ ref: seed.replyE, body: 'Looking', edited_at: null, created_at: expect.any(String) }, { ref: expect.any(String), body: 'Me too', edited_at: null, created_at: expect.any(String) }],
      });
      // No person anywhere in an unencrypted package: no address, no user id, no key id
      const text = JSON.stringify(backup);
      for (const person of Object.values(PEOPLE)) {
        expect(text).not.toContain(person.email);
        expect(text).not.toContain(person.id);
      }
      expect(text).not.toContain(seed.page);

      // Since the backup: a note added, one deleted
      await call('POST', notesUrl(seed), fx.bearer(fx.env.aDev.write), { type: 'bug', body: 'Written after the backup' });
      await prisma.contentNote.delete({ where: { id: seed.noteV } });
      const report = await importPackage(org, JSON.parse(JSON.stringify(backup)), { mode: 'replace' });
      const page = await prisma.page.findFirstOrThrow({ where: { organizationId: org, slug: 'launch', deletedAt: null } });
      expect(page.id).not.toBe(seed.page);
      const notes = await prisma.contentNote.findMany({ where: { organizationId: org }, include: { replies: { orderBy: { createdAt: 'asc' } } }, orderBy: { createdAt: 'asc' } });
      expect(notes.map((n) => [n.body, n.contentId, n.status]).sort()).toEqual([
        ['Add alt text', page.id, 'resolved'],
        ['Is this the final headline?', page.id, 'open'],
        ['The price is wrong', page.id, 'open'],
      ]);
      const price = notes.find((n) => n.body === 'The price is wrong')!;
      // Their own ids are kept; who wrote them is not in the file
      expect(price).toMatchObject({ id: seed.noteE, anchorField: 'fields.price', locale: 'en', mentions: [], author: { type: 'system', id: 'restored' } });
      expect(price.replies.map((r) => [r.id === seed.replyE, r.body, r.mentions, r.author])).toEqual([[true, 'Looking', [], { type: 'system', id: 'restored' }], [false, 'Me too', [], { type: 'system', id: 'restored' }]]);
      expect(notes.find((n) => n.status === 'resolved')).toMatchObject({ resolvedBy: { type: 'system', id: 'restored' } });
      expect(JSON.stringify(report)).toMatch(/3 review notes\./);
      // Nobody is the author of a restored note: no one can edit it as their own
      expect((await call('PATCH', `/v2/content/page/${page.id}/notes/${seed.noteE}/`, fx.as('aEditor', 'aDev'), { body: 'x' })).statusCode).toBe(403);
      expect((await call('PATCH', `/v2/content/page/${page.id}/notes/${seed.noteE}/`, fx.bearer(fx.env.aDev.write), { body: 'x' })).statusCode).toBe(403);
      // Other environments' notes were not touched
      expect(await prisma.contentNote.count({ where: { organizationId: fx.env.aProd.id } })).toBe(3);
      expect((await call('GET', `/v2/content/page/${page.id}/notes/`, fx.bearer(fx.env.aDev.write))).json().data).toHaveLength(3);
    });

    it('an encrypted backup carries who wrote and who was mentioned, and gives them back in the environment it was made in', async () => {
      const { createBackup, getBackupPackage, restoreBackup } = await import('../../src/modules/transfer/backup.service.js');
      const { resetStorageDriver } = await import('../../src/shared/storage/index.js');
      const { memoryStorage } = await import('./fixtures.js');
      resetStorageDriver(memoryStorage().driver);
      onTestFinished(() => resetStorageDriver(undefined));
      const org = fx.env.aDev.id;
      const password = 'correct horse battery staple';
      await call('POST', notesUrl(seed, `${seed.noteE}/replies/`), fx.as('aViewer', 'aDev'), { body: 'Me too', mentions: [PEOPLE.aAdmin.email] });
      await prisma.contentNote.update({ where: { id: seed.noteE }, data: { mentions: [PEOPLE.aOwner.email] } });
      const backup = await createBackup(org, { includeMedia: false, level: 'everything', password, cost: { n: 2 ** 14 } });
      const stored = JSON.stringify(await getBackupPackage(org, backup.id));
      for (const person of Object.values(PEOPLE)) expect(stored).not.toContain(person.email);

      await prisma.contentNote.deleteMany({ where: { organizationId: org } });
      const without = await restoreBackup(org, backup.id, { safetyBackup: false });
      expect((await prisma.contentNote.findUniqueOrThrow({ where: { id: seed.noteE } })).author).toEqual({ type: 'system', id: 'restored' });
      expect(JSON.stringify(without)).toMatch(/Encrypted/);

      const report = await restoreBackup(org, backup.id, { password, safetyBackup: false });
      const note = await prisma.contentNote.findUniqueOrThrow({ where: { id: seed.noteE }, include: { replies: { orderBy: { createdAt: 'asc' } } } });
      expect(note).toMatchObject({ author: { type: 'admin_user', id: PEOPLE.aEditor.id, email: PEOPLE.aEditor.email }, mentions: [PEOPLE.aOwner.email], resolvedBy: null });
      expect(note.replies.map((r) => [(r.author as { email: string }).email, r.mentions])).toEqual([[PEOPLE.aEditor.email, []], [PEOPLE.aViewer.email, [PEOPLE.aAdmin.email]]]);
      expect(await prisma.contentNote.findUniqueOrThrow({ where: { id: seed.resolved } })).toMatchObject({ status: 'resolved', resolvedBy: { type: 'admin_user', email: PEOPLE.aEditor.email } });
      expect(JSON.stringify(report)).toMatch(/the people of 3 review notes/);
      // The author is the author again
      const page = await prisma.page.findFirstOrThrow({ where: { organizationId: org, slug: 'launch', deletedAt: null } });
      expect((await call('PATCH', `/v2/content/page/${page.id}/notes/${seed.noteE}/`, fx.as('aEditor', 'aDev'), { body: 'Mine again' })).statusCode).toBe(200);
    }, 60_000);

    it('a Replace from a package without notes leaves none pointing at content that is gone, and says so', async () => {
      const { exportPackage } = await import('../../src/modules/transfer/export.service.js');
      const { importPackage } = await import('../../src/modules/transfer/import.service.js');
      const org = fx.env.aDev.id;
      const plain = JSON.parse(JSON.stringify(await exportPackage(org, { includeMedia: 'inline' })));
      const report = await importPackage(org, plain, { mode: 'replace' });
      expect(await prisma.contentNote.count({ where: { organizationId: org } })).toBe(0);
      expect(await prisma.contentNoteReply.count({ where: { id: seed.replyE } })).toBe(0);
      expect(report.warnings.join(' ')).toMatch(/3 review notes on the replaced content were deleted with it/);
      expect(await prisma.contentNote.count({ where: { organizationId: fx.env.aProd.id } })).toBe(3);
      // A merge deletes no content, and no notes
      const again = await importPackage(fx.env.aProd.id, JSON.parse(JSON.stringify(await exportPackage(fx.env.aProd.id, { includeMedia: 'inline' }))), { mode: 'merge' });
      expect(await prisma.contentNote.count({ where: { organizationId: fx.env.aProd.id } })).toBe(3);
      expect(again.warnings.join(' ')).not.toMatch(/review note/);
    });

    it('a restore takes nothing on trust from the file', async () => {
      const { exportPackage } = await import('../../src/modules/transfer/export.service.js');
      const { importPackage } = await import('../../src/modules/transfer/import.service.js');
      const org = fx.env.aDev.id;
      const backup = JSON.parse(JSON.stringify(await exportPackage(org, { includeMedia: 'inline', complete: true })));
      const good = backup.notes[0];
      const theirs = prod.noteE;
      backup.notes = [
        { ...good, ref: 'kept0000000000000000000a', body: 'Kept', author: { type: 'admin_user', id: PEOPLE.aOwner.id, email: PEOPLE.aOwner.email }, mentions: ['a@a.test'], anchor: { field: '__proto__.polluted' }, version: 2 ** 40, replies: [{ ref: '../../x', body: 'ok', author: { type: 'admin_user', id: 'u', email: 'x@a.test' } }, { body: '' }, 'junk'] },
        // An id that another environment's note already has: the note is restored under a new id, theirs is untouched
        { ...good, ref: theirs, body: 'Not theirs' },
        { ...good, ref: 'kept0000000000000000000a', body: 'Same ref twice' },
        { ...good, body: 'Unknown type', type: 'rant' },
        { ...good, body: '' },
        { ...good, body: 'Another item', slug: 'not-in-the-package' },
        { ...good, body: 'Another kind', content_type: 'media' },
        'junk',
        null,
      ];
      const report = await importPackage(org, backup, { mode: 'replace', allowDamaged: true });
      const notes = await prisma.contentNote.findMany({ where: { organizationId: org }, include: { replies: true }, orderBy: { body: 'asc' } });
      expect(notes.map((n) => n.body)).toEqual(['Kept', 'Not theirs', 'Same ref twice']);
      // People named in the notes section itself are ignored: that is not where they travel
      expect(notes[0]).toMatchObject({ id: 'kept0000000000000000000a', anchorField: null, versionNumber: null, mentions: [], author: { type: 'system', id: 'restored' } });
      expect(notes[0]!.replies).toMatchObject([{ body: 'ok', author: { type: 'system', id: 'restored' } }]);
      expect(notes[0]!.replies[0]!.id).not.toContain('..');
      expect(notes[1]!.id).not.toBe(theirs);
      expect(notes[2]!.id).not.toBe('kept0000000000000000000a');
      expect(await prisma.contentNote.findUniqueOrThrow({ where: { id: theirs } })).toMatchObject({ organizationId: fx.env.aProd.id, body: 'The price is wrong' });
      expect(JSON.stringify(report)).toMatch(/3 review notes\./);
      expect(JSON.stringify(report)).toMatch(/1 review note left out/);
    });

    it('deleting an item for good deletes its notes; the trash keeps them', async () => {
      await prisma.page.update({ where: { id: seed.page }, data: { deletedAt: new Date() } });
      expect((await call('GET', notesUrl(seed), fx.bearer(fx.env.aDev.write))).statusCode).toBe(404);
      expect(await prisma.contentNote.count({ where: { contentId: seed.page } })).toBe(3);
      expect((await call('GET', '/v2/admin/content-notes/summary/?type=page', fx.bearer(fx.env.aDev.write))).json().data).toEqual([]);
      await hardDeleteById(fx.env.aDev.id, 'PAGE', seed.page);
      expect(await prisma.contentNote.count({ where: { contentId: seed.page } })).toBe(0);
      expect(await prisma.contentNoteReply.count({ where: { id: seed.replyE } })).toBe(0);
      expect(await prisma.contentNote.count({ where: { contentId: prod.page } })).toBe(3);
    });
  });
});
