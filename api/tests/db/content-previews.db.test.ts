/**
 * Preview links, as the Admin UI's screens need them (spec 083, step 3), against the real database. What the links
 * themselves guarantee (codes, passes, locks, tokens out of the audit log) is in `preview.db.test.ts`.
 */
import { describe, it, expect, beforeEach, afterAll, afterEach } from 'vitest';
import { prisma } from '../../src/shared/database/client.js';
import { buildApp } from '../../src/app.js';
import { previewService, setPreviewMailer, CODES_PER_ADDRESS_PER_DAY, LINK_PASSWORD_FAILURES } from '../../src/modules/preview/preview.service.js';
import { signVisitor } from '../../src/modules/preview/visitor.js';
import { AuditWriter, prismaAuditSink, setAuditWriter, getAuditWriter } from '../../src/shared/audit/writer.js';
import { ACCESS_SECRET, createAccessFixture, type AccessFixture, type PersonName, type EnvName } from './fixtures.js';

const app = await buildApp({ logger: false });
await app.ready();
afterAll(() => app.close());

const ADDRESS_SETTINGS = ['PREVIEW_BASE_URL', 'ADMIN_PUBLIC_URL', 'ADMIN_URL', 'API_PUBLIC_URL'] as const;

describe('preview links for the Admin UI (database)', () => {
  let fx: AccessFixture;
  let pageId: string;
  let ip = 0;
  let mail: { to: string; subject: string; text: string }[] = [];
  const saved: Record<string, string | undefined> = {};

  const call = (person: PersonName | 'key', method: 'GET' | 'POST' | 'DELETE' | 'PATCH', url: string, payload?: unknown, env: EnvName = 'aDev') =>
    app.inject({ method, url, headers: person === 'key' ? fx.bearer(fx.env[env].write) : fx.as(person, env)!, ...(payload !== undefined && { payload: payload as object }) });
  const visit = (method: 'GET' | 'POST', url: string, opts: { payload?: object; headers?: Record<string, string>; from?: string } = {}) =>
    app.inject({ method, url, remoteAddress: opts.from ?? `198.51.100.${(ip = (ip % 250) + 1)}`, ...(opts.headers && { headers: opts.headers }), ...(opts.payload && { payload: opts.payload }) });
  const tokenOf = async (id: string) => (await prisma.previewLink.findUniqueOrThrow({ where: { id } })).token;
  const make = async (body: object, person: PersonName | 'key' = 'aEditor') => {
    const res = await call(person, 'POST', `/v2/content/page/${pageId}/preview/`, body);
    expect([res.statusCode, res.body]).toEqual([201, expect.any(String)]);
    const data = res.json().data;
    const token = await tokenOf(data.id);
    return { ...data, token, path: `/preview/${token}` };
  };
  const internal = (payload: object, secret: string | null = ACCESS_SECRET) =>
    app.inject({ method: 'POST', url: '/v2/internal/preview-links/locate/', payload, ...(secret && { headers: { authorization: `Bearer ${secret}` } }) });

  beforeEach(async () => {
    for (const name of ADDRESS_SETTINGS) {
      saved[name] = process.env[name];
      delete process.env[name];
    }
    fx = await createAccessFixture();
    mail = [];
    setPreviewMailer(async (m) => void mail.push(m));
    await prisma.pageType.create({
      data: {
        name: 'Landing Page', slug: 'landing-page', organizationId: fx.env.aDev.id,
        schema: { fields: [{ name: 'Headline', key: 'headline', type: 'short_text', required: true, description: 'Internal note for editors', placeholder: 'Type here' }, { name: 'Tone', key: 'tone', type: 'dropdown', options: [{ label: 'Warm', value: 'warm' }] }] },
      },
    });
    await call('key', 'POST', '/v2/pages/', { page_type: 'landing-page', slug: 'launch', status: 'draft', fields: { headline: 'Secret launch', tone: 'warm' } });
    pageId = (await prisma.page.findFirstOrThrow({ where: { organizationId: fx.env.aDev.id } })).id;
  });
  afterEach(() => {
    for (const name of ADDRESS_SETTINGS) {
      if (saved[name] === undefined) delete process.env[name];
      else process.env[name] = saved[name];
    }
  });

  describe('the address of a link', () => {
    it('is a page of the Admin UI when the API knows where the Admin UI is, and says which it is', async () => {
      process.env.ADMIN_PUBLIC_URL = 'https://admin.example.test/';
      process.env.API_PUBLIC_URL = 'https://api.example.test';
      const link = await make({ access_type: 'public' });
      expect(link.preview_url).toBe(`https://admin.example.test/preview/${link.token}`);
      expect(link.opens).toBe('page');
    });

    it('stays the data address of the API when the Admin UI has none, and says so', async () => {
      process.env.API_PUBLIC_URL = 'https://api.example.test';
      const link = await make({ access_type: 'public' });
      expect(link.preview_url).toBe(`https://api.example.test/preview/${link.token}`);
      expect(link.opens).toBe('data');
    });

    it('is the operator\'s own page when PREVIEW_BASE_URL is set, whatever else is', async () => {
      process.env.ADMIN_PUBLIC_URL = 'https://admin.example.test';
      process.env.API_PUBLIC_URL = 'https://api.example.test';
      process.env.PREVIEW_BASE_URL = 'https://site.example.test/draft/';
      const link = await make({ access_type: 'public' });
      expect(link.preview_url).toBe(`https://site.example.test/draft/${link.token}`);
      expect(link.opens).toBe('page');
    });

    it('says a PREVIEW_BASE_URL that is the API\'s own address opens data (what the deployment templates used to set)', async () => {
      process.env.ADMIN_PUBLIC_URL = 'https://admin.example.test';
      process.env.API_PUBLIC_URL = 'https://api.example.test';
      process.env.PREVIEW_BASE_URL = 'https://api.example.test/preview';
      const link = await make({ access_type: 'public' });
      expect(link.preview_url).toBe(`https://api.example.test/preview/${link.token}`);
      expect(link.opens).toBe('data');
    });

    it('is withheld from a Viewer and the demo visitor, on every read, by their signed role', async () => {
      const link = await make({ access_type: 'public', title: 'For the board' });
      for (const person of ['aViewer', 'demoVisitor'] as const) {
        const listed = (await call(person, 'GET', `/v2/content/page/${pageId}/preview/`)).json();
        expect(listed.data[0]).toMatchObject({ id: link.id, title: 'For the board', preview_url: null, address_withheld: true });
        const one = (await call(person, 'GET', `/v2/preview/${link.id}/`)).json().data;
        expect(one).toMatchObject({ preview_url: null, address_withheld: true });
        expect(JSON.stringify([listed, one])).not.toContain(link.token);
      }
      for (const person of ['aEditor', 'aAdmin', 'aOwner', 'superAdmin', 'key'] as const) {
        const listed = (await call(person, 'GET', `/v2/content/page/${pageId}/preview/`)).json().data[0];
        expect(listed.preview_url).toContain(link.token);
        expect(listed.address_withheld).toBe(false);
      }
      // A person whose role was lowered since: the address goes with the role that is signed now
      expect((await app.inject({ method: 'GET', url: `/v2/preview/${link.id}/`, headers: fx.asRole('aEditor', 'aDev', 'VIEWER') })).json().data.preview_url).toBeNull();
    });
  });

  describe('what a link shows', () => {
    it('says which language it shows', async () => {
      await call('key', 'PATCH', '/v2/pages/landing-page/launch/', { status: 'draft', locale: 'fr', fields: { headline: 'Lancement secret' } });
      expect((await make({ access_type: 'public' })).locale).toBeNull();
      const french = await make({ access_type: 'public', locale: 'fr' });
      expect(french.locale).toBe('fr');
      expect((await visit('GET', french.path)).json().data).toMatchObject({ locale: 'fr', fields: { headline: 'Lancement secret' } });
      expect((await call('aViewer', 'GET', `/v2/content/page/${pageId}/preview/`)).json().data.map((l: { locale: string | null }) => l.locale)).toEqual(['fr', null]);
    });

    it('refuses a version or a language the item does not have, when the link is made', async () => {
      const bad = async (body: object) => {
        const res = await call('aEditor', 'POST', `/v2/content/page/${pageId}/preview/`, { access_type: 'public', ...body });
        return [res.statusCode, res.json().message];
      };
      expect(await bad({ version_number: 9 })).toEqual([400, 'This item has no version 9 in "en"']);
      expect(await bad({ locale: 'fr' })).toEqual([400, 'This item has no content in "fr"']);
      expect(await bad({ version_number: 1, locale: 'fr' })).toEqual([400, 'This item has no content in "fr"']);
      expect(await prisma.previewLink.count()).toBe(0);
    });

    it('pins a version in one language: a number means that language\'s version', async () => {
      await call('key', 'PATCH', '/v2/pages/landing-page/launch/', { status: 'draft', locale: 'fr', fields: { headline: 'Lancement secret' } });
      await call('key', 'PATCH', '/v2/pages/landing-page/launch/', { status: 'draft', fields: { headline: 'Second draft' } });
      // Two languages, and no language named: which version 1?
      const res = await call('aEditor', 'POST', `/v2/content/page/${pageId}/preview/`, { access_type: 'public', version_number: 1 });
      expect([res.statusCode, res.json().message]).toEqual([400, 'Say which language: this item has versions in en, fr']);

      const pinned = await make({ access_type: 'public', version_number: 1, locale: 'en' });
      expect(pinned).toMatchObject({ version_number: 1, locale: 'en' });
      const newest = await make({ access_type: 'public', locale: 'en' });
      await call('key', 'PATCH', '/v2/pages/landing-page/launch/', { status: 'draft', fields: { headline: 'Third draft' } });
      expect((await visit('GET', pinned.path)).json().data).toMatchObject({ version_number: 1, fields: { headline: 'Secret launch' }, preview: { pinned: true } });
      expect((await visit('GET', newest.path)).json().data).toMatchObject({ fields: { headline: 'Third draft' }, preview: { pinned: false } });
    });

    it('with one language, a pinned version needs no language named and the link says which it took', async () => {
      expect(await make({ access_type: 'public', version_number: 1 })).toMatchObject({ version_number: 1, locale: 'en' });
    });

    it('sends what a page needs to name the fields, and nothing else of the content model', async () => {
      const link = await make({ access_type: 'public' });
      const data = (await visit('GET', link.path)).json().data;
      expect(data.title).toBe('launch');
      expect(data.model).toEqual({
        fields: [{ name: 'Headline', key: 'headline', type: 'short_text' }, { name: 'Tone', key: 'tone', type: 'dropdown', options: [{ label: 'Warm', value: 'warm' }] }],
        components: {},
      });
      expect(JSON.stringify(data)).not.toContain('Internal note');
    });
  });

  describe('who may make and read links', () => {
    it('refuses a password on a link for team members: it would never be asked for', async () => {
      const res = await call('aEditor', 'POST', `/v2/content/page/${pageId}/preview/`, { access_type: 'login_required', password: 'correct horse battery' });
      expect(res.statusCode).toBe(400);
      expect(JSON.stringify(res.json())).toContain('password');
    });

    it('says whether a link for a list of people can be made here', async () => {
      expect((await call('aViewer', 'GET', `/v2/content/page/${pageId}/preview/`)).json().meta).toMatchObject({ count: 0, can_email: true, most: 50 });
      setPreviewMailer(null);
      expect((await call('aViewer', 'GET', `/v2/content/page/${pageId}/preview/`)).json().meta.can_email).toBe(false);
    });

    it('lets Editors and above read a link\'s content by its id, and nobody below', async () => {
      const link = await make({ access_type: 'public', password: 'correct horse battery' });
      for (const person of ['aViewer', 'demoVisitor'] as const) expect((await call(person, 'GET', `/v2/preview/${link.id}/content/`)).statusCode).toBe(403);
      for (const person of ['aEditor', 'aAdmin', 'aOwner', 'superAdmin'] as const) expect((await call(person, 'GET', `/v2/preview/${link.id}/content/`)).statusCode).toBe(200);
      expect((await app.inject({ method: 'GET', url: `/v2/preview/${link.id}/content/`, headers: fx.bearer(fx.env.aDev.read) })).statusCode).toBe(403);
      expect((await app.inject({ method: 'GET', url: `/v2/preview/${link.id}/content/`, headers: fx.as('bOwner', 'bDev')! })).statusCode).toBe(404);
    });
  });

  describe('a link for team members, opened with its address', () => {
    const open = (person: PersonName | 'key', token: unknown, env: EnvName = 'aDev') => call(person, 'POST', '/v2/preview/open/', { token }, env);

    it('opens for any member of its environment and records who', async () => {
      const link = await make({ access_type: 'login_required', title: 'Team only' });
      for (const person of ['aViewer', 'aEditor', 'aOwner', 'superAdmin'] as const) {
        const res = await open(person, link.token);
        expect(res.statusCode).toBe(200);
        expect(res.json().data).toMatchObject({ fields: { headline: 'Secret launch', tone: 'warm' }, preview: { title: 'Team only' } });
        expect(res.headers['cache-control']).toBe('no-store');
      }
      const views = (await call('aEditor', 'GET', `/v2/preview/${link.id}/`)).json().data.views;
      expect(views.map((v: { viewer?: { id: string } }) => v.viewer?.id).sort()).toEqual(['usr_a_editor', 'usr_a_owner', 'usr_a_viewer', 'usr_super']);
    });

    it('answers 404 in another environment or tenant, for another kind of link and for no link, in the same words', async () => {
      const link = await make({ access_type: 'login_required' });
      const publicLink = await make({ access_type: 'public' });
      const unknown = await open('aOwner', 'x'.repeat(43));
      expect(unknown.statusCode).toBe(404);
      for (const res of [await open('bOwner', link.token, 'bDev'), await open('aOwner', link.token, 'aProd'), await open('aOwner', publicLink.token), await open('aOwner', 'short')]) {
        expect([res.statusCode, res.json().message]).toEqual([404, unknown.json().message]);
      }
      expect((await open('aOwner', 12)).statusCode).toBe(400);
      expect((await open('aOwner', 'y'.repeat(101))).statusCode).toBe(400);
      expect((await app.inject({ method: 'POST', url: '/v2/preview/open/', headers: fx.bearer(fx.env.aDev.read), payload: { token: link.token } })).statusCode).toBe(403);
      expect((await app.inject({ method: 'POST', url: '/v2/preview/open/', payload: { token: link.token } })).statusCode).toBe(401);
      await prisma.previewLink.update({ where: { id: link.id }, data: { expiresAt: new Date(Date.now() - 1000) } });
      expect((await open('aOwner', link.token)).statusCode).toBe(410);
    });

    it('takes a member\'s verdict, as the public route takes a reviewer\'s', async () => {
      const link = await make({ access_type: 'login_required' });
      await open('aViewer', link.token);
      const res = await call('aViewer', 'POST', '/v2/preview/open/feedback/', { token: link.token, feedback: 'changes_requested', comment: 'Shorter headline' });
      expect(res.statusCode).toBe(201);
      const views = (await call('aEditor', 'GET', `/v2/preview/${link.id}/`)).json().data.views;
      expect(views).toHaveLength(1);
      expect(views[0]).toMatchObject({ viewer_email: 'viewer@a.test', feedback: 'changes_requested', feedback_comment: 'Shorter headline' });
      expect((await call('aViewer', 'POST', '/v2/preview/open/feedback/', { token: link.token, feedback: 'approved', comment: 'x'.repeat(2001) })).statusCode).toBe(400);
      expect((await call('bOwner', 'POST', '/v2/preview/open/feedback/', { token: link.token, feedback: 'approved' }, 'bDev')).statusCode).toBe(404);
    });

    it('tells the Admin UI, and only it, which environment a team link belongs to', async () => {
      const link = await make({ access_type: 'login_required' });
      const publicLink = await make({ access_type: 'public' });
      const found = await internal({ token: link.token });
      expect([found.statusCode, found.json()]).toEqual([200, { data: { environment_id: fx.env.aDev.externalId } }]);
      expect((await internal({ token: publicLink.token })).statusCode).toBe(404);
      expect((await internal({ token: 'z'.repeat(43) })).statusCode).toBe(404);
      expect((await internal({ token: link.token }, null)).statusCode).toBe(401);
      expect((await internal({ token: link.token }, 'not-the-secret')).statusCode).toBe(401);
      expect((await app.inject({ method: 'POST', url: '/v2/internal/preview-links/locate/', payload: { token: link.token }, headers: fx.bearer(fx.env.aDev.write) })).statusCode).toBe(401);
      await prisma.previewLink.update({ where: { id: link.id }, data: { expiresAt: new Date(Date.now() - 1000) } });
      expect((await internal({ token: link.token })).statusCode).toBe(404);
    });
  });

  describe('checking a password without reading', () => {
    it('says whether the link opens, shows nothing and counts no view', async () => {
      const link = await make({ access_type: 'public', password: 'correct horse battery' });
      const wrong = await visit('POST', `${link.path}/unlock/`, { headers: { 'x-preview-password': 'wrong horse battery' } });
      expect(wrong.json()).toMatchObject({ status: 401, code: 'PREVIEW_ACCESS_REQUIRED', details: { needs: 'password' } });
      const right = await visit('POST', `${link.path}/unlock/`, { headers: { 'x-preview-password': 'correct horse battery' } });
      expect([right.statusCode, right.json()]).toEqual([200, { data: { open: true } }]);
      expect(right.headers['cache-control']).toBe('no-store');
      expect((await prisma.previewLink.findUniqueOrThrow({ where: { id: link.id } })).viewCount).toBe(0);
      expect((await visit('POST', `/preview/${'q'.repeat(43)}/unlock/`)).statusCode).toBe(404);
      expect((await visit('POST', `${(await make({ access_type: 'login_required' })).path}/unlock/`)).json().details).toEqual({ needs: 'login' });
    });

    it('counts wrong passwords towards the lock, as opening does', async () => {
      const link = await make({ access_type: 'public', password: 'correct horse battery' });
      for (let i = 0; i < 10; i += 1) await visit('POST', `${link.path}/unlock/`, { from: '198.51.100.251', headers: { 'x-preview-password': `guess number ${i}` } });
      const locked = await visit('POST', `${link.path}/unlock/`, { from: '198.51.100.251', headers: { 'x-preview-password': 'correct horse battery' } });
      expect(locked.statusCode).toBe(429);
    }, 60_000);
  });

  describe('the address a reviewer comes from, when the Admin UI opens the link for them', () => {
    const guess = (from: string, headers: Record<string, string>, path: string) => visit('POST', `${path}/unlock/`, { from, headers: { 'x-preview-password': 'a wrong password', ...headers } });

    it('limits each reviewer by their own address when the Admin UI vouches for it', async () => {
      const link = await make({ access_type: 'public' });
      const admin = '203.0.113.9';
      // Twenty guesses from one reviewer use up that reviewer's allowance…
      for (let i = 0; i < 20; i += 1) expect((await guess(admin, signVisitor('192.0.2.1', ACCESS_SECRET), link.path)).statusCode).toBe(200);
      expect((await guess(admin, signVisitor('192.0.2.1', ACCESS_SECRET), link.path)).statusCode).toBe(429);
      // …and nobody else's, though every request comes from the Admin UI's own address
      expect((await guess(admin, signVisitor('192.0.2.2', ACCESS_SECRET), link.path)).statusCode).toBe(200);
    });

    it('believes no address that is unsigned, signed with another secret, or signed long ago', async () => {
      const link = await make({ access_type: 'public' });
      const sender = '203.0.113.10';
      const forged = [
        { 'x-loomwork-visitor': '192.0.2.50' },
        signVisitor('192.0.2.51', 'another-secret-another-secret-0123'),
        signVisitor('192.0.2.52', ACCESS_SECRET, Date.now() - 10 * 60_000),
        { ...signVisitor('192.0.2.53', ACCESS_SECRET), 'x-loomwork-visitor': '192.0.2.54' },
      ];
      // All of these count against the sender itself: 20, then refused
      for (let i = 0; i < 20; i += 1) expect((await guess(sender, forged[i % forged.length]!, link.path)).statusCode).toBe(200);
      for (const headers of forged) expect((await guess(sender, headers, link.path)).statusCode).toBe(429);
    });
  });

  describe('an item in the trash', () => {
    it('stops its links from answering, to everyone', async () => {
      const link = await make({ access_type: 'public' });
      const team = await make({ access_type: 'login_required' });
      expect((await visit('GET', link.path)).statusCode).toBe(200);
      expect((await call('key', 'DELETE', '/v2/pages/landing-page/launch/')).statusCode).toBeLessThan(300);
      await expect.poll(async () => (await prisma.page.findUniqueOrThrow({ where: { id: pageId } })).deletedAt).not.toBeNull();

      expect((await visit('GET', link.path)).statusCode).toBe(404);
      expect((await visit('POST', `${link.path}/unlock/`)).statusCode).toBe(404);
      expect((await visit('POST', `${link.path}/feedback/`, { payload: { feedback: 'approved' } })).statusCode).toBe(404);
      expect((await call('aViewer', 'POST', '/v2/preview/open/', { token: team.token })).statusCode).toBe(404);
      expect((await internal({ token: team.token })).statusCode).toBe(404);
      expect((await call('aEditor', 'GET', `/v2/preview/${link.id}/content/`)).statusCode).toBe(404);
      expect((await call('aEditor', 'GET', `/v2/content/page/${pageId}/preview/`)).statusCode).toBe(404);
      expect(await prisma.previewView.count({ where: { previewLinkId: link.id, feedback: { not: null } } })).toBe(0);
    });
  });

  describe('the audit log', () => {
    it('names the link and what kind it is, never its address, its password or the people on its list', async () => {
      setAuditWriter(new AuditWriter({ sink: prismaAuditSink, flushIntervalMs: 60_000 }));
      await getAuditWriter().flush();
      await prisma.auditEvent.deleteMany();
      const listed = await make({ access_type: 'email_allowlist', allowed_emails: ['reviewer@partner.test'], password: 'correct horse battery', title: 'For the partner' });
      const team = await make({ access_type: 'login_required' });
      await call('aViewer', 'POST', '/v2/preview/open/', { token: team.token });
      await call('aViewer', 'POST', '/v2/preview/open/feedback/', { token: team.token, feedback: 'approved', comment: 'A private remark' });
      await visit('POST', `${listed.path}/unlock/`, { headers: { 'x-preview-password': 'correct horse battery' } });
      await internal({ token: team.token });
      await call('aEditor', 'DELETE', `/v2/preview/${listed.id}/`);
      await getAuditWriter().flush();

      // (Entries of earlier tests may still arrive from the writer they used: this environment's only)
      const rows = await prisma.auditEvent.findMany({ where: { organizationId: fx.env.aDev.id }, orderBy: { timestamp: 'asc' } });
      const text = JSON.stringify(await prisma.auditEvent.findMany());
      for (const secret of [listed.token, team.token, 'correct horse battery', 'reviewer@partner.test', 'A private remark']) expect(text).not.toContain(secret);
      const actions = rows.map((r) => r.action);
      expect(actions).toEqual(expect.arrayContaining(['preview.link.created', 'preview.link.opened', 'preview.feedback.submitted', 'preview.link.deleted']));
      const created = rows.find((r) => r.action === 'preview.link.created')!;
      expect(created).toMatchObject({ actorLabel: 'editor@a.test', organizationId: fx.env.aDev.id });
      expect(created.metadata).toMatchObject({ access_type: 'email_allowlist', protected: true, people: 1, expires_in_days: 7 });
      const opened = rows.find((r) => r.action === 'preview.link.opened')!;
      expect(opened).toMatchObject({ actorLabel: 'viewer@a.test', resourceId: team.id });
    });
  });

  // -------------------------------------------------------------------------------------------------------------
  // After the reviews of step 3

  /** A reviewer the Admin UI vouches for: every request comes from the Admin UI's address, each names its reviewer */
  const ADMIN_UI = '203.0.113.200';
  const as = (reviewer: string, method: 'GET' | 'POST', url: string, opts: { payload?: object; headers?: Record<string, string> } = {}) =>
    visit(method, url, { from: ADMIN_UI, ...(opts.payload && { payload: opts.payload }), headers: { ...signVisitor(reviewer, ACCESS_SECRET), ...opts.headers } });
  const codeIn = (message: { text: string }) => /\b(\d{6})\b/.exec(message.text)![1]!;
  const askCode = async (reviewer: string, path: string, email: string) => {
    const res = await as(reviewer, 'POST', `${path}/verify-email/`, { payload: { email } });
    await previewService.settled();
    return res;
  };

  describe('wrong passwords', () => {
    const PASSWORD = 'correct horse battery';
    const wrong = (reviewer: string, path: string, n = 0) => as(reviewer, 'POST', `${path}/unlock/`, { headers: { 'x-preview-password': `wrong guess ${n}` } });
    const right = (reviewer: string, path: string) => as(reviewer, 'POST', `${path}/unlock/`, { headers: { 'x-preview-password': PASSWORD } });

    it('get at most ten verdicts from one reviewer, however many are sent at once', async () => {
      const link = await make({ access_type: 'public', password: PASSWORD });
      const answers = await Promise.all(Array.from({ length: 18 }, (_, n) => wrong('192.0.2.10', link.path, n)));
      expect(answers.filter((r) => r.statusCode === 401)).toHaveLength(10);
      expect(answers.filter((r) => r.statusCode === 429)).toHaveLength(8);
      // Locked now, for that reviewer: not even the right password is tried
      const locked = await right('192.0.2.10', link.path);
      expect(locked.statusCode).toBe(429);
      expect(locked.json().details.retryAfter).toBeGreaterThan(14 * 60);
    }, 60_000);

    it('lock the reviewer who guessed, and nobody else', async () => {
      const link = await make({ access_type: 'public', password: PASSWORD });
      for (let n = 0; n < 10; n += 1) expect((await wrong('192.0.2.11', link.path, n)).statusCode).toBe(401);
      expect((await right('192.0.2.11', link.path)).statusCode).toBe(429);
      // Someone else who has the password opens the link as before
      expect((await right('192.0.2.12', link.path)).statusCode).toBe(200);
      expect((await as('192.0.2.12', 'GET', link.path, { headers: { 'x-preview-password': PASSWORD } })).statusCode).toBe(200);
      // When the lock has run out the first reviewer can try again, and a right password clears their count
      await prisma.previewGuess.updateMany({ data: { lockedUntil: new Date(Date.now() - 1000) } });
      expect((await right('192.0.2.11', link.path)).statusCode).toBe(200);
      expect((await prisma.previewGuess.findMany({ where: { previewLinkId: link.id, kind: 'password' } })).every((g) => g.failures === 0)).toBe(true);
      // No address is kept: the reviewer is a keyed hash
      expect(JSON.stringify(await prisma.previewGuess.findMany())).not.toContain('192.0.2');
    }, 60_000);

    it('from many addresses still lock the link, much later', async () => {
      const link = await make({ access_type: 'public', password: PASSWORD });
      await prisma.previewLink.update({ where: { id: link.id }, data: { passwordFailures: LINK_PASSWORD_FAILURES - 1 } });
      expect((await wrong('192.0.2.13', link.path)).statusCode).toBe(401);
      const locked = await right('192.0.2.14', link.path);
      expect(locked.statusCode).toBe(429);
      expect((await prisma.previewLink.findUniqueOrThrow({ where: { id: link.id } })).passwordLockedUntil!.getTime()).toBeGreaterThan(Date.now());
    }, 60_000);

    it('count the same wherever they are sent: opening, checking and responding share the reviewer\'s ten', async () => {
      const link = await make({ access_type: 'public', password: PASSWORD });
      const send = [
        (n: number) => as('192.0.2.15', 'GET', link.path, { headers: { 'x-preview-password': `wrong ${n}` } }),
        (n: number) => wrong('192.0.2.15', link.path, n),
        (n: number) => as('192.0.2.15', 'POST', `${link.path}/feedback/`, { headers: { 'x-preview-password': `wrong ${n}` }, payload: { feedback: 'approved' } }),
      ];
      const answers: number[] = [];
      for (let n = 0; n < 15; n += 1) answers.push((await send[n % 3]!(n)).statusCode);
      expect(answers.slice(0, 10).every((code) => code === 401)).toBe(true);
      expect(answers.slice(10).every((code) => code === 429)).toBe(true);
      expect(await prisma.previewView.count({ where: { previewLinkId: link.id } })).toBe(0);
    }, 60_000);
  });

  describe('codes for a list of people', () => {
    const LISTED = 'reviewer@partner.test';
    const list = () => make({ access_type: 'email_allowlist', allowed_emails: [LISTED], title: 'For the partner' });
    const check = (reviewer: string, path: string, code: string) => as(reviewer, 'POST', `${path}/verify-code/`, { payload: { email: LISTED, code } });

    it('someone else\'s wrong codes do not use up a reviewer\'s tries', async () => {
      const link = await list();
      await askCode('192.0.2.20', link.path, LISTED);
      const code = codeIn(mail[0]!);
      const other = code === '000000' ? '111111' : '000000';
      for (let n = 0; n < 8; n += 1) expect((await check('192.0.2.21', link.path, other)).statusCode).toBe(400);
      expect((await check('192.0.2.20', link.path, code)).statusCode).toBe(200);
    });

    it('someone else asking for a code does not end the code a reviewer is about to type', async () => {
      const link = await list();
      await askCode('192.0.2.22', link.path, LISTED);
      const first = codeIn(mail[0]!);
      await askCode('192.0.2.23', link.path, LISTED);
      expect(mail).toHaveLength(2);
      expect((await check('192.0.2.22', link.path, first)).statusCode).toBe(200);
      // A reviewer's own new code does end their old one
      await askCode('192.0.2.24', link.path, LISTED);
      await askCode('192.0.2.24', link.path, LISTED);
      expect((await check('192.0.2.24', link.path, codeIn(mail[2]!))).statusCode).toBe(400);
      expect((await check('192.0.2.24', link.path, codeIn(mail[3]!))).statusCode).toBe(200);
    });

    it('ten wrong codes in a row stop that reviewer for a while, not the address', async () => {
      const link = await list();
      await askCode('192.0.2.25', link.path, LISTED);
      const code = codeIn(mail[0]!);
      const other = code === '000000' ? '111111' : '000000';
      for (let n = 0; n < 10; n += 1) await check('192.0.2.26', link.path, other);
      // Now even the right code is not looked at for them…
      expect((await check('192.0.2.26', link.path, code)).statusCode).toBe(429);
      // …and it still works for the reviewer it was sent to
      expect((await check('192.0.2.25', link.path, code)).statusCode).toBe(200);
    });

    it('an address is sent a bounded number of codes a day, whoever asks', async () => {
      const link = await list();
      await prisma.previewVerificationCode.createMany({ data: Array.from({ length: CODES_PER_ADDRESS_PER_DAY }, (_, n) => ({ previewLinkId: link.id, email: LISTED, codeHash: `seed-${n}`, visitor: `seed-${n}`, expiresAt: new Date(Date.now() - 1000), createdAt: new Date(Date.now() - 3600_000) })) });
      const res = await askCode('192.0.2.27', link.path, LISTED);
      expect(res.statusCode).toBe(202);
      expect(mail).toHaveLength(0);
    });

    it('answers at once, the same for an address on the list and one that is not, and sends afterwards', async () => {
      const link = await list();
      const listed = await as('192.0.2.28', 'POST', `${link.path}/verify-email/`, { payload: { email: LISTED } });
      const unlisted = await as('192.0.2.28', 'POST', `${link.path}/verify-email/`, { payload: { email: 'nobody@elsewhere.test' } });
      expect([listed.statusCode, listed.body]).toEqual([202, unlisted.body]);
      await previewService.settled();
      expect(mail.map((m) => m.to)).toEqual([LISTED]);
      // What the mail says: what it is for, and that it can be ignored
      expect(mail[0]!.subject).toBe('Your code to open “For the partner”');
      expect(mail[0]!.text).toContain('Someone shared a preview of a draft with you');
      expect(mail[0]!.text).toContain('If you did not ask for this code, ignore this email');
      expect(mail[0]!.text).not.toContain(link.token);
    });

    it('a trashed item\'s link does not send or check codes', async () => {
      const link = await list();
      await askCode('192.0.2.29', link.path, LISTED);
      await call('key', 'DELETE', '/v2/pages/landing-page/launch/');
      await expect.poll(async () => (await prisma.page.findUniqueOrThrow({ where: { id: pageId } })).deletedAt).not.toBeNull();
      expect((await askCode('192.0.2.29', link.path, LISTED)).statusCode).toBe(404);
      expect((await check('192.0.2.29', link.path, codeIn(mail[0]!))).statusCode).toBe(404);
      expect(mail).toHaveLength(1);
    });
  });

  describe('responses', () => {
    it('an anonymous reviewer may give a name, and can change their own response', async () => {
      const link = await make({ access_type: 'public' });
      const first = await visit('POST', `${link.path}/feedback/`, { payload: { feedback: 'changes_requested', comment: 'Shorter', name: '  Sam from Legal ' } });
      expect(first.statusCode).toBe(201);
      const id = first.json().data.response_id as string;
      expect(id).toMatch(/^[a-z0-9]{20,40}$/);
      // The same browser sends its response's id: the response is replaced
      const changed = await visit('POST', `${link.path}/feedback/`, { payload: { feedback: 'approved', comment: 'Fine now', name: 'Sam from Legal', response_id: id } });
      expect([changed.statusCode, changed.json().data.response_id]).toEqual([201, id]);
      // Another browser has no id: a second response
      await visit('POST', `${link.path}/feedback/`, { payload: { feedback: 'neutral' } });
      const views = (await call('aEditor', 'GET', `/v2/preview/${link.id}/`)).json().data.views.filter((v: { feedback: string | null }) => v.feedback);
      expect(views).toHaveLength(2);
      expect(views.map((v: { feedback: string; viewer_name: string | null; feedback_comment: string | null }) => [v.feedback, v.viewer_name, v.feedback_comment]).sort()).toEqual([['approved', 'Sam from Legal', 'Fine now'], ['neutral', null, null]]);
    });

    it('an id of another link\'s response, or of a named person\'s, replaces nothing', async () => {
      const link = await make({ access_type: 'public' });
      const other = await make({ access_type: 'public' });
      const theirs = (await visit('POST', `${other.path}/feedback/`, { payload: { feedback: 'approved', comment: 'Keep me' } })).json().data.response_id;
      const res = await visit('POST', `${link.path}/feedback/`, { payload: { feedback: 'changes_requested', response_id: theirs } });
      expect(res.statusCode).toBe(201);
      expect(res.json().data.response_id).not.toBe(theirs);
      expect((await prisma.previewView.findUniqueOrThrow({ where: { id: theirs } }))).toMatchObject({ feedback: 'APPROVED', feedbackComment: 'Keep me' });
      const bad = async (body: object) => (await visit('POST', `${link.path}/feedback/`, { payload: { feedback: 'approved', ...body } })).statusCode;
      expect(await bad({ name: 'x'.repeat(101) })).toBe(400);
      expect(await bad({ response_id: 'x'.repeat(41) })).toBe(400);
      expect(await bad({ response_id: '../etc' })).toBe(400);
    });

    it('are counted on the list, by verdict', async () => {
      const link = await make({ access_type: 'public' });
      await make({ access_type: 'public' });
      for (const feedback of ['approved', 'changes_requested', 'changes_requested']) await visit('POST', `${link.path}/feedback/`, { payload: { feedback } });
      const listed = (await call('aViewer', 'GET', `/v2/content/page/${pageId}/preview/`)).json();
      expect(listed.data.map((l: { responses: object }) => l.responses)).toEqual([{ approved: 0, changes_requested: 0, neutral: 0 }, { approved: 1, changes_requested: 2, neutral: 0 }]);
    });

    it('a Viewer sees verdicts and counts, not who the reviewers are or what they wrote', async () => {
      const link = await make({ access_type: 'email_allowlist', allowed_emails: ['reviewer@partner.test', 'second@partner.test'] });
      await prisma.previewView.createMany({ data: [
        { previewLinkId: link.id, viewerEmail: 'reviewer@partner.test', feedback: 'APPROVED', feedbackComment: 'Call me on 555 0100' },
        { previewLinkId: link.id, viewerName: 'Sam from Legal', feedback: 'NEUTRAL', feedbackComment: 'A private remark' },
        { previewLinkId: link.id, viewer: { type: 'admin_user', id: 'usr_a_owner', email: 'owner@a.test' } },
      ] });
      for (const person of ['aViewer', 'demoVisitor'] as const) {
        const one = (await call(person, 'GET', `/v2/preview/${link.id}/`)).json().data;
        const listed = (await call(person, 'GET', `/v2/content/page/${pageId}/preview/`)).json().data[0];
        const text = JSON.stringify([one, listed]);
        for (const hidden of ['partner.test', '555 0100', 'Sam from Legal', 'A private remark', 'owner@a.test']) expect(text, `${person}: ${hidden}`).not.toContain(hidden);
        expect(one).toMatchObject({ allowed_emails: [], people_count: 2, reviewers_hidden: true });
        expect(one.views.map((v: { feedback: string | null }) => v.feedback).sort()).toEqual(['approved', 'neutral', null].sort());
        expect(listed).toMatchObject({ allowed_emails: [], people_count: 2 });
      }
      const full = (await call('aEditor', 'GET', `/v2/preview/${link.id}/`)).json().data;
      expect(full).toMatchObject({ allowed_emails: ['reviewer@partner.test', 'second@partner.test'], people_count: 2, reviewers_hidden: false });
      expect(JSON.stringify(full.views)).toContain('A private remark');
    });
  });

  describe('who a preview is from, and what the screen needs to know first', () => {
    it('shows the name the link was made with, after the gate only, and never an address', async () => {
      const link = await make({ access_type: 'public', password: 'correct horse battery', from_name: '  Ada Lovelace ' });
      const closed = await visit('GET', link.path);
      expect(JSON.stringify(closed.json())).not.toContain('Ada');
      const open = await visit('GET', link.path, { headers: { 'x-preview-password': 'correct horse battery' } });
      expect(open.json().data.preview.from).toBe('Ada Lovelace');
      expect(JSON.stringify(open.json())).not.toContain('editor@a.test');
      expect((await visit('GET', (await make({ access_type: 'public' })).path)).json().data.preview.from).toBeNull();
      const bad = async (from_name: unknown) => (await call('aEditor', 'POST', `/v2/content/page/${pageId}/preview/`, { access_type: 'public', from_name })).statusCode;
      expect(await bad('x'.repeat(101))).toBe(400);
      // A name, not an address: what looks like one is refused
      expect(await bad('ada@example.com')).toBe(400);
    });

    it('says what links open and whether team links can be made, before there is a link', async () => {
      process.env.ADMIN_PUBLIC_URL = 'https://admin.example.test';
      expect((await call('aViewer', 'GET', `/v2/content/page/${pageId}/preview/`)).json().meta).toMatchObject({ count: 0, opens: 'page', team_links: true });
      delete process.env.ADMIN_PUBLIC_URL;
      expect((await call('aViewer', 'GET', `/v2/content/page/${pageId}/preview/`)).json().meta).toMatchObject({ opens: 'data', team_links: false });
    });

    it('a pinned version of a collection item is shown under the title it had then', async () => {
      const notes = await prisma.collection.create({ data: { name: 'Notes', key: 'notes', organizationId: fx.env.aDev.id, schema: { fields: [{ key: 'title', name: 'Title', type: 'short_text' }] } } });
      const item = await prisma.collectionItem.create({
        data: {
          organizationId: fx.env.aDev.id, collectionId: notes.id, numericId: 1, status: 'DRAFT',
          versions: { create: [{ locale: 'en', versionNumber: 1, status: 'DRAFT', fields: { title: 'First title' }, isDraft: true }, { locale: 'en', versionNumber: 2, status: 'DRAFT', fields: { title: 'Second title' }, isDraft: true }] },
        },
      });
      const res = await call('aEditor', 'POST', `/v2/content/collection_item/${item.id}/preview/`, { access_type: 'public', version_number: 1 });
      expect(res.statusCode).toBe(201);
      const token = await tokenOf(res.json().data.id);
      expect((await visit('GET', `/preview/${token}`)).json().data).toMatchObject({ title: 'First title', version_number: 1, fields: { title: 'First title' } });
    });
  });
});
