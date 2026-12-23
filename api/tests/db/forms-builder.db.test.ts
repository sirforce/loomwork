/** Spec 053: form builder, public forms, submissions workflow, pipeline, reports and exports (real database). */
import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach, vi } from 'vitest';
import { createHmac } from 'node:crypto';

const { add } = vi.hoisted(() => ({ add: vi.fn(async () => ({})) }));
vi.mock('../../src/jobs/webhooks/webhook.queue.js', () => ({ getWebhookQueue: () => ({ add }) }));

import request from 'supertest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../../src/app.js';
import { prisma } from '../../src/shared/database/client.js';
import { generateApiToken, hashToken } from '../../src/shared/auth/token.js';
import { runnerIo } from '../../src/modules/forms/runner.js';
import { signStartedToken } from '../../src/modules/forms/tokens.js';
import { createOrganization, memoryStorage } from './fixtures.js';
import { resetStorageDriver } from '../../src/shared/storage/index.js';
import { resetVisitorLimits } from '../../src/modules/forms/visitor.js';
import { resetAutoreplyLimits } from '../../src/modules/forms/autoreply-limit.js';

async function token(organizationId: string, type: 'READ' | 'WRITE') {
  const t = generateApiToken(type);
  await prisma.apiToken.create({ data: { name: type, token: hashToken(t), tokenPrefix: t.slice(0, 12), type, organizationId } });
  return t;
}

const definition = {
  version: 1,
  layout: 'steps',
  fields: [
    { key: 'name', type: 'short_text', label: 'Your name', required: true },
    { key: 'email', type: 'email', label: 'Email', required: true },
    {
      key: 'topic',
      type: 'single_choice',
      label: 'Topic',
      required: true,
      options: [
        { value: 'catering', label: 'Catering', score: 10 },
        { value: 'other', label: 'Something else' },
      ],
    },
    { key: 'guests', type: 'number', label: 'Guests', validation: { min: 1, max: 500 }, show_if: { all: [{ field: 'topic', op: 'eq', value: 'catering' }] } },
    { key: 'message', type: 'long_text', label: 'Message' },
    { key: 'internal', type: 'long_text', label: 'Internal notes', admin_only: true },
    { key: 'utm_source', type: 'hidden', source: 'query' },
  ],
  endings: [
    { id: 'end-catering', title: 'Thanks {name}!', message: 'Events team replies about {guests} guests.', when: { all: [{ field: 'topic', op: 'eq', value: 'catering' }] } },
    { id: 'end-general', title: 'Thanks!', message: "We'll be in touch.", redirect_url: 'https://site.example/thanks?n={name}' },
  ],
};

describe('Form builder (database)', () => {
  let app: FastifyInstance;
  let orgId: string;
  let read: string;
  let write: string;
  let calls: Array<{ url: string; init?: RequestInit }>;
  let resendStatus: number;
  let hookStatus: number;

  beforeAll(async () => {
    app = await buildApp({ logger: false });
    await app.ready();
    runnerIo.sleep = async () => {};
  });
  afterAll(async () => app.close());

  beforeEach(async () => {
    add.mockClear();
    resetVisitorLimits();
    resetAutoreplyLimits();
    orgId = (await createOrganization('fb')).id;
    await prisma.organization.update({
      where: { id: orgId },
      data: {
        externalId: 'env-harbor',
        settings: { site: { name: 'Harbor Table', base_url: 'https://harbor.example' }, forms: { notify_to: 'info@harbor.test' } },
      },
    });
    read = await token(orgId, 'READ');
    write = await token(orgId, 'WRITE');
    calls = [];
    resendStatus = 200;
    hookStatus = 200;
    vi.stubEnv('RESEND_API_KEY', 'k');
    vi.stubEnv('FORMS_FROM', 'Forms <forms@loomwork.test>');
    vi.stubEnv('FORMS_TOKEN_SECRET', 'test-secret');
    vi.stubEnv('JWT_SECRET', 'test-jwt-secret-change-in-production-32chars');
    vi.stubEnv('ADMIN_PUBLIC_URL', 'https://admin.harbor.test/');
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      calls.push({ url: String(url), ...(init && { init }) });
      if (String(url).includes('turnstile')) {
        const t = (init!.body as URLSearchParams).get('response');
        return new Response(JSON.stringify({ success: t === 'good' }), { status: 200 });
      }
      if (String(url).includes('resend')) return new Response(JSON.stringify({ id: 'e1' }), { status: resendStatus });
      if (String(url).includes('hooks.test')) return new Response('ok', { status: hookStatus });
      throw new Error(`unexpected fetch ${url}`);
    });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  const auth = () => ({ authorization: `Bearer ${write}` });
  /** Who the Admin UI says is acting: an email, an id and the role they hold here (spec 051). Believed unsigned outside production. */
  const person = (email: string, role = 'EDITOR') => ({ 'x-loomwork-actor': email, 'x-loomwork-actor-id': `usr_${email.split('@')[0]}`, 'x-loomwork-actor-role': role });
  const admin = {
    get: (path: string) => request(app.server).get(`/v2/admin/forms${path}`).set(auth()),
    post: (path: string, body: object = {}) => request(app.server).post(`/v2/admin/forms${path}`).set(auth()).send(body),
    patch: (path: string, body: object) => request(app.server).patch(`/v2/admin/forms${path}`).set(auth()).send(body),
    delete: (path: string) => request(app.server).delete(`/v2/admin/forms${path}`).set(auth()),
  };
  const pub = {
    get: (key: string) => request(app.server).get(`/v2/forms/${key}/?auth_token=${read}`),
    submit: (key: string, body: object) => request(app.server).post(`/v2/forms/${key}/submissions/?auth_token=${read}`).send(body),
    event: (key: string, type: string) => request(app.server).post(`/v2/forms/${key}/events/?auth_token=${read}`).send({ type }),
  };
  const emails = () => calls.filter((c) => c.url.includes('resend')).map((c) => JSON.parse(c.init!.body as string));

  async function createForm(over: object = {}) {
    const res = await admin.post('/', { key: 'inquiry', name: 'Inquiry', definition, ...over });
    expect(res.status).toBe(201);
    return res.body.data as { id: string; key: string };
  }
  async function publishedForm(over: object = {}) {
    const form = await createForm(over);
    const res = await admin.post(`/${form.id}/publish/`);
    expect(res.status).toBe(200);
    return form;
  }
  /** A started token issued long enough ago to pass the minimum-time check. */
  const started = async (formId: string) => signStartedToken(formId, Date.now() - 60_000, 'test-secret');
  const answers = { name: 'Ada', email: 'ada@example.com', topic: 'catering', guests: '40', message: 'Wedding' };

  it('documents every forms route in the OpenAPI spec', async () => {
    const spec = app.swagger() as { paths: Record<string, Record<string, { tags?: string[]; summary?: string }>> };
    const want: Array<[string, string]> = [
      ['/v2/forms/{form}/', 'get'],
      ['/v2/forms/{form}/events/', 'post'],
      ['/v2/forms/{form}/submissions/', 'post'],
      ['/v2/forms/{form}/drafts/', 'post'],
      ['/v2/forms/{form}/drafts/{token}/', 'get'],
      ['/v2/admin/forms/', 'post'],
      ['/v2/admin/forms/{id}/publish/', 'post'],
      ['/v2/admin/forms/{id}/pipeline/test/', 'post'],
      ['/v2/admin/forms/{id}/report/', 'get'],
      ['/v2/admin/forms/{id}/export.csv', 'get'],
      ['/v2/admin/forms/submissions/{sid}/review/', 'post'],
    ];
    for (const [path, method] of want) {
      const op = spec.paths[path]?.[method];
      expect(op, `${method} ${path}`).toBeDefined();
      expect(op!.summary).toBeTruthy();
      expect(op!.tags?.[0]).toMatch(/Forms$/);
    }
  });

  // ---------------------------------------------------------------------------
  describe('forms CRUD, publish and versions', () => {
    it('creates, lists, reads, updates and deletes forms (write key only)', async () => {
      const form = await createForm({ description: 'Events' });
      expect((await request(app.server).get(`/v2/admin/forms/?auth_token=${read}`)).status).toBe(403);
      const list = await admin.get('/');
      expect(list.body.data).toHaveLength(1);
      expect(list.body.data[0]).toMatchObject({ key: 'inquiry', name: 'Inquiry', status: 'draft', published_version: null, response_count: 0, fields: 7 });
      expect((await admin.post('/', { key: 'inquiry', name: 'Again' })).status).toBe(409);
      expect((await admin.post('/', { key: 'Bad Key', name: 'x' })).status).toBe(422);

      const one = await admin.get(`/${form.id}/`);
      expect(one.body.data).toMatchObject({ id: form.id, description: 'Events', definition: { layout: 'steps' }, validation: { ok: true, errors: [] } });

      const patched = await admin.patch(`/${form.id}/`, { name: 'Event inquiry', settings: { notify: { to: ['events@harbor.test'] } } });
      expect(patched.status).toBe(200);
      expect(patched.body.data).toMatchObject({ name: 'Event inquiry', settings: { notify: { to: ['events@harbor.test'] } } });
      expect((await admin.patch(`/${form.id}/`, { settings: { notify: { to: ['nope'] } } })).status).toBe(422);
      const badPipeline = await admin.patch(`/${form.id}/`, { settings: { pipeline: { steps: [{ id: 'a', type: 'branch', config: { paths: [] } }] } } });
      expect(badPipeline.status).toBe(422);
      expect(JSON.stringify(badPipeline.body.details)).toContain('branch needs at least one path');

      expect((await admin.delete(`/${form.id}/`)).status).toBe(204);
      expect((await admin.get(`/${form.id}/`)).status).toBe(404);
    });

    it('publishes a snapshot, keeps versions, and refuses an invalid definition', async () => {
      const form = await createForm();
      const p1 = await admin.post(`/${form.id}/publish/`);
      expect(p1.body.data).toMatchObject({ status: 'published', published_version: 1, version: 1 });
      // Publishing an unchanged draft again creates no new version
      expect((await admin.post(`/${form.id}/publish/`)).body.data.published_version).toBe(1);
      await admin.patch(`/${form.id}/`, { definition: { ...definition, layout: 'single' } });
      expect((await admin.post(`/${form.id}/publish/`)).body.data.published_version).toBe(2);
      const versions = await admin.get(`/${form.id}/versions/`);
      expect(versions.body.data.map((v: { version: number }) => v.version)).toEqual([2, 1]);
      expect(versions.body.data[1].definition.layout).toBe('steps');

      await admin.patch(`/${form.id}/`, { definition: { fields: [{ key: 'a', type: 'single_choice' }] } });
      expect((await admin.get(`/${form.id}/`)).body.data.validation.ok).toBe(false);
      const bad = await admin.post(`/${form.id}/publish/`);
      expect(bad.status).toBe(422);
      expect(bad.body.details.errors.definition[0]).toMatch(/choices need options/);
    });

    it('closes, duplicates, exports and imports a form', async () => {
      const form = await publishedForm({ settings: { spam: { block_words: ['casino'] } } });
      expect((await admin.post(`/${form.id}/close/`)).body.data.status).toBe('closed');
      const dup = await admin.post(`/${form.id}/duplicate/`);
      expect(dup.status).toBe(201);
      expect(dup.body.data).toMatchObject({ key: 'inquiry-copy', name: 'Inquiry (copy)', status: 'draft', settings: { spam: { block_words: ['casino'] } } });
      expect((await admin.post(`/${form.id}/duplicate/`)).body.data.key).toBe('inquiry-copy-2');

      const exported = await admin.get(`/${form.id}/export-form/`);
      expect(exported.body).toMatchObject({ format: 'loomwork-form', version: 1, form: { key: 'inquiry', name: 'Inquiry', definition: { layout: 'steps' } } });
      const imported = await admin.post('/import/', { ...exported.body, form: { ...exported.body.form, key: 'imported' } });
      expect(imported.status).toBe(201);
      expect(imported.body.data).toMatchObject({ key: 'imported', status: 'draft' });
      expect((await admin.post('/import/', { format: 'other' })).status).toBe(422);
    });

    it('lists templates and creates a form from one', async () => {
      const t = await admin.get('/templates/');
      expect(t.body.data).toHaveLength(9);
      expect(t.body.data[0]).toMatchObject({ id: 'contact', key: 'contact', name: 'Contact' });
      const res = await admin.post('/from-template/', { template: 'support-request', key: 'support' });
      expect(res.status).toBe(201);
      expect(res.body.data).toMatchObject({ key: 'support', name: 'Support request', status: 'draft' });
      expect(res.body.data.settings.pipeline.steps[0].type).toBe('branch');
      expect((await admin.post('/from-template/', { template: 'nope' })).status).toBe(404);
    });
  });

  // ---------------------------------------------------------------------------
  describe('public form', () => {
    it('returns the published definition without admin-only fields or private settings', async () => {
      const form = await publishedForm({
        settings: { notify: { to: ['secret@harbor.test'] }, pipeline: { steps: [{ id: 'w', type: 'webhook', config: { url: 'https://hooks.test/x', secret: 'shh' } }] }, save_and_continue: true },
      });
      expect((await pub.get('nope')).status).toBe(404);
      const res = await pub.get('inquiry');
      expect(res.status).toBe(200);
      expect(res.body.data).toMatchObject({ key: 'inquiry', name: 'Inquiry', settings: { turnstile: false, closed: false, closed_message: null, save_and_continue: true } });
      expect(res.body.data.definition.fields.map((f: { key: string }) => f.key)).not.toContain('internal');
      expect(JSON.stringify(res.body)).not.toMatch(/secret@|shh|hooks\.test/);
      expect(res.body.data.started_token).toMatch(/^\d+\.[A-Za-z0-9_-]+$/);

      // Draft changes are not public until published
      await admin.patch(`/${form.id}/`, { name: 'Changed', definition: { ...definition, layout: 'single' } });
      expect((await pub.get('inquiry')).body.data.definition.layout).toBe('steps');
    });

    it('reports a closed form, and 404 for a form never published', async () => {
      await createForm({ key: 'draft-only' });
      expect((await pub.get('draft-only')).status).toBe(404);
      const form = await publishedForm({ settings: { limits: { closed_message: 'Back in spring' } } });
      await admin.post(`/${form.id}/close/`);
      const res = await pub.get('inquiry');
      expect(res.body.data.settings).toMatchObject({ closed: true, closed_message: 'Back in spring' });
    });

    it('counts view and start events per day', async () => {
      const form = await publishedForm();
      expect((await pub.event('inquiry', 'view')).status).toBe(202);
      await pub.event('inquiry', 'view');
      await pub.event('inquiry', 'start');
      expect((await pub.event('inquiry', 'bogus')).status).toBe(422);
      expect((await pub.event('missing', 'view')).status).toBe(404);
      const stat = await prisma.formStat.findFirstOrThrow({ where: { formId: form.id } });
      expect(stat).toMatchObject({ views: 2, starts: 1, submissions: 0 });
    });
  });

  // ---------------------------------------------------------------------------
  describe('public submissions', () => {
    it('validates against the published version and returns the ending with merge tags', async () => {
      const form = await publishedForm();
      const bad = await pub.submit('inquiry', { answers: { name: '', email: 'nope', topic: 'catering', guests: 0 }, started_token: await started(form.id) });
      expect(bad.status).toBe(422);
      expect(bad.body.code).toBe('VALIDATION_ERROR');
      expect(bad.body.details.errors).toEqual({ name: ['This field is required'], email: ['Please enter a valid email address'], guests: ['Must be at least 1'] });

      const res = await pub.submit('inquiry', {
        answers: { ...answers, internal: 'should be dropped', extra: 'unknown' },
        hidden: { utm_source: 'ads' },
        page_url: 'https://harbor.example/contact/?utm_campaign=spring',
        started_token: await started(form.id),
      });
      expect(res.status).toBe(202);
      expect(res.body).toEqual({ data: { received: true, ending: { id: 'end-catering', title: 'Thanks Ada!', message: 'Events team replies about 40 guests.', redirect_url: null, body_html: null, button: null, page: null } } });

      const row = await prisma.formSubmission.findFirstOrThrow({ where: { formId: form.id } });
      expect(row).toMatchObject({ form: 'inquiry', version: 1, status: 'new', spam: false, score: 10, email: 'ada@example.com', name: 'Ada', ending: 'end-catering' });
      expect(row.answers).toEqual({ name: 'Ada', email: 'ada@example.com', topic: 'catering', guests: 40, message: 'Wedding', utm_source: 'ads' });
      expect(row.meta).toMatchObject({ page_url: 'https://harbor.example/contact/?utm_campaign=spring', utm_source: 'ads', utm_campaign: 'spring' });
      expect((row.meta as { duration_seconds: number }).duration_seconds).toBeGreaterThanOrEqual(59);
      expect(JSON.stringify(row)).not.toContain('127.0.0.1');

      const formRow = await prisma.form.findUniqueOrThrow({ where: { id: form.id } });
      expect(formRow.responseCount).toBe(1);
      expect((await prisma.formStat.findFirstOrThrow({ where: { formId: form.id } })).submissions).toBe(1);

      const events = await prisma.formSubmissionEvent.findMany({ where: { submissionId: row.id }, orderBy: { createdAt: 'asc' } });
      expect(events[0]!.type).toBe('created');

      // The other ending, with a URL-encoded redirect
      const other = await pub.submit('inquiry', { answers: { name: 'Bo & Co', email: 'bo@example.com', topic: 'other' }, started_token: await started(form.id) });
      expect(other.body.data.ending).toEqual({ id: 'end-general', title: 'Thanks!', message: "We'll be in touch.", redirect_url: 'https://site.example/thanks?n=Bo%20%26%20Co', body_html: null, button: null, page: null });
    });

    it('runs the default pipeline: one notification to the environment address', async () => {
      const form = await publishedForm();
      await pub.submit('inquiry', { answers, started_token: await started(form.id) });
      const sent = emails();
      expect(sent).toHaveLength(1);
      expect(sent[0]).toMatchObject({ to: ['info@harbor.test'], reply_to: 'ada@example.com' });
      expect(sent[0].subject).toBe('[Inquiry] New response');
      const row = await prisma.formSubmission.findFirstOrThrow({ where: { formId: form.id } });
      expect(row.notifiedAt).not.toBeNull();
      expect(row.pipeline).toMatchObject({ status: 'done' });
      const types = (await prisma.formSubmissionEvent.findMany({ where: { submissionId: row.id }, orderBy: { createdAt: 'asc' } })).map((e) => e.type);
      expect(types).toEqual(['created', 'step_started', 'email_sent', 'step_done']);
    });

    it('accepts the plain contact body (spec 052) for a key with no published form', async () => {
      const res = await pub.submit('contact', { name: 'Ada', email: 'ada@example.com', message: 'Hello' });
      expect(res.status).toBe(202);
      expect(res.body).toEqual({ data: { received: true } });
      expect(await prisma.formSubmission.count({ where: { organizationId: orgId, form: 'contact', formId: null } })).toBe(1);
      expect((await pub.submit('contact', { answers: { a: 1 } })).status).toBe(404);
    });

    it('maps the plain contact body onto a published form with those fields', async () => {
      await publishedForm({ key: 'contact', definition: { fields: [{ key: 'name', type: 'short_text' }, { key: 'email', type: 'email', required: true }, { key: 'message', type: 'long_text', required: true }] } });
      const res = await pub.submit('contact', { name: 'Ada', email: 'ada@example.com', message: 'Hello' });
      expect(res.status).toBe(202);
      expect(res.body.data.received).toBe(true);
      const row = await prisma.formSubmission.findFirstOrThrow({ where: { organizationId: orgId, form: 'contact' } });
      expect(row.formId).not.toBeNull();
      expect(row.answers).toEqual({ name: 'Ada', email: 'ada@example.com', message: 'Hello' });
    });

    it('checks Turnstile, honors the honeypot and marks spam without telling', async () => {
      const form = await publishedForm({ settings: { spam: { block_emails: ['@spam.test'], block_words: ['casino'] } } });
      vi.stubEnv('TURNSTILE_SECRET_KEY', 'secret');
      expect((await pub.get('inquiry')).body.data.settings.turnstile).toBe(true);
      expect((await pub.submit('inquiry', { answers })).body.code).toBe('TURNSTILE_FAILED');
      expect((await pub.submit('inquiry', { answers, turnstile_token: 'bad' })).status).toBe(403);

      const honeypot = await pub.submit('inquiry', { answers, website: 'http://bot.test', turnstile_token: 'good' });
      expect(honeypot.status).toBe(202);
      expect(await prisma.formSubmission.count({ where: { formId: form.id } })).toBe(0);
      vi.unstubAllEnvs();
      vi.stubEnv('FORMS_TOKEN_SECRET', 'test-secret');
      vi.stubEnv('RESEND_API_KEY', 'k');
      vi.stubEnv('FORMS_FROM', 'f@loomwork.test');
      read = await token(orgId, 'READ'); // a fresh rate-limit budget

      const blocked = await pub.submit('inquiry', { answers: { ...answers, email: 'x@spam.test' }, started_token: await started(form.id) });
      expect(blocked.status).toBe(202);
      await pub.submit('inquiry', { answers: { ...answers, message: 'Best CASINO' }, started_token: await started(form.id) });
      await pub.submit('inquiry', { answers, started_token: signStartedToken(form.id, Date.now(), 'test-secret') }); // too fast
      await pub.submit('inquiry', { answers, started_token: '123.forged' });
      const rows = await prisma.formSubmission.findMany({ where: { formId: form.id }, orderBy: { createdAt: 'asc' } });
      expect(rows.map((r) => [r.spam, r.spamReason])).toEqual([
        [true, 'blocked_email'],
        [true, 'blocked_word'],
        [true, 'too_fast'],
        [true, 'invalid_start_token'],
      ]);
      expect(emails()).toHaveLength(0); // spam is never processed
      expect((await prisma.form.findUniqueOrThrow({ where: { id: form.id } })).responseCount).toBe(0);
    });

    it('enforces limits and scheduling with 409 FORM_CLOSED', async () => {
      const form = await publishedForm({ settings: { limits: { max_responses: 1, one_per_email: true } } });
      expect((await pub.submit('inquiry', { answers, started_token: await started(form.id) })).status).toBe(202);
      const full = await pub.submit('inquiry', { answers: { ...answers, email: 'b@example.com' }, started_token: await started(form.id) });
      expect(full.status).toBe(409);
      expect(full.body.code).toBe('FORM_CLOSED');

      await admin.patch(`/${form.id}/`, { settings: { limits: { one_per_email: true } } });
      // Duplicate email: same ending as a success so the visitor learns nothing (L9)
      const dup = await pub.submit('inquiry', { answers, started_token: await started(form.id) });
      expect(dup.status).toBe(202);
      expect(dup.body.data.received).toBe(true);
      expect(await prisma.formSubmission.count({ where: { formId: form.id, spam: false, partial: false } })).toBe(1);
      await admin.patch(`/${form.id}/`, { settings: { limits: { close_at: '2020-01-01T00:00:00Z' } } });
      expect((await pub.submit('inquiry', { answers: { ...answers, email: 'c@example.com' }, started_token: await started(form.id) })).status).toBe(409);
      await admin.patch(`/${form.id}/`, { settings: {} });
      await admin.post(`/${form.id}/close/`);
      expect((await pub.submit('inquiry', { answers: { ...answers, email: 'c@example.com' }, started_token: await started(form.id) })).status).toBe(409);
    });

    it('rate limits after 5 submissions from one IP', async () => {
      const form = await publishedForm();
      for (let i = 0; i < 5; i++) expect((await pub.submit('inquiry', { answers, started_token: await started(form.id) })).status).toBe(202);
      expect((await pub.submit('inquiry', { answers })).status).toBe(429);
    });

    it('limits each visitor separately (X-Loomwork-Visitor-IP preferred), and ignores junk auth_token', async () => {
      const form = await publishedForm();
      const token = signStartedToken(form.id, Date.now() - 60_000, 'test-secret');
      const from = (headers: Record<string, string>, query = '') =>
        request(app.server)
          .post(`/v2/forms/inquiry/submissions/${query}`)
          .set({ authorization: `Bearer ${read}`, ...headers })
          .send({ answers, started_token: token });
      for (let i = 0; i < 5; i++) expect((await from({ 'x-loomwork-visitor-ip': '203.0.113.7' })).status).toBe(202);
      expect((await from({ 'x-loomwork-visitor-ip': '203.0.113.7' })).status).toBe(429);
      expect((await from({ 'x-loomwork-visitor-ip': '198.51.100.9' })).status).toBe(202);
      // Junk ?auth_token= must not mint a new bucket when Authorization carries the real key
      for (let i = 0; i < 4; i++) {
        expect((await from({ 'x-loomwork-visitor-ip': '198.51.100.9' }, `?auth_token=junk${i}`)).status).toBe(202);
      }
      expect((await from({ 'x-loomwork-visitor-ip': '198.51.100.9' }, '?auth_token=junk-last')).status).toBe(429);
      // The dedicated header also carries IPv6
      expect((await from({ 'x-loomwork-visitor-ip': '2001:db8::1' })).status).toBe(202);
    });

    it('passes the forwarded visitor IP to Turnstile', async () => {
      await publishedForm();
      vi.stubEnv('TURNSTILE_SECRET_KEY', 'secret');
      await request(app.server).post(`/v2/forms/inquiry/submissions/?auth_token=${read}`).set('x-loomwork-visitor-ip', '203.0.113.50').send({ answers, turnstile_token: 'good' });
      const call = calls.find((c) => c.url.includes('turnstile'))!;
      expect((call.init!.body as URLSearchParams).get('remoteip')).toBe('203.0.113.50');
    });

    it('fires form.submission.created, with answers only for subscriptions that opt in', async () => {
      const plain = await prisma.webhook.create({ data: { organizationId: orgId, name: 'Chat', url: 'https://chat.test/in', events: ['FORM_SUBMISSION_CREATED'], isActive: true } });
      const crm = await prisma.webhook.create({ data: { organizationId: orgId, name: 'CRM', url: 'https://crm.test/in', events: ['FORM_ALL'], isActive: true, includeAnswers: true } });
      const form = await publishedForm();
      add.mockClear();
      await pub.submit('inquiry', { answers, started_token: await started(form.id) });
      const queued = add.mock.calls.map((c) => c[1] as unknown as { webhookId: string; event: string; payload: Record<string, any> });
      const created = queued.filter((q) => q.event === 'form.submission.created');
      expect(created.map((q) => q.webhookId).sort()).toEqual([plain.id, crm.id].sort());
      const toPlain = created.find((q) => q.webhookId === plain.id)!.payload;
      expect(toPlain).toMatchObject({
        event: 'form.submission.created',
        form: { id: form.id, key: 'inquiry', name: 'Inquiry' },
        submission: { status: 'new', disposition: null, assignee: null, tags: [], score: 10 },
        change: null,
        actor: { type: 'respondent', id: null, label: 'Respondent' },
      });
      expect(typeof toPlain.occurred_at).toBe('string');
      expect(toPlain.submission.answers).toBeUndefined();
      expect(JSON.stringify(toPlain)).not.toContain('ada@example.com');
      expect(created.find((q) => q.webhookId === crm.id)!.payload.submission.answers).toMatchObject({ name: 'Ada' });
    });
  });

  // ---------------------------------------------------------------------------
  describe('file answers', () => {
    const fileDef = {
      fields: [
        { key: 'email', type: 'email', required: true },
        { key: 'cv', type: 'file', label: 'CV', required: true, accept: ['application/pdf'] },
      ],
    };
    const pdf = Buffer.from('%PDF-1.7\n1 0 obj\n<<>>\nendobj\n');
    const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
    const upload = (field: string, buf: Buffer, name: string) =>
      request(app.server).post(`/v2/forms/jobs/files/?auth_token=${read}&field=${field}`).attach('file', buf, name);

    it('uploads a checked file and accepts it as the answer', async () => {
      const storage = memoryStorage();
      resetStorageDriver(storage.driver);
      try {
        const form = await publishedForm({ key: 'jobs', definition: fileDef });
        expect((await upload('cv', png, 'cv.pdf')).status).toBe(422); // a PNG named .pdf
        expect((await upload('email', pdf, 'cv.pdf')).status).toBe(422);
        const res = await upload('cv', pdf, 'My CV.pdf');
        expect(res.status).toBe(201);
        expect(res.body.data).toMatchObject({ name: 'My_CV.pdf', size: pdf.length, type: 'application/pdf' });
        expect(storage.files.size).toBe(1);
        expect([...storage.files.keys()][0]).toContain(`/form-uploads/${form.id}/`);

        const forged = await pub.submit('jobs', { answers: { email: 'a@example.com', cv: { id: '00000000-0000-0000-0000-000000000000', url: 'https://evil.example/x.pdf', name: 'x' } }, started_token: await started(form.id) });
        expect(forged.status).toBe(422);
        expect(forged.body.details.errors.cv).toBeDefined();
        const ok = await pub.submit('jobs', { answers: { email: 'a@example.com', cv: res.body.data }, started_token: await started(form.id) });
        expect(ok.status).toBe(202);
        const row = await prisma.formSubmission.findFirstOrThrow({ where: { formId: form.id } });
        expect((row.answers as { cv: { url: string } }).cv.url).toBe(res.body.data.url);
      } finally {
        resetStorageDriver();
      }
    });
  });

  // ---------------------------------------------------------------------------
  describe('save and continue, partial entries', () => {
    it('stores a draft behind a resume token and finishes it on submit', async () => {
      const form = await publishedForm({ settings: { save_and_continue: true, partial_entries: true } });
      const saved = await request(app.server).post(`/v2/forms/inquiry/drafts/?auth_token=${read}`).send({ answers: { name: 'Ada' }, step: 'what' });
      expect(saved.status).toBe(201);
      const tokenValue = saved.body.data.resume_token as string;
      expect(new Date(saved.body.data.expires_at).getTime()).toBeGreaterThan(Date.now() + 29 * 86_400_000);
      expect(await prisma.formDraft.count({ where: { tokenHash: tokenValue } })).toBe(0); // stored hashed

      const again = await request(app.server).post(`/v2/forms/inquiry/drafts/?auth_token=${read}`).send({ answers: { name: 'Ada', email: 'ada@example.com' }, resume_token: tokenValue });
      expect(again.status).toBe(200);
      expect(again.body.data.resume_token).toBe(tokenValue);
      const resumed = await request(app.server).get(`/v2/forms/inquiry/drafts/${tokenValue}/?auth_token=${read}`);
      expect(resumed.body.data).toMatchObject({ answers: { name: 'Ada', email: 'ada@example.com' } });
      expect((await request(app.server).get(`/v2/forms/inquiry/drafts/nope/?auth_token=${read}`)).status).toBe(404);

      // Partial entry visible to editors (but not in the default inbox)
      const partial = await prisma.formSubmission.findFirstOrThrow({ where: { formId: form.id, partial: true } });
      expect(partial.answers).toMatchObject({ name: 'Ada' });
      expect((await admin.get(`/${form.id}/submissions/`)).body.meta.count).toBe(0);
      expect((await admin.get(`/${form.id}/submissions/?partial=true`)).body.meta.count).toBe(1);

      const done = await pub.submit('inquiry', { answers, resume_token: tokenValue, started_token: await started(form.id) });
      expect(done.status).toBe(202);
      const rows = await prisma.formSubmission.findMany({ where: { formId: form.id } });
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({ id: partial.id, partial: false, email: 'ada@example.com' });
      expect(await prisma.formDraft.count()).toBe(0);
    });

    it('refuses drafts when save and continue is off', async () => {
      await publishedForm();
      expect((await request(app.server).post(`/v2/forms/inquiry/drafts/?auth_token=${read}`).send({ answers: {} })).status).toBe(400);
    });
  });

  // ---------------------------------------------------------------------------
  describe('pipeline', () => {
    const pipeline = {
      steps: [
        { id: 'route', type: 'branch', config: { paths: [{ name: 'Big', when: { field: 'guests', op: 'gte', value: 30 }, goto: 'big' }], otherwise: 'notify' } },
        { id: 'big', type: 'update', config: { tags_add: ['large'], status: 'in_progress', due_in_hours: 24 } },
        { id: 'assign', type: 'assign', config: { round_robin: ['sam@harbor.test', 'kim@harbor.test'] } },
        { id: 'notify', type: 'notify', config: { to: ['events@harbor.test', '{email}'], subject: '{topic} for {guests}', body: '{all_fields}' } },
        { id: 'hook', type: 'webhook', config: { url: 'https://hooks.test/in', secret: 'shh', include: ['answers', 'meta'] } },
      ],
    };

    it('routes, assigns round robin, notifies and posts a signed webhook', async () => {
      const form = await publishedForm({ settings: { pipeline } });
      await pub.submit('inquiry', { answers, started_token: await started(form.id) });
      await pub.submit('inquiry', { answers: { ...answers, email: 'b@example.com' }, started_token: await started(form.id) });
      const rows = await prisma.formSubmission.findMany({ where: { formId: form.id }, orderBy: { createdAt: 'asc' } });
      expect(rows.map((r) => r.assignee)).toEqual(['sam@harbor.test', 'kim@harbor.test']);
      expect(rows[0]).toMatchObject({ status: 'in_progress', tags: ['large'] });
      expect(rows[0]!.dueAt!.getTime()).toBeGreaterThan(Date.now() + 23 * 3_600_000);
      expect(emails()[0]).toMatchObject({ to: ['events@harbor.test', 'ada@example.com'], subject: 'Catering for 40' });

      const hook = calls.find((c) => c.url === 'https://hooks.test/in')!;
      const headers = hook.init!.headers as Record<string, string>;
      const sig = createHmac('sha256', 'shh').update(`${headers['X-Loomwork-Timestamp']}.${hook.init!.body as string}`).digest('hex');
      expect(headers['X-Loomwork-Signature']).toBe(`sha256=${sig}`);
      const types = (await prisma.formSubmissionEvent.findMany({ where: { submissionId: rows[0]!.id } })).map((e) => e.type);
      expect(types).toEqual(expect.arrayContaining(['created', 'routed', 'tagged', 'status_changed', 'assigned', 'email_sent', 'webhook_sent']));
    });

    it('records a failing webhook after retries and keeps going', async () => {
      hookStatus = 500;
      const form = await publishedForm({ settings: { pipeline: { steps: [pipeline.steps[4], { id: 'tag', type: 'update', config: { tags_add: ['after'] } }] } } });
      await pub.submit('inquiry', { answers, started_token: await started(form.id) });
      expect(calls.filter((c) => c.url === 'https://hooks.test/in')).toHaveLength(4);
      const row = await prisma.formSubmission.findFirstOrThrow({ where: { formId: form.id } });
      expect(row.tags).toEqual(['after']);
      const failed = await prisma.formSubmissionEvent.findFirstOrThrow({ where: { submissionId: row.id, type: 'step_failed' } });
      expect(failed.data).toMatchObject({ step: 'hook' });
    });

    it('pauses for review and continues on the decision', async () => {
      const form = await publishedForm({
        settings: {
          pipeline: {
            steps: [
              { id: 'review', type: 'review', config: { reviewers: ['chef@harbor.test'], instructions: 'Can we do it?', on_approve: 'yes', on_reject: 'no' } },
              { id: 'yes', type: 'update', config: { disposition: 'qualified' }, next: 'end' },
              { id: 'no', type: 'update', config: { disposition: 'not_qualified' } },
              { id: 'end', type: 'end' },
            ],
          },
        },
      });
      await pub.submit('inquiry', { answers, started_token: await started(form.id) });
      const row = await prisma.formSubmission.findFirstOrThrow({ where: { formId: form.id } });
      expect(row.status).toBe('in_review');
      expect(row.pipeline).toMatchObject({ status: 'paused', waiting: 'review', current: 'review' });
      expect(emails()[0].to).toEqual(['chef@harbor.test']);
      // The link opens the entry in the Admin UI, in this environment
      // Spec 068: one link per outcome, each with a token that carries the intent
      expect(emails()[0].text).toContain(`Approve: https://admin.harbor.test/open/env-harbor/content/forms/${form.id}/entries/${row.id}?decide=approve&t=v1.`);
      expect(emails()[0].text).toContain(`Reject: https://admin.harbor.test/open/env-harbor/content/forms/${form.id}/entries/${row.id}?decide=reject&t=v1.`);

      const decided = await request(app.server)
        .post(`/v2/admin/forms/submissions/${row.id}/review/`)
        .set({ ...auth(), ...person('chef@harbor.test') })
        .send({ decision: 'approve', comment: 'Yes we can' });
      expect(decided.status).toBe(200);
      expect(decided.body.data).toMatchObject({ disposition: 'qualified', status: 'in_progress', pipeline: { status: 'done' } });
      const approved = await prisma.formSubmissionEvent.findFirstOrThrow({ where: { submissionId: row.id, type: 'approved' } });
      expect(approved.data).toMatchObject({ comment: 'Yes we can', actor: 'chef@harbor.test' });
      expect((await admin.post(`/submissions/${row.id}/review/`, { decision: 'approve' })).status).toBe(409);
    });

    it('reruns from a chosen step and resends notifications', async () => {
      const form = await publishedForm({ settings: { pipeline } });
      await pub.submit('inquiry', { answers, started_token: await started(form.id) });
      const row = await prisma.formSubmission.findFirstOrThrow({ where: { formId: form.id } });
      calls.length = 0;
      const rerun = await admin.post(`/submissions/${row.id}/rerun/`, { from_step: 'notify' });
      expect(rerun.status).toBe(200);
      expect(emails()).toHaveLength(1);
      expect(calls.some((c) => c.url.includes('hooks.test'))).toBe(true);
      calls.length = 0;
      const resend = await admin.post(`/submissions/${row.id}/resend/`);
      expect(resend.status).toBe(200);
      expect(emails()).toHaveLength(1);
      expect(calls.some((c) => c.url.includes('hooks.test'))).toBe(false);
      expect((await admin.post(`/submissions/${row.id}/rerun/`, { from_step: 'missing' })).status).toBe(422);
    });

    it('dry-runs a sample entry with no email or webhook sent', async () => {
      const form = await createForm({ settings: { pipeline } });
      const res = await admin.post(`/${form.id}/pipeline/test/`, { answers });
      expect(res.status).toBe(200);
      expect(res.body.data).toMatchObject({ valid: true, errors: [], path: ['route', 'big', 'assign', 'notify', 'hook'], result: { status: 'in_progress', tags: ['large'] } });
      expect(calls).toHaveLength(0);
      const other = await admin.post(`/${form.id}/pipeline/test/`, { answers: { ...answers, topic: 'other' }, steps: pipeline.steps.slice(0, 1) });
      expect(other.body.data.valid).toBe(false);
    });
  });

  // ---------------------------------------------------------------------------
  describe('inbox', () => {
    async function seed() {
      const form = await publishedForm();
      for (const [i, a] of [answers, { ...answers, name: 'Bo', email: 'bo@example.com', topic: 'other' }, { ...answers, name: '=cmd', email: 'cy@example.com', message: 'Needs a tasting menu' }].entries()) {
        await pub.submit('inquiry', { answers: a, started_token: await started(form.id), hidden: { utm_source: i === 0 ? 'ads' : 'mail' } });
      }
      const rows = await prisma.formSubmission.findMany({ where: { formId: form.id }, orderBy: { createdAt: 'asc' } });
      return { form, rows };
    }

    it('lists with filters, search, sort and pages', async () => {
      const { form, rows } = await seed();
      await prisma.formSubmission.update({ where: { id: rows[1]!.id }, data: { status: 'done', tags: ['vip'], assignee: 'sam@harbor.test' } });
      const all = await admin.get(`/${form.id}/submissions/?page_size=2`);
      expect(all.body.meta).toEqual({ count: 3, previous_page: null, next_page: 2 });
      expect(all.body.data[0].answers.name).toBe('=cmd'); // newest first
      expect((await admin.get(`/${form.id}/submissions/?status=done`)).body.data.map((s: { id: string }) => s.id)).toEqual([rows[1]!.id]);
      expect((await admin.get(`/${form.id}/submissions/?tag=vip`)).body.meta.count).toBe(1);
      expect((await admin.get(`/${form.id}/submissions/?assignee=sam@harbor.test`)).body.meta.count).toBe(1);
      expect((await admin.get(`/${form.id}/submissions/?q=tasting`)).body.meta.count).toBe(1);
      expect((await admin.get(`/${form.id}/submissions/?q=BO@EXAMPLE`)).body.meta.count).toBe(1);
      expect((await admin.get(`/${form.id}/submissions/?sort=created_at`)).body.data[0].id).toBe(rows[0]!.id);
      expect((await admin.get(`/${form.id}/submissions/?from=2000-01-01&to=2001-01-01`)).body.meta.count).toBe(0);
      expect((await admin.get(`/${form.id}/submissions/?spam=true`)).body.meta.count).toBe(0);
    });

    it('gets, patches (with timeline and webhook), notes and bulk updates', async () => {
      await prisma.webhook.create({ data: { organizationId: orgId, name: 'CRM', url: 'https://crm.test/in', events: ['FORM_SUBMISSION_UPDATED'], isActive: true } });
      const { form, rows } = await seed();
      const id = rows[0]!.id;
      const one = await admin.get(`/submissions/${id}/`);
      expect(one.body.data).toMatchObject({ id, form: 'inquiry', form_id: form.id, answers: { name: 'Ada' }, status: 'new', read: false });

      const patched = await request(app.server)
        .patch(`/v2/admin/forms/submissions/${id}/`)
        .set({ ...auth(), 'x-loomwork-actor': 'kim@harbor.test' })
        .send({ status: 'in_progress', disposition: 'qualified', assignee: 'kim@harbor.test', tags: ['vip'], due_at: '2027-01-01T00:00:00.000Z', starred: true, read: true, answers: { internal: 'Call back Tuesday' } });
      expect(patched.status).toBe(200);
      expect(patched.body.data).toMatchObject({ status: 'in_progress', disposition: 'qualified', assignee: 'kim@harbor.test', tags: ['vip'], due_at: '2027-01-01T00:00:00.000Z', starred: true, read: true });
      expect(patched.body.data.answers.internal).toBe('Call back Tuesday');
      expect((await admin.patch(`/submissions/${id}/`, { status: 'bogus' })).status).toBe(422);
      expect((await admin.patch(`/submissions/${id}/`, { answers: { name: 'Changed' } })).status).toBe(422);

      const note = await admin.post(`/submissions/${id}/notes/`, { body: 'Ask @sam@harbor.test about the menu' });
      expect(note.status).toBe(201);
      const mention = emails().find((e) => e.to.includes('sam@harbor.test'));
      expect(mention.text).toContain(`https://admin.harbor.test/open/env-harbor/content/forms/`);
      expect(mention.text).toContain(`/entries/${id}`);

      const events = await admin.get(`/submissions/${id}/events/`);
      const types = events.body.data.map((e: { type: string }) => e.type);
      expect(types).toEqual(expect.arrayContaining(['created', 'status_changed', 'disposition_set', 'assigned', 'tagged', 'note']));
      expect(events.body.data.find((e: { type: string }) => e.type === 'status_changed').actor).toBe('kim@harbor.test');
      expect(add.mock.calls.map((c) => (c[1] as unknown as { event: string }).event)).toContain('form.submission.updated');

      const bulk = await admin.patch(`/${form.id}/submissions/`, { ids: [rows[1]!.id, rows[2]!.id], set: { status: 'done', spam: true } });
      expect(bulk.body.data).toEqual({ updated: 2 });
      expect(await prisma.formSubmission.count({ where: { formId: form.id, spam: true, status: 'done' } })).toBe(2);
      expect((await prisma.formSubmissionEvent.findMany({ where: { submissionId: rows[2]!.id, type: 'marked_spam' } })).length).toBe(1);
      expect((await admin.patch(`/${form.id}/submissions/`, { ids: [], set: {} })).status).toBe(422);
    });

    it('reports totals, funnel and field summaries', async () => {
      const { form } = await seed();
      await pub.event('inquiry', 'view');
      await pub.event('inquiry', 'view');
      await pub.event('inquiry', 'start');
      const res = await admin.get(`/${form.id}/report/`);
      expect(res.status).toBe(200);
      expect(res.body.data.totals).toMatchObject({ submissions: 3, by_status: { new: 3 } });
      expect(res.body.data.funnel).toMatchObject({ views: 2, starts: 1, submissions: 3 });
      expect(res.body.data).toMatchObject({ views: 2, starts: 1, completion_rate: 3 });
      expect(res.body.data.daily.length).toBeGreaterThanOrEqual(30);
      const topic = res.body.data.fields.find((f: { key: string }) => f.key === 'topic');
      expect(topic.choices).toEqual([{ value: 'catering', label: 'Catering', count: 2 }, { value: 'other', label: 'Something else', count: 1 }]);
    });

    it('exports CSV (formula-safe) and JSON with the same filters', async () => {
      const { form } = await seed();
      const csv = await admin.get(`/${form.id}/export.csv`);
      expect(csv.status).toBe(200);
      expect(csv.headers['content-type']).toMatch(/text\/csv/);
      expect(csv.headers['content-disposition']).toMatch(/attachment; filename="inquiry-submissions.csv"/);
      expect(csv.text).toContain(`"'=cmd"`);
      expect(csv.text.split('\r\n').filter(Boolean)).toHaveLength(4);
      const json = await admin.get(`/${form.id}/export.json?q=tasting`);
      expect(json.body.data).toHaveLength(1);
      expect(json.body.data[0].answers.message).toBe('Needs a tasting menu');
    });
  });

  // ---------------------------------------------------------------------------
  describe('form webhook events', () => {
    type Queued = { webhookId: string; event: string; payload: Record<string, any> };
    const queued = () => add.mock.calls.map((c) => c[1] as unknown as Queued);
    const events = () => queued().map((q) => q.event);

    beforeEach(async () => {
      await prisma.webhook.create({ data: { organizationId: orgId, name: 'All', url: 'https://all.test/in', events: ['FORM_ALL'], isActive: true } });
    });

    it('fires form.published and form.closed with the actor', async () => {
      const form = await createForm();
      add.mockClear();
      await request(app.server).post(`/v2/admin/forms/${form.id}/publish/`).set({ ...auth(), 'x-loomwork-actor': 'kim@harbor.test' });
      await admin.post(`/${form.id}/close/`);
      expect(events()).toEqual(['form.published', 'form.closed']);
      expect(queued()[0]!.payload).toMatchObject({ event: 'form.published', submission: null, change: { field: 'published_version', from: null, to: 1 }, actor: { type: 'user', id: 'kim@harbor.test' } });
      expect(queued()[1]!.payload).toMatchObject({ change: { field: 'status', from: 'published', to: 'closed' }, actor: { type: 'api_key', id: write.slice(0, 12) } });
    });

    it('fires status, disposition and assignment events from Admin changes and bulk changes', async () => {
      const form = await publishedForm();
      await pub.submit('inquiry', { answers, started_token: await started(form.id) });
      const row = await prisma.formSubmission.findFirstOrThrow({ where: { formId: form.id } });
      add.mockClear();
      await admin.patch(`/submissions/${row.id}/`, { status: 'done' });
      expect(events()).toEqual(['form.submission.updated', 'form.submission.status_changed']);
      expect(queued()[1]!.payload).toMatchObject({ change: { field: 'status', from: 'new', to: 'done' }, submission: { id: row.id, status: 'done' } });
      expect(queued()[0]!.payload.change).toMatchObject({ field: 'status', from: 'new', to: 'done' });
      add.mockClear();
      await admin.patch(`/${form.id}/submissions/`, { ids: [row.id], set: { disposition: 'qualified', assignee: 'sam@harbor.test' } });
      expect(events()).toEqual(['form.submission.updated', 'form.submission.disposition_set', 'form.submission.assigned']);
      expect(queued()[0]!.payload.change).toBeNull();
      add.mockClear();
      await admin.patch(`/submissions/${row.id}/`, { status: 'done' }); // no change, no event
      expect(events()).toEqual([]);
    });

    it('fires note, review and pipeline events', async () => {
      const form = await publishedForm({
        settings: {
          pipeline: {
            steps: [
              { id: 'assign', type: 'assign', config: { to: 'sam@harbor.test' } },
              { id: 'hook', type: 'webhook', config: { url: 'https://hooks.test/in' } },
              { id: 'review', type: 'review', config: { reviewers: ['chef@harbor.test'], on_reject: 'tag' } },
              { id: 'tag', type: 'update', config: { status: 'done' } },
            ],
          },
        },
      });
      hookStatus = 500;
      add.mockClear();
      await pub.submit('inquiry', { answers, started_token: await started(form.id) });
      expect(events()).toEqual(['form.submission.assigned', 'form.pipeline.step_failed', 'form.submission.status_changed', 'form.submission.review_requested', 'form.submission.created']);
      expect(queued()[0]!.payload).toMatchObject({ change: { field: 'assignee', from: null, to: 'sam@harbor.test' }, actor: { type: 'system', id: 'pipeline' } });
      const row = await prisma.formSubmission.findFirstOrThrow({ where: { formId: form.id } });
      const failed = await prisma.formSubmissionEvent.findFirstOrThrow({ where: { submissionId: row.id, type: 'webhook_failed' } });
      expect((failed.data as { attempts: unknown[] }).attempts).toHaveLength(4);

      add.mockClear();
      await request(app.server).post(`/v2/admin/forms/submissions/${row.id}/notes/`).set({ ...auth(), 'x-loomwork-actor': 'kim@harbor.test' }).send({ body: 'Looks good' });
      expect(events()).toEqual(['form.submission.note_added']);
      expect(queued()[0]!.payload.actor).toMatchObject({ type: 'user', id: 'kim@harbor.test' });

      add.mockClear();
      await request(app.server).post(`/v2/admin/forms/submissions/${row.id}/review/`).set({ ...auth(), ...person('chef@harbor.test') }).send({ decision: 'reject' });
      // Spec 068: `decided` beside `rejected`, with the outcome
      expect(events()).toEqual(['form.submission.rejected', 'form.submission.decided', 'form.submission.status_changed', 'form.submission.status_changed', 'form.submission.updated']);
      expect(queued()[1]!.payload.change).toEqual({ field: 'decision', from: null, to: 'reject' });
      expect(queued()[0]!.payload.actor).toMatchObject({ type: 'user', id: 'chef@harbor.test' });
      expect(queued().every((q) => q.payload.submission.answers === undefined)).toBe(true);
    });
  });
});
