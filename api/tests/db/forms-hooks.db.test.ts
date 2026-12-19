/**
 * Hooks around forms (spec 067), through the real routes and database: a gate on a response and on a review
 * decision, what a gate is shown of the answers, and the pipeline's `hook` step.
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach, vi } from 'vitest';
import { fileURLToPath } from 'node:url';

const { add } = vi.hoisted(() => ({ add: vi.fn(async () => ({})) }));
vi.mock('../../src/jobs/webhooks/webhook.queue.js', () => ({ getWebhookQueue: () => ({ add }) }));

import request from 'supertest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../../src/app.js';
import { prisma } from '../../src/shared/database/client.js';
import { generateApiToken, hashToken } from '../../src/shared/auth/token.js';
import { signStartedToken } from '../../src/modules/forms/tokens.js';
import { runnerIo } from '../../src/modules/forms/runner.js';
import { resetVisitorLimits } from '../../src/modules/forms/visitor.js';
import { resetAutoreplyLimits } from '../../src/modules/forms/autoreply-limit.js';
import { getAuditWriter } from '../../src/shared/audit/writer.js';
import { initCodeHooks, setHookSource, stopCodeHooks } from '../../src/shared/hooks/index.js';
import { createOrganization } from './fixtures.js';

const FIXTURES = fileURLToPath(new URL('../unit/hooks/fixtures', import.meta.url));
const definition = {
  fields: [
    { key: 'name', type: 'short_text', label: 'Your name', required: true },
    { key: 'email', type: 'email', label: 'Email', required: true },
    { key: 'guests', type: 'number', label: 'Guests' },
    { key: 'phone', type: 'short_text', label: 'Phone' },
  ],
};
type Sent = { url: string; headers: Record<string, string>; json: any };

describe('hooks around forms (database)', () => {
  let app: FastifyInstance;
  let orgId: string;
  let otherOrg: string;
  let read: string;
  let write: string;
  let otherWrite: string;
  let sent: Sent[];
  let emails: Array<{ to: string[]; subject: string }>;
  let answer: (request: Sent) => Response | Promise<Response>;

  const token = async (organizationId: string, type: 'READ' | 'WRITE') => {
    const t = generateApiToken(type);
    await prisma.apiToken.create({ data: { name: type, token: hashToken(t), tokenPrefix: t.slice(0, 12), type, organizationId } });
    return t;
  };
  const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status, headers: { 'Content-Type': 'application/json' } });

  beforeAll(async () => {
    app = await buildApp({ logger: false });
    await app.ready();
    runnerIo.sleep = async () => {};
  });
  afterAll(async () => {
    await stopCodeHooks();
    await app.close();
  });

  beforeEach(async () => {
    resetVisitorLimits();
    resetAutoreplyLimits();
    orgId = (await createOrganization('hooks')).id;
    otherOrg = (await createOrganization('hooks-other')).id;
    await prisma.organization.update({ where: { id: orgId }, data: { externalId: 'env-hooks', settings: { forms: { notify_to: 'info@harbor.test' } } } });
    read = await token(orgId, 'READ');
    write = await token(orgId, 'WRITE');
    otherWrite = await token(otherOrg, 'WRITE');
    sent = [];
    emails = [];
    answer = () => json({ allow: true });
    vi.stubEnv('RESEND_API_KEY', 'k');
    vi.stubEnv('FORMS_FROM', 'Forms <forms@loomwork.test>');
    vi.stubEnv('FORMS_TOKEN_SECRET', 'test-secret');
    vi.stubEnv('JWT_SECRET', 'test-jwt-secret-change-in-production-32chars');
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      if (String(url).includes('resend')) {
        emails.push(JSON.parse(init!.body as string));
        return json({ id: 'e1' });
      }
      const headers = Object.fromEntries(Object.entries((init?.headers ?? {}) as Record<string, string>).map(([k, v]) => [k.toLowerCase(), v]));
      const request = { url: String(url), headers, json: JSON.parse(typeof init?.body === 'string' ? init.body : Buffer.from(init?.body as Buffer).toString('utf8')) };
      sent.push(request);
      return answer(request);
    });
  });
  afterEach(async () => {
    await stopCodeHooks();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  const auth = (key = write) => ({ authorization: `Bearer ${key}` });
  const api = {
    post: (path: string, body: object = {}, key = write) => request(app.server).post(path).set(auth(key)).send(body),
    patch: (path: string, body: object) => request(app.server).patch(path).set(auth()).send(body),
    get: (path: string) => request(app.server).get(path).set(auth()),
  };
  const gate = async (over: object = {}, key = write) => {
    const res = await api.post('/v2/admin/hooks/gates/', { name: 'Checker', url: 'https://gate.test/check', ...over }, key);
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    return res.body.data as { id: string };
  };
  async function form(steps: unknown[] = []) {
    const res = await api.post('/v2/admin/forms/', { key: 'inquiry', name: 'Inquiry', definition, settings: { pipeline: { steps } } });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    expect((await api.post(`/v2/admin/forms/${res.body.data.id}/publish/`)).status).toBe(200);
    return res.body.data as { id: string };
  }
  const ANSWERS = { name: 'Ada Lovelace', email: 'ada@example.com', guests: 40, phone: ' 555 0100 ' };
  const submit = (f: { id: string }, a: object = ANSWERS, old = 60_000) =>
    request(app.server).post(`/v2/forms/inquiry/submissions/?auth_token=${read}`).send({ answers: a, started_token: signStartedToken(f.id, Date.now() - old, 'test-secret') });
  const stored = (f: { id: string }) => prisma.formSubmission.findMany({ where: { formId: f.id }, orderBy: { createdAt: 'asc' } });
  const timeline = async (id: string) => (await prisma.formSubmissionEvent.findMany({ where: { submissionId: id }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] })).map((e) => ({ type: e.type, data: e.data as any }));

  describe('a gate on a response', () => {
    it('refuses it: the visitor gets the message and nothing is stored', async () => {
      const f = await form();
      await gate({ events: ['forms:submission:before_create'] });
      answer = () => json({ allow: false, message: 'We are not taking bookings for that date.' });
      const res = await submit(f);
      expect(res.status).toBe(422);
      expect(res.body).toEqual({ status: 422, code: 'HOOK_REFUSED', message: 'We are not taking bookings for that date.', details: { event: 'forms:submission:before_create' } });
      expect(await stored(f)).toEqual([]);
      expect((await prisma.form.findUniqueOrThrow({ where: { id: f.id } })).responseCount).toBe(0);
      expect(emails).toEqual([]);
    });

    it('is shown field names only, unless it is set to receive answers', async () => {
      const f = await form();
      const g = await gate({ events: ['forms:submission:before_create'] });
      expect((await submit(f)).status).toBeLessThan(300);
      expect(sent[0]!.json).toMatchObject({ event: 'forms:submission:before_create', actor: { type: 'visitor' }, payload: { target: { form: 'inquiry', form_id: f.id }, input: { fields: ['name', 'email', 'guests', 'phone'] } } });
      expect(JSON.stringify(sent[0]!.json)).not.toContain('Ada');
      expect(JSON.stringify(sent[0]!.json)).not.toContain('ada@example.com');

      await api.patch(`/v2/admin/hooks/gates/${g.id}/`, { include_answers: true });
      expect((await submit(f, { ...ANSWERS, email: 'two@example.com' })).status).toBeLessThan(300);
      // What the gate sees is what would be stored: validated and tidied
      expect(sent[1]!.json.payload.input).toEqual({ answers: { name: 'Ada Lovelace', email: 'two@example.com', guests: 40, phone: '555 0100' }, hidden: {} });
    });

    it('may patch the answers, which are validated again; a patch that is not valid is dropped', async () => {
      const f = await form();
      await gate({ events: ['forms:submission:before_create'], include_answers: true });
      answer = () => json({ allow: true, patch: { answers: { phone: '+1 555 0100' } } });
      expect((await submit(f)).status).toBeLessThan(300);
      expect((await stored(f))[0]!.answers).toEqual({ name: 'Ada Lovelace', email: 'ada@example.com', guests: 40, phone: '+1 555 0100' });

      const bad: object[] = [
        { answers: { email: 'not an address' } },
        { answers: { name: '' } },
        { answers: { no_such_field: 'x' } },
        { hidden: { utm_source: 'forged' } },
        { organizationId: otherOrg },
        { answers: 'text' },
      ];
      for (const [i, patch] of bad.entries()) {
        answer = () => json({ allow: true, patch });
        resetVisitorLimits();
        expect((await submit(f, { ...ANSWERS, email: `p${i}@example.com` })).status).toBeLessThan(300);
        const row = (await stored(f)).at(-1)!;
        expect([i, row.answers, row.hidden]).toEqual([i, { name: 'Ada Lovelace', email: `p${i}@example.com`, guests: 40, phone: '555 0100' }, {}]);
      }
      expect(await prisma.formSubmission.count({ where: { organizationId: otherOrg } })).toBe(0);
    });

    it('sees the response as the transforms before it left it, and a second transform builds on the first', async () => {
      const f = await form();
      const seen: unknown[] = [];
      const hook = (name: string, kind: 'transform' | 'gate', priority: number, call: (payload: any) => unknown) => ({ name, kind, source: 'module' as const, priority, timeoutMs: 500, failMode: 'closed' as const, call: async (payload: any) => call(payload) });
      setHookSource('test', (event) =>
        event !== 'forms:submission:before_create'
          ? []
          : [
              hook('a-tidy', 'transform', 1, (p) => ({ ...p.input, answers: { ...p.input.answers, phone: String(p.input.answers.phone).replace(/\D/g, '') } })),
              hook('b-prefix', 'transform', 2, (p) => ({ ...p.input, answers: { ...p.input.answers, phone: `+1${p.input.answers.phone}` } })),
              hook('c-check', 'gate', 1, (p) => (seen.push(p.input), { allow: /^\+1\d+$/.test(p.input.answers.phone), message: 'Phone number not recognised' })),
            ]
      );
      await gate({ events: ['forms:submission:before_create'], include_answers: true, priority: 5 });
      const blind = await gate({ name: 'Blind', events: ['forms:submission:before_create'], priority: 6 });
      try {
        expect((await submit(f, { ...ANSWERS, phone: '(555) 010-0100' })).status).toBeLessThan(300);
      } finally {
        setHookSource('test', null);
      }
      expect((await stored(f))[0]!.answers).toMatchObject({ phone: '+15550100100' });
      // The code gate, the HTTP gate with answers and the one without all saw the transformed response
      expect(seen).toEqual([{ answers: { name: 'Ada Lovelace', email: 'ada@example.com', guests: 40, phone: '+15550100100' }, hidden: {} }]);
      expect(sent[0]!.json.payload.input.answers.phone).toBe('+15550100100');
      expect(sent.find((s) => s.headers['x-loomwork-hook'] === blind.id)!.json.payload.input).toEqual({ fields: ['name', 'email', 'guests', 'phone'] });
    });

    it('does not tell a visitor the names of the installation\'s hooks', async () => {
      const f = await form();
      await gate({ name: 'Internal fraud scoring v2', events: ['forms:submission:before_create'], timeout_ms: 150 });
      for (const reply of [() => json({ allow: false }), () => json({}, 500), () => new Promise<Response>(() => {})]) {
        answer = reply;
        resetVisitorLimits();
        const res = await submit(f);
        expect(res.status).toBe(422);
        expect(res.body).toEqual({ status: 422, code: 'HOOK_REFUSED', message: 'This response could not be accepted. Please try again later.', details: { event: 'forms:submission:before_create' } });
        expect(JSON.stringify(res.body)).not.toContain('fraud');
      }
      // A message the gate chose is shown as it is
      answer = () => json({ allow: false, message: 'Bookings are closed.' });
      resetVisitorLimits();
      expect((await submit(f)).body.message).toBe('Bookings are closed.');
    });

    it('covers the plain contact route too', async () => {
      await gate({ events: ['forms:submission:before_create'], include_answers: true });
      answer = () => json({ allow: false, message: 'Closed.' });
      const res = await request(app.server).post(`/v2/forms/contact/submissions/?auth_token=${read}`).send({ name: 'Ada', email: 'ada@example.com', message: 'Hello there' });
      expect(res.status).toBe(422);
      expect(res.body.message).toBe('Closed.');
      expect(await prisma.formSubmission.count({ where: { organizationId: orgId } })).toBe(0);
      expect(sent[0]!.json.payload).toMatchObject({ target: { form: 'contact' }, input: { answers: { name: 'Ada', email: 'ada@example.com', message: 'Hello there' } } });
      // A patch cannot change a response that has no form to validate it against
      answer = () => json({ allow: true, patch: { answers: { message: 'Rewritten' } } });
      resetVisitorLimits();
      expect((await request(app.server).post(`/v2/forms/contact/submissions/?auth_token=${read}`).send({ name: 'Ada', email: 'ada@example.com', message: 'Hello there' })).status).toBeLessThan(300);
      expect((await prisma.formSubmission.findFirstOrThrow({ where: { organizationId: orgId } })).message).toBe('Hello there');
    });

    it('is not asked about spam, a response that is not valid, or another environment\'s form', async () => {
      const f = await form();
      await gate({ events: ['forms:submission:before_create'] });
      answer = () => json({ allow: false });
      // Sent a second after the form was loaded: held as spam, with the normal ending
      expect((await submit(f, ANSWERS, 500)).status).toBeLessThan(300);
      expect((await stored(f))[0]).toMatchObject({ spam: true });
      // Not valid: the form's own answer comes first
      expect((await submit(f, { name: 'A' })).body.code).toBe('VALIDATION_ERROR');
      expect(sent).toEqual([]);
      // A gate of another environment has nothing to do with this form
      await prisma.hookGate.deleteMany({});
      await gate({ events: ['forms:submission:before_create'] }, otherWrite);
      expect((await submit(f, { ...ANSWERS, email: 'ok@example.com' })).status).toBeLessThan(300);
      expect(sent).toEqual([]);
    });

    it('that fails: refused when closed, stored when open', async () => {
      const f = await form();
      const g = await gate({ events: ['forms:submission:before_create'], timeout_ms: 150 });
      answer = () => json({}, 500);
      const res = await submit(f);
      expect(res.body).toMatchObject({ status: 422, code: 'HOOK_REFUSED', message: 'This response could not be accepted. Please try again later.' });
      expect(await stored(f)).toHaveLength(0);
      await api.patch(`/v2/admin/hooks/gates/${g.id}/`, { fail_mode: 'open' });
      expect((await submit(f)).status).toBeLessThan(300);
      expect(await stored(f)).toHaveLength(1);
    });
  });

  describe('a gate on a review decision', () => {
    const REVIEW = [{ id: 'legal', type: 'review', config: { reviewers: ['boss@harbor.test'], on_reject: 'no' } }, { id: 'yes', type: 'update', config: { tags_add: ['approved'] } }, { id: 'end1', type: 'end' }, { id: 'no', type: 'update', config: { tags_add: ['rejected'] } }];

    it('refuses the decision and the response keeps waiting; a transform-like patch may change the comment, not the decision', async () => {
      const f = await form(REVIEW);
      expect((await submit(f)).status).toBeLessThan(300);
      const row = (await stored(f))[0]!;
      await gate({ events: ['forms:review:before_decide'] });

      answer = () => json({ allow: false, message: 'A second reviewer is needed for 40 guests.' });
      const refused = await api.post(`/v2/admin/forms/submissions/${row.id}/review/`, { decision: 'approve', comment: 'Fine' });
      expect(refused.status).toBe(422);
      expect(refused.body).toMatchObject({ code: 'HOOK_REFUSED', message: 'A second reviewer is needed for 40 guests.', details: { event: 'forms:review:before_decide' } });
      expect(sent.at(-1)!.json.payload).toEqual({ target: { form: 'inquiry', form_id: f.id, submission_id: row.id, step: 'legal' }, input: { decision: 'approve', comment: 'Fine' } });
      expect(((await prisma.formSubmission.findUniqueOrThrow({ where: { id: row.id } })).pipeline as any).status).toBe('paused');

      // A patch that flips the decision is dropped; one that edits the comment is used
      answer = () => json({ allow: true, patch: { decision: 'reject' } });
      const ok = await api.post(`/v2/admin/forms/submissions/${row.id}/review/`, { decision: 'approve', comment: 'Fine' });
      expect(ok.status).toBe(200);
      const after = await prisma.formSubmission.findUniqueOrThrow({ where: { id: row.id } });
      expect(after.tags).toEqual(['approved']);
      expect((after.pipeline as any).reviews.legal).toMatchObject({ decision: 'approve', comment: 'Fine' });
    });
  });

  describe('the pipeline\'s hook step', () => {
    const steps = (gateId: string) => [
      { id: 'check', name: 'Credit check', type: 'hook', config: { gate: gateId, body: { email: '{email}', guests: '{guests}' }, capture: { score: 'score', tier: 'customer.tier' } } },
      { id: 'route', type: 'branch', config: { paths: [{ name: 'Allowed', when: { field: '$steps.check.output.allow', op: 'eq', value: true }, goto: 'ok' }], otherwise: 'refused' } },
      { id: 'ok', type: 'update', config: { tags_add: ['tier-{steps.check.output.tier}', 'score-{steps.check.output.score}'] } },
      { id: 'done', type: 'end' },
      { id: 'refused', type: 'notify', config: { to: ['team@harbor.test'], subject: 'Refused: {steps.check.output.message}' } },
    ];

    it('asks the gate, captures its answer and lets a branch route on it', async () => {
      const g = await gate();
      const f = await form(steps(g.id));
      answer = () => json({ allow: true, message: 'Good standing', patch: { score: 72, customer: { tier: 'gold' }, answers: { name: 'Changed' } } });
      expect((await submit(f)).status).toBeLessThan(300);
      const row = (await stored(f))[0]!;
      expect(sent[0]!.json).toMatchObject({ event: 'forms:step:before_run', actor: { type: 'system', id: 'pipeline' }, payload: { target: { form: 'inquiry', form_id: f.id, submission_id: row.id, step: 'check' }, input: { email: 'ada@example.com', guests: 40 } } });
      expect(sent[0]!.headers['x-loomwork-signature']).toMatch(/^sha256=/);
      expect((row.pipeline as any).outputs.check).toEqual({ allow: true, message: 'Good standing', score: 72, tier: 'gold' });
      expect(row.tags).toEqual(['tier-gold', 'score-72']);
      // The patch changed nothing in the response
      expect((row.answers as any).name).toBe('Ada Lovelace');
      expect((await timeline(row.id)).find((e) => e.type === 'hook_called')!.data).toMatchObject({ step: 'check', gate: g.id, hook: 'Checker', allow: true, captured: expect.arrayContaining(['allow', 'message', 'score', 'tier']) });

      // A refusal is an answer: the step does not fail, and the branch goes the other way
      answer = () => json({ allow: false, message: 'Outstanding balance' });
      expect((await submit(f, { ...ANSWERS, email: 'two@example.com' })).status).toBeLessThan(300);
      const second = (await stored(f))[1]!;
      expect((second.pipeline as any).outputs.check).toEqual({ allow: false, message: 'Outstanding balance' });
      expect((second.pipeline as any).status).toBe('done');
      expect(second.tags).toEqual([]);
      expect(emails.at(-1)).toMatchObject({ to: ['team@harbor.test'], subject: 'Refused: Outstanding balance' });

      await getAuditWriter().flush();
      const audit = await prisma.auditEvent.findMany({ where: { organizationId: orgId, action: { startsWith: 'hooks.gate.' }, resourceName: 'Checker' }, orderBy: { timestamp: 'asc' } });
      expect(audit.map((e) => e.action).filter((a) => a !== 'hooks.gate.created')).toEqual(['hooks.gate.allowed', 'hooks.gate.refused']);
      expect(JSON.stringify(audit)).not.toContain('ada@example.com');
    });

    it('follows the gate\'s failure mode when it cannot answer, and says so on the timeline', async () => {
      const g = await gate({ timeout_ms: 150 });
      const f = await form(steps(g.id));
      answer = () => json({ nonsense: true });
      await submit(f);
      const row = (await stored(f))[0]!;
      expect((row.pipeline as any).outputs.check).toEqual({ allow: false, message: '' });
      expect((await timeline(row.id)).find((e) => e.type === 'hook_failed')!.data).toMatchObject({ step: 'check', reason: 'error', allow: false });
      expect(emails.at(-1)!.subject).toBe('Refused:');

      await api.patch(`/v2/admin/hooks/gates/${g.id}/`, { fail_mode: 'open' });
      await submit(f, { ...ANSWERS, email: 'two@example.com' });
      expect(((await stored(f))[1]!.pipeline as any).outputs.check).toEqual({ allow: true, message: '' });

      // Switched off after the form was saved: nothing can answer, so nothing is allowed
      await api.patch(`/v2/admin/hooks/gates/${g.id}/`, { is_active: false });
      await submit(f, { ...ANSWERS, email: 'three@example.com' });
      const third = (await stored(f))[2]!;
      expect((third.pipeline as any).outputs.check).toEqual({ allow: false, message: '' });
      expect((await timeline(third.id)).find((e) => e.type === 'hook_failed')!.data).toMatchObject({ reason: 'missing' });
      // That, too, is a gate decision in the audit log
      await getAuditWriter().flush();
      expect(await prisma.auditEvent.count({ where: { organizationId: orgId, action: 'hooks.gate.failed', metadata: { path: ['reason'], equals: 'missing' } } })).toBe(1);
    });

    it('does not send answers to a gate that is not set to receive them, unless the step designs its own body', async () => {
      const g = await gate();
      const f = await form([{ id: 'ask', type: 'hook', config: { gate: g.id } }]);
      await submit(f);
      expect({ ...sent[0]!.json.payload.input, fields: [...sent[0]!.json.payload.input.fields].sort() }).toEqual({ fields: ['email', 'guests', 'name', 'phone'], outputs: {} });
      expect(JSON.stringify(sent[0]!.json)).not.toContain('ada@example.com');
      await api.patch(`/v2/admin/hooks/gates/${g.id}/`, { include_answers: true });
      resetVisitorLimits();
      await submit(f, { ...ANSWERS, email: 'two@example.com' });
      expect(sent[1]!.json.payload.input).toMatchObject({ answers: { email: 'two@example.com' }, hidden: {}, outputs: {} });
      // A body that is not an object is refused on save, not swapped for everything
      const bad = await api.post('/v2/admin/forms/', { key: 'badbody', name: 'B', definition, settings: { pipeline: { steps: [{ id: 'h', type: 'hook', config: { gate: g.id, body: ['{email}'] } }] } } });
      expect(bad.status).toBe(422);
      expect(JSON.stringify(bad.body.details)).toContain('body must be an object');
    });

    it('is checked when the pipeline is saved', async () => {
      const g = await gate();
      const theirs = await gate({ name: 'Theirs' }, otherWrite);
      const save = (config: object, more: object[] = []) => api.post('/v2/admin/forms/', { key: `f${Math.random().toString(36).slice(2, 8)}`, name: 'F', definition, settings: { pipeline: { steps: [{ id: 'h', type: 'hook', config }, ...more] } } });
      const errors = async (config: object, more: object[] = []) => {
        const res = await save(config, more);
        expect(res.status).toBe(422);
        return JSON.stringify(res.body.details);
      };
      expect(await errors({})).toContain('hook needs \\"gate\\"');
      expect(await errors({ gate: g.id, module: 'x' })).toContain('not both');
      expect(await errors({ gate: 'no-such-gate' })).toContain('there is no HTTP gate');
      // Another environment's gate does not exist here
      expect(await errors({ gate: theirs.id })).toContain('there is no HTTP gate');
      expect(await errors({ module: 'inspect' })).toContain('there is no code hook');
      expect(await errors({ gate: g.id, url: 'https://elsewhere.test' })).toContain('a hook step has no \\"url\\"');
      expect(await errors({ gate: g.id, capture: { allow: 'x' } })).toContain('always gives');
      expect(await errors({ gate: g.id, capture: { 'bad name': 'x' } })).toContain('not a capture name');
      expect(await errors({ gate: g.id, body: { a: '{no_such_field}' } })).toContain('no_such_field');
      // A later step may use what the hook gives, and nothing it does not
      expect(await errors({ gate: g.id }, [{ id: 'n', type: 'notify', config: { to: ['a@harbor.test'], subject: '{steps.h.output.score}' } }])).toContain('steps.h.output.score');
      expect((await save({ gate: g.id, capture: { score: 'score' } }, [{ id: 'n', type: 'notify', config: { to: ['a@harbor.test'], subject: '{steps.h.output.allow} {steps.h.output.message} {steps.h.output.score}' } }])).status).toBe(201);
    });

    it('offers its outputs to later steps, and can be tried in a dry run without calling anything', async () => {
      const g = await gate();
      const f = await form(steps(g.id));
      const vars = (await api.get(`/v2/admin/forms/${f.id}/pipeline/variables/`)).body.data;
      expect(vars.variables.refused.map((v: any) => v.variable)).toEqual(expect.arrayContaining(['{steps.check.output.allow}', '{steps.check.output.message}', '{steps.check.output.score}', '{steps.check.output.tier}']));
      expect(vars.variables.check.map((v: any) => v.variable).filter((v: string) => v.startsWith('{steps.'))).toEqual([]);

      const dry = await api.post(`/v2/admin/forms/${f.id}/pipeline/test/`, { answers: ANSWERS, sample_outputs: { check: { allow: false, message: 'Sample no' } } });
      expect(dry.status).toBe(200);
      expect(dry.body.data.path).toEqual(['check', 'route', 'refused']);
      expect(sent).toEqual([]);
      const allowed = await api.post(`/v2/admin/forms/${f.id}/pipeline/test/`, { answers: ANSWERS, sample_outputs: { check: { tier: 'gold', score: 9 } } });
      expect(allowed.body.data.path).toEqual(['check', 'route', 'ok', 'done']);
      expect(allowed.body.data.resolved.find((r: any) => r.step === 'check')).toMatchObject({ hook: { gate: g.id }, body: { email: 'ada@example.com', guests: 40 }, outputs: { allow: true, tier: 'gold', score: 9 } });
    });

    it('can call a code hook by name', async () => {
      await initCodeHooks({ HOOKS_DIR: FIXTURES, HOOKS_ENABLED: 'inspect.mjs' });
      const f = await form([{ id: 'ask', type: 'hook', config: { module: 'inspect' } }, { id: 'tag', type: 'update', config: { tags_add: ['asked'] }, when: { field: '$steps.ask.output.allow', op: 'eq', value: true } }]);
      expect((await submit(f)).status).toBeLessThan(300);
      const row = (await stored(f))[0]!;
      expect((row.pipeline as any).outputs.ask.allow).toBe(true);
      // The module saw no environment variables
      expect(JSON.parse((row.pipeline as any).outputs.ask.message).env).toEqual([]);
      expect(row.tags).toEqual(['asked']);
      expect((await timeline(row.id)).find((e) => e.type === 'hook_called')!.data).toMatchObject({ module: 'inspect', hook: 'inspect' });
    });
  });
});
