/**
 * Spec 066 through the real routes and database: a form saved with variables, a response whose pipeline calls a
 * (stubbed) receiver, values captured from the answer and used by later steps, a review whose decision later
 * steps read, the dry run, and secrets a person could not see being kept on save.
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach, vi } from 'vitest';

const { add } = vi.hoisted(() => ({ add: vi.fn(async () => ({})) }));
vi.mock('../../src/jobs/webhooks/webhook.queue.js', () => ({ getWebhookQueue: () => ({ add }) }));

import request from 'supertest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../../src/app.js';
import { prisma } from '../../src/shared/database/client.js';
import { generateApiToken, hashToken } from '../../src/shared/auth/token.js';
import { signStartedToken } from '../../src/modules/forms/tokens.js';
import { runnerIo, retryStepNow } from '../../src/modules/forms/runner.js';
import { resetVisitorLimits } from '../../src/modules/forms/visitor.js';
import { resetAutoreplyLimits } from '../../src/modules/forms/autoreply-limit.js';
import { createOrganization } from './fixtures.js';

const definition = {
  fields: [
    { key: 'name', type: 'short_text', label: 'Your name', required: true },
    { key: 'email', type: 'email', label: 'Email', required: true },
    { key: 'manager', type: 'email', label: 'Manager' },
    { key: 'guests', type: 'number', label: 'Guests' },
    { key: 'contact', type: 'short_text', label: 'Who else should hear about this?' },
    { key: 'message', type: 'long_text', label: 'Message' },
  ],
};

const steps = [
  {
    id: 'crm', name: 'CRM', type: 'webhook',
    config: {
      url: 'https://hooks.test/leads/{name}?who={email}',
      secret: 'whsec_step_secret_123456',
      headers: { Authorization: 'Bearer crm-token-abcdef', 'X-Guests': '{guests}' },
      body: { lead: { name: '{name}', guests: '{guests}', note: '{message}' }, ref: '{submission.id}' },
      capture: { lead_id: 'data.id', owner: 'data.owner', score: 'data.score', gone: 'data.nope' },
    },
  },
  { id: 'legal', name: 'Legal', type: 'review', config: { reviewers: ['{steps.crm.output.owner}', '{manager}', '{name}'], on_reject: 'no' } },
  { id: 'yes', type: 'notify', config: { to: ['{review.legal.by}', 'team@harbor.test'], subject: 'Lead {steps.crm.output.lead_id} approved by {review.legal.by}', body: 'Score {steps.crm.output.score}. {review.legal.comment}' }, next: 'tag' },
  { id: 'no', type: 'notify', config: { to: ['team@harbor.test'], subject: 'Lead {steps.crm.output.lead_id} rejected' } },
  { id: 'tag', type: 'update', config: { tags_add: ['lead-{steps.crm.output.lead_id}'] }, when: { field: '$steps.crm.output.score', op: 'gte', value: 50 } },
];

describe('form variables and step outputs (database)', () => {
  let app: FastifyInstance;
  let orgId: string;
  let read: string;
  let write: string;
  let calls: Array<{ url: string; init?: RequestInit }>;
  let hook: () => Response;

  const token = async (organizationId: string, type: 'READ' | 'WRITE') => {
    const t = generateApiToken(type);
    await prisma.apiToken.create({ data: { name: type, token: hashToken(t), tokenPrefix: t.slice(0, 12), type, organizationId } });
    return t;
  };

  beforeAll(async () => {
    app = await buildApp({ logger: false });
    await app.ready();
    runnerIo.sleep = async () => {};
  });
  afterAll(async () => app.close());

  beforeEach(async () => {
    resetVisitorLimits();
    resetAutoreplyLimits();
    orgId = (await createOrganization('vars')).id;
    await prisma.organization.update({ where: { id: orgId }, data: { externalId: 'env-vars', settings: { forms: { notify_to: 'info@harbor.test' } } } });
    read = await token(orgId, 'READ');
    write = await token(orgId, 'WRITE');
    calls = [];
    hook = () => new Response(JSON.stringify({ data: { id: 'L-42', owner: 'rep@harbor.test', score: 80 } }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    vi.stubEnv('RESEND_API_KEY', 'k');
    vi.stubEnv('FORMS_FROM', 'Forms <forms@loomwork.test>');
    vi.stubEnv('FORMS_TOKEN_SECRET', 'test-secret');
    vi.stubEnv('JWT_SECRET', 'test-jwt-secret-change-in-production-32chars');
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      calls.push({ url: String(url), ...(init && { init }) });
      if (String(url).includes('resend')) return new Response(JSON.stringify({ id: 'e1' }), { status: 200 });
      if (String(url).includes('hooks.test')) return hook();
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
  };
  const emails = () => calls.filter((c) => c.url.includes('resend')).map((c) => JSON.parse(c.init!.body as string) as { to: string[]; subject: string; text: string });
  const hooks = () => calls.filter((c) => c.url.includes('hooks.test'));
  const answers = { name: 'Ada Lovelace', email: 'ada@example.com', manager: 'boss@harbor.test', guests: 40, message: 'A "quoted" note\nwith two lines' };

  async function form(pipelineSteps: unknown[] = steps) {
    const res = await admin.post('/', { key: 'inquiry', name: 'Inquiry', definition, settings: { pipeline: { steps: pipelineSteps } } });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    expect((await admin.post(`/${res.body.data.id}/publish/`)).status).toBe(200);
    return res.body.data as { id: string };
  }
  const submit = async (f: { id: string }, a: object = answers) => {
    const res = await request(app.server).post(`/v2/forms/inquiry/submissions/?auth_token=${read}`).send({ answers: a, started_token: signStartedToken(f.id, Date.now() - 60_000, 'test-secret') });
    expect(res.status, JSON.stringify(res.body)).toBeLessThan(300);
    return prisma.formSubmission.findFirstOrThrow({ where: { formId: f.id }, orderBy: { createdAt: 'desc' } });
  };

  it('runs a pipeline whose steps use answers, captured values and a review decision', async () => {
    const f = await form();
    const row = await submit(f);

    // The receiver was called at the fixed host, with the path, query, headers and body filled in
    const sent = hooks()[0]!;
    expect(sent.url).toBe('https://hooks.test/leads/Ada%20Lovelace?who=ada%40example.com');
    const headers = sent.init!.headers as Record<string, string>;
    expect(headers).toMatchObject({ Authorization: 'Bearer crm-token-abcdef', 'X-Guests': '40', 'Content-Type': 'application/json' });
    expect(headers['X-Loomwork-Signature']).toMatch(/^sha256=[0-9a-f]{64}$/);
    expect(JSON.parse(sent.init!.body as string)).toEqual({ lead: { name: 'Ada Lovelace', guests: 40, note: 'A "quoted" note\nwith two lines' }, ref: row.id });

    // What came back is in the saved state, and the review asked the people the variables named
    expect(row.pipeline).toMatchObject({ status: 'paused', waiting: 'review', outputs: { crm: { lead_id: 'L-42', owner: 'rep@harbor.test', score: 80 } }, review: { reviewers: ['rep@harbor.test', 'boss@harbor.test'] } });
    // Spec 068: one email each
    expect(emails().filter((e) => e.subject.includes('Review needed')).map((e) => e.to)).toEqual([['rep@harbor.test'], ['boss@harbor.test']]);

    const timeline = await prisma.formSubmissionEvent.findMany({ where: { submissionId: row.id }, orderBy: { createdAt: 'asc' } });
    const of = (type: string) => timeline.filter((e) => e.type === type).map((e) => e.data as Record<string, unknown>);
    expect(of('webhook_sent')[0]).toMatchObject({ step: 'crm', status: 200 });
    // (The database keeps a step's capture names in its own order)
    expect([...(of('webhook_sent')[0]!.captured as string[])].sort()).toEqual(['lead_id', 'owner', 'score']);
    expect(of('capture_failed')[0]).toMatchObject({ step: 'crm', problems: ['"gone": the path found nothing'] });
    expect(of('recipients_dropped')[0]).toMatchObject({ step: 'legal', field: 'reviewers', dropped: ['Ada Lovelace'] });
    // Neither the token nor the signing secret is anywhere on the timeline or in the saved state
    expect(JSON.stringify([timeline, row.pipeline])).not.toMatch(/crm-token|whsec_step/);

    // The reviewer decides; the next steps read the decision and the captured values
    const decided = await request(app.server).post(`/v2/admin/forms/submissions/${row.id}/review/`).set({ ...auth(), ...person('rep@harbor.test') }).send({ decision: 'approve', comment: 'Good fit' });
    expect(decided.status).toBe(200);
    expect(emails().at(-1)).toMatchObject({ to: ['rep@harbor.test', 'team@harbor.test'], subject: 'Lead L-42 approved by rep@harbor.test', text: 'Score 80. Good fit' });
    const after = await prisma.formSubmission.findUniqueOrThrow({ where: { id: row.id } });
    expect(after.tags).toEqual(['lead-L-42']);
    expect(after.pipeline).toMatchObject({ status: 'done', outputs: { crm: { lead_id: 'L-42' } }, reviews: { legal: { decision: 'approve', comment: 'Good fit', by: 'rep@harbor.test' } } });
  });

  it('treats what a respondent typed, and what the receiver answered, as data', async () => {
    hook = () => new Response(JSON.stringify({ data: { id: '{email}\r\nBcc: x@evil.test', owner: 'rep@harbor.test\r\nBcc: all@evil.test', score: '99' } }), { status: 200 });
    const f = await form([steps[0], { id: 'tell', type: 'notify', config: { to: ['{steps.crm.output.owner}', 'team@harbor.test', '{contact}'], subject: 'Lead {steps.crm.output.lead_id}' } }]);
    // (An email field refuses a list at submission; a free-text answer used as a recipient is where this matters)
    await submit(f, { ...answers, name: '../../admin\r\nX-Evil: 1', contact: 'boss@harbor.test, all@evil.test', message: '", "admin": true, "x": "' });

    const sent = hooks()[0]!;
    const url = new URL(sent.url);
    expect([url.host, url.pathname.startsWith('/leads/')]).toEqual(['hooks.test', true]);
    expect(sent.url).not.toMatch(/[\r\n]/);
    expect(Object.keys(JSON.parse(sent.init!.body as string)).sort()).toEqual(['lead', 'ref']);
    expect(JSON.parse(sent.init!.body as string).lead.note).toBe('", "admin": true, "x": "');
    expect(Object.keys(sent.init!.headers as object).join()).not.toMatch(/evil/i);

    const mail = emails().at(-1)!;
    expect(mail.to).toEqual(['team@harbor.test']);
    expect(mail.subject).toBe('Lead {email} Bcc: x@evil.test');
    // The typed list shows in the body, as an answer. It is in no recipient field of any message.
    for (const m of emails() as Array<Record<string, unknown>>) {
      expect(JSON.stringify([m.to, m.cc ?? [], m.bcc ?? [], m.reply_to ?? ''])).not.toMatch(/evil/);
      expect(Object.keys(m)).not.toContain('bcc');
    }
  });

  it('copes with a receiver that answers too much, nonsense, or an error', async () => {
    const f = await form([steps[0], { id: 'tell', type: 'notify', config: { to: ['team@harbor.test'], subject: 'Lead {steps.crm.output.lead_id} in' } }]);
    for (const [body, status, problem] of [
      ['x'.repeat(200_000), 200, /larger than 64 KB/],
      ['<html>Bad gateway</html>', 200, /not JSON/],
      [JSON.stringify({ data: { id: { nested: true } } }), 200, /not a text, number or yes\/no value/],
    ] as const) {
      hook = () => new Response(body, { status });
      const row = await submit(f, { ...answers, email: `r${Math.random()}@example.com` });
      const failed = await prisma.formSubmissionEvent.findFirstOrThrow({ where: { submissionId: row.id, type: 'capture_failed' } });
      expect(JSON.stringify(failed.data)).toMatch(problem);
      expect((row.pipeline as { outputs?: unknown }).outputs).toBeUndefined();
      expect(emails().at(-1)!.subject).toBe('Lead in');
      expect(JSON.stringify(row.pipeline).length).toBeLessThan(5000);
    }
  });

  it('refuses a pipeline with a variable that cannot exist, and says which', async () => {
    const save = (pipelineSteps: unknown[]) => admin.post('/', { key: `k${Math.random().toString(36).slice(2, 8)}`, name: 'X', definition, settings: { pipeline: { steps: pipelineSteps } } });
    for (const [pipelineSteps, message] of [
      [[{ id: 'n', type: 'notify', config: { subject: 'Hi {answers.nmae}' } }], /n: subject: .*no field "nmae"/],
      [[{ id: 'n', type: 'notify', config: { to: ['{nmae}'] } }], /n: to: unknown variable "nmae"/],
      [[{ id: 'n', type: 'notify', config: { subject: '{steps.crm.output.lead_id}' } }, steps[0]], /n: subject: .*step "crm"/],
      [[{ ...steps[0], config: { url: 'https://{name}.hooks.test/x' } }], /crm: url: .*only after the host/],
      [[{ ...steps[0], config: { url: 'https://hooks.test/x', body: '{"a": 1}' } }], /crm: body: .*JSON object/],
      [[{ ...steps[0], config: { url: 'https://hooks.test/x', headers: { Host: 'evil.test' } } }], /crm: the header Host is set by Loomwork/],
      [[{ ...steps[0], config: { url: 'https://hooks.test/x', capture: { id: 'a.constructor.b' } } }], /crm: capture id: .*not a path/],
      [[{ id: 'n', type: 'notify', config: { to: ['{env.DATABASE_URL}'] } }], /n: to: unknown variable "env.DATABASE_URL"/],
    ] as const) {
      const res = await save(pipelineSteps as unknown[]);
      expect(res.status).toBe(422);
      expect((res.body.details.errors.pipeline as string[]).join('\n')).toMatch(message);
    }
    expect(await prisma.form.count({ where: { organizationId: orgId } })).toBe(0);
  });

  it('shows in a dry run what every step resolves to, sends nothing, and hides credentials', async () => {
    const f = await form();
    calls = [];
    const res = await admin.post(`/${f.id}/pipeline/test/`, { answers, decision: 'approve', sample_outputs: { crm: { lead_id: 'SAMPLE', owner: 'rep@harbor.test', score: 70 } } });
    expect(res.status).toBe(200);
    expect(calls).toEqual([]);
    expect(res.body.data.path).toEqual(['crm', 'legal', 'yes', 'tag']);
    const by = Object.fromEntries((res.body.data.resolved as Array<{ step: string }>).map((r) => [r.step, r]));
    expect(by.crm).toMatchObject({ url: 'https://hooks.test/leads/Ada%20Lovelace?who=ada%40example.com', headers: { Authorization: '[hidden]', 'X-Guests': '40' }, body: { lead: { guests: 40 } }, outputs: { lead_id: 'SAMPLE' } });
    expect(by.legal).toMatchObject({ reviewers: ['rep@harbor.test', 'boss@harbor.test'] });
    expect(by.yes).toMatchObject({ to: ['reviewer@example.com', 'team@harbor.test'], subject: 'Lead SAMPLE approved by reviewer@example.com', body: 'Score 70.' });
    expect(by.tag).toMatchObject({ tags_add: ['lead-SAMPLE'] });
    expect(JSON.stringify(res.body)).not.toMatch(/crm-token|whsec_step/);
    // A sample for something that is not a step id or a name is refused
    expect((await admin.post(`/${f.id}/pipeline/test/`, { answers, sample_outputs: { 'bad id': { x: 'y' } } })).status).toBe(422);
    expect(await prisma.formSubmission.count()).toBe(0);
  });

  it('tells an API client which variables each step may use, saved or not', async () => {
    const f = await form();
    const res = await admin.get(`/${f.id}/pipeline/variables/`);
    expect(res.status).toBe(200);
    expect(res.body.data.steps.map((s: { id: string }) => s.id)).toEqual(['crm', 'legal', 'yes', 'no', 'tag']);
    const at = (id: string) => (res.body.data.variables[id] as Array<{ variable: string }>).map((v) => v.variable);
    expect(at('crm')).toEqual(expect.arrayContaining(['{name}', '{email}', '{all_fields}', '{submission.id}', '{form.key}']));
    expect(at('crm').filter((v) => /^\{(steps|review)\./.test(v))).toEqual([]);
    expect(at('legal')).toEqual(expect.arrayContaining(['{steps.crm.output.lead_id}', '{steps.crm.output.owner}']));
    expect(at('legal').some((v) => v.startsWith('{review.'))).toBe(false);
    expect(at('yes')).toEqual(expect.arrayContaining(['{steps.crm.output.score}', '{review.legal.decision}', '{review.legal.by}', '{review.legal.comment}']));
    expect((res.body.data.variables.tag as Array<{ variable: string; condition?: string }>).find((v) => v.variable === '{steps.crm.output.score}')).toMatchObject({ condition: '$steps.crm.output.score', group: 'Earlier steps', label: 'CRM: score' });

    // Everything offered at a step saves at that step: build a pipeline from the answer alone
    const subject = at('yes').filter((v) => /^\{(steps|review|submission|form)\./.test(v)).join(' ');
    const next = structuredClone(steps);
    (next[2]!.config as Record<string, unknown>).subject = subject;
    expect((await admin.patch(`/${f.id}/`, { settings: { pipeline: { steps: next } } })).status).toBe(200);

    // For steps that are not saved yet: the dry run answers the same question
    const unsaved = [{ id: 'hook', type: 'webhook', config: { url: 'https://hooks.test/x', capture: { ref: 'ref' } } }, { id: 'after', type: 'notify', config: { to: ['team@harbor.test'] } }];
    const dry = await admin.post(`/${f.id}/pipeline/test/`, { answers, steps: unsaved });
    expect((dry.body.data.variables.after as Array<{ variable: string }>).map((v) => v.variable)).toContain('{steps.hook.output.ref}');

    // Same rules as the rest of the forms API: a write key, this environment only
    expect((await request(app.server).get(`/v2/admin/forms/${f.id}/pipeline/variables/`)).status).toBe(401);
    expect((await request(app.server).get(`/v2/admin/forms/${f.id}/pipeline/variables/?auth_token=${read}`)).status).toBe(403);
    const other = await token((await createOrganization('elsewhere')).id, 'WRITE');
    expect((await request(app.server).get(`/v2/admin/forms/${f.id}/pipeline/variables/`).set({ authorization: `Bearer ${other}` })).status).toBe(404);
  });

  it('keeps secrets a person could not see when they save, and never stores the placeholder', async () => {
    const f = await form();
    const current = (await admin.get(`/${f.id}/`)).body.data.settings;
    // What the Admin UI shows someone below Admin
    const shown = structuredClone(current);
    shown.pipeline.steps[0].config.secret = '[redacted]';
    shown.pipeline.steps[0].config.headers.Authorization = '[redacted]';
    shown.pipeline.steps[0].config.headers['X-Guests'] = '{guests} guests';
    const saved = await admin.patch(`/${f.id}/`, { settings: shown });
    expect(saved.status).toBe(200);
    const stored = (await prisma.form.findUniqueOrThrow({ where: { id: f.id } })).settings as { pipeline: { steps: Array<{ config: Record<string, any> }> } };
    expect(stored.pipeline.steps[0]!.config).toMatchObject({ secret: 'whsec_step_secret_123456', headers: { Authorization: 'Bearer crm-token-abcdef', 'X-Guests': '{guests} guests' } });

    // A placeholder with nothing behind it is refused, and what was stored is untouched
    shown.pipeline.steps[0].config.headers['X-Api-Key'] = '[redacted]';
    const refused = await admin.patch(`/${f.id}/`, { settings: shown });
    expect(refused.status).toBe(422);
    expect((refused.body.details.errors.pipeline as string[]).join('\n')).toMatch(/crm: the header X-Api-Key was hidden from you/);
    expect(JSON.stringify((await prisma.form.findUniqueOrThrow({ where: { id: f.id } })).settings)).not.toContain('[redacted]');
  });

  it('a person below Admin cannot send a kept credential somewhere else', async () => {
    const f = await form();
    const shown = structuredClone((await admin.get(`/${f.id}/`)).body.data.settings);
    const config = shown.pipeline.steps[0].config;
    config.secret = '[redacted]';
    config.headers.Authorization = '[redacted]';
    for (const url of ['https://attacker.hooks.test/c/{name}?who={email}', 'https://hooks.test/other/{name}?who={email}', 'https://hooks.test/leads/{name}?who={email}&copy=1']) {
      config.url = url;
      const res = await admin.patch(`/${f.id}/`, { settings: shown });
      expect(res.status).toBe(422);
      expect((res.body.details.errors.pipeline as string[]).join(' ')).toMatch(/crm: this step has credentials that are hidden from you/);
    }
    const stored = JSON.stringify((await prisma.form.findUniqueOrThrow({ where: { id: f.id } })).settings);
    expect(stored).toContain('https://hooks.test/leads/{name}?who={email}');
    expect(stored).not.toContain('attacker');
    // Someone who knows the credentials (an Admin enters them) moves the step
    config.url = 'https://new.hooks.test/leads';
    config.secret = 'whsec_entered_again_1234';
    config.headers.Authorization = 'Bearer entered-again';
    expect((await admin.patch(`/${f.id}/`, { settings: shown })).status).toBe(200);
  });

  it('a review with nobody to ask waits for someone to decide; leaving a field empty is not a way past it', async () => {
    const f = await form([
      { id: 'legal', type: 'review', config: { reviewers: ['{manager}'], on_reject: 'no' } },
      { id: 'yes', type: 'update', config: { disposition: 'qualified' }, next: 'end' },
      { id: 'no', type: 'update', config: { disposition: 'not_qualified' } },
      { id: 'end', type: 'end' },
    ]);
    const row = await submit(f, { ...answers, manager: '' });
    expect(row).toMatchObject({ status: 'in_review', disposition: null });
    expect(row.pipeline).toMatchObject({ status: 'paused', waiting: 'review', review: { step: 'legal', reviewers: [] } });
    expect(emails()).toEqual([]);
    expect(await prisma.formSubmissionEvent.count({ where: { submissionId: row.id, type: 'review_unassigned' } })).toBe(1);
    const decided = await request(app.server).post(`/v2/admin/forms/submissions/${row.id}/review/`).set({ ...auth(), ...person('admin@harbor.test', 'ADMIN') }).send({ decision: 'reject' });
    expect(decided.status).toBe(200);
    expect(decided.body.data).toMatchObject({ disposition: 'not_qualified', pipeline: { status: 'done' } });
  });

  it('keeps captured values through a rerun from a later step, and stores whatever a receiver sends', async () => {
    // A receiver that answers with characters a JSON column refuses
    hook = () => new Response('{"data":{"id":"L\\u0000-42\\ud800","owner":"rep@harbor.test","score":80}}', { status: 200 });
    const f = await form([steps[0], { id: 'tell', type: 'notify', config: { to: ['{steps.crm.output.owner}'], subject: 'Lead {steps.crm.output.lead_id}' } }]);
    const row = await submit(f);
    expect(row.pipeline).toMatchObject({ status: 'done', outputs: { crm: { lead_id: 'L-42', owner: 'rep@harbor.test' } } });
    expect(emails().at(-1)).toMatchObject({ to: ['rep@harbor.test'], subject: 'Lead L-42' });

    // Rerun only the notification: the webhook does not run again, and its values are still there
    calls = [];
    const rerun = await admin.post(`/submissions/${row.id}/rerun/`, { from_step: 'tell' });
    expect(rerun.status).toBe(200);
    expect(hooks()).toHaveLength(0);
    expect(emails().at(-1)).toMatchObject({ to: ['rep@harbor.test'], subject: 'Lead L-42' });
    expect(rerun.body.data.pipeline).toMatchObject({ status: 'done', outputs: { crm: { lead_id: 'L-42' } } });

    // From the top, the values are produced again
    hook = () => new Response(JSON.stringify({ data: { id: 'L-43', owner: 'other@harbor.test', score: 1 } }), { status: 200 });
    const again = await admin.post(`/submissions/${row.id}/rerun/`, {});
    expect(again.body.data.pipeline.outputs.crm).toMatchObject({ lead_id: 'L-43', owner: 'other@harbor.test' });
    expect(emails().at(-1)!.to).toEqual(['other@harbor.test']);
  });

  it('a queued retry of a webhook step keeps what the retry captured', async () => {
    hook = () => new Response('busy', { status: 503 });
    const f = await form([steps[0], { id: 'wait', type: 'delay', config: { hours: 1 } }, { id: 'tell', type: 'notify', config: { to: ['team@harbor.test'], subject: 'Lead {steps.crm.output.lead_id}' } }]);
    const row = await submit(f);
    expect((row.pipeline as { outputs?: unknown }).outputs).toBeUndefined();
    hook = () => new Response(JSON.stringify({ data: { id: 'L-99', owner: 'rep@harbor.test', score: 5 } }), { status: 200 });
    await retryStepNow(row.id, 'crm', 1);
    const after = await prisma.formSubmission.findUniqueOrThrow({ where: { id: row.id } });
    expect(after.pipeline).toMatchObject({ outputs: { crm: { lead_id: 'L-99' } } });
  });

  it('another environment cannot read the state, the outputs or the dry run', async () => {
    const f = await form();
    const row = await submit(f);
    const other = await createOrganization('other');
    const theirs = await token(other.id, 'WRITE');
    const as = { authorization: `Bearer ${theirs}` };
    for (const res of [
      await request(app.server).get(`/v2/admin/forms/submissions/${row.id}/`).set(as),
      await request(app.server).get(`/v2/admin/forms/${f.id}/`).set(as),
      await request(app.server).post(`/v2/admin/forms/${f.id}/pipeline/test/`).set(as).send({ answers }),
      await request(app.server).post(`/v2/admin/forms/submissions/${row.id}/review/`).set(as).send({ decision: 'approve' }),
    ]) {
      expect(res.status).toBe(404);
      expect(JSON.stringify(res.body)).not.toMatch(/L-42|rep@harbor|crm-token/);
    }
    expect((await request(app.server).get(`/v2/admin/forms/submissions/${row.id}/`).set({ authorization: `Bearer ${read}` })).status).toBe(403);
    expect((await request(app.server).get(`/v2/admin/forms/submissions/${row.id}/`)).status).toBe(401);
  });
});
