/**
 * Spec 066: variables everywhere a pipeline step takes text, values captured from a step's response, and what an
 * earlier review decided. Email and HTTP are stubbed; the resolver itself is tested in packages/forms.
 */
import { describe, it, expect, vi } from 'vitest';
import type { FormDefinition } from '@loomwork-cms/forms';
import { validatePipeline, executePipeline, type PipelineStep, type PipelineDeps, type WorkItem, type RunOptions } from '../../../src/modules/forms/pipeline.js';

const def: FormDefinition = {
  fields: [
    { key: 'name', type: 'short_text', label: 'Name' },
    { key: 'email', type: 'email', label: 'Email' },
    { key: 'manager', type: 'email', label: 'Manager' },
    { key: 'topic', type: 'single_choice', label: 'Topic', options: [{ value: 'catering', label: 'Catering' }, { value: 'other', label: 'Other' }] },
    { key: 'guests', type: 'number', label: 'Guests' },
    { key: 'notes', type: 'long_text', label: 'Notes' },
  ],
};

const item = (over: Partial<WorkItem> = {}): WorkItem => ({
  id: 'sub1', formId: 'form1', formName: 'Inquiry', formKey: 'inquiry', createdAt: '2026-06-01T11:00:00.000Z',
  answers: { name: 'Ada', email: 'ada@example.com', manager: 'boss@example.com', topic: 'catering', guests: 40, notes: 'Hello' },
  hidden: {}, score: 10, meta: {}, status: 'new', disposition: null, assignee: null, tags: [], dueAt: null, respondentEmail: 'ada@example.com',
  ...over,
});

function harness(responses: Array<{ status?: number; body?: string }> = []) {
  const emails: Array<Parameters<PipelineDeps['sendEmail']>[0]> = [];
  const hooks: Array<{ url: string; body: string; headers: Record<string, string> }> = [];
  let n = 0;
  const deps: PipelineDeps = {
    now: () => new Date('2026-06-01T12:00:00Z'),
    sendEmail: vi.fn(async (m) => void emails.push(m)),
    postWebhook: vi.fn(async (url, body, headers) => {
      hooks.push({ url, body, headers });
      const r = responses[Math.min(n++, responses.length - 1)] ?? {};
      return { status: r.status ?? 200, ...(r.body !== undefined && { body: r.body }) };
    }),
    sleep: async () => {},
    roundRobinIndex: async () => 0,
  };
  const run = (steps: PipelineStep[], it: WorkItem = item(), options: RunOptions = {}, extra: Partial<PipelineDeps> = {}) => executePipeline(steps, def, it, { ...deps, ...extra }, options);
  return { emails, hooks, deps, run };
}
const events = (r: { events: Array<{ type: string; data: Record<string, unknown> }> }, type: string) => r.events.filter((e) => e.type === type).map((e) => e.data);
const crm: PipelineStep = { id: 'crm', type: 'webhook', config: { url: 'https://crm.example/leads', capture: { lead_id: 'data.id', owner: 'data.owner.email', tier: 'data.tier', big: 'data.big' } } };
const crmBody = JSON.stringify({ data: { id: 'L-42', owner: { email: 'rep@example.com' }, tier: 3, big: true } });

describe('recipients', () => {
  it('takes them from answers and from what an earlier step captured', async () => {
    const h = harness([{ body: crmBody }]);
    const r = await h.run([crm, { id: 'n', type: 'notify', config: { to: ['team@example.com', '{manager}', '{steps.crm.output.owner}'], cc: ['{email}'], subject: 'Lead {steps.crm.output.lead_id} for {name}' } }]);
    expect(h.emails[0]).toMatchObject({ to: ['team@example.com', 'boss@example.com', 'rep@example.com'], cc: ['ada@example.com'], subject: 'Lead L-42 for Ada' });
    expect(r.failed).toEqual([]);
  });

  it('drops what is not an address and says so on the timeline', async () => {
    const h = harness();
    const r = await h.run([{ id: 'n', type: 'notify', config: { to: ['{name}', '{manager}', '{notes}'] } }], item({ answers: { ...item().answers, manager: 'boss@example.com\r\nBcc: all@corp.example', notes: 'x@y.example, z@y.example' } }));
    // The manager's "address" carried a header; the notes carried a list. Neither gets through, and the step has nobody left.
    expect(h.emails).toHaveLength(0);
    expect(events(r, 'recipients_dropped')[0]).toMatchObject({ step: 'n', field: 'to', dropped: ['Ada', 'boss@example.com Bcc: all@corp.example', 'x@y.example, z@y.example'] });
    expect(events(r, 'step_failed')[0]).toMatchObject({ step: 'n', error: expect.stringMatching(/no valid address.*to/) });
    expect(r.failed).toEqual(['n']);
  });

  it('still falls back to the form\'s recipients when a notify step lists none at all', async () => {
    const h = harness();
    await h.run([{ id: 'n', type: 'notify', config: {} }], item(), {}, { defaultTo: ['inbox@example.com'] });
    expect(h.emails[0]!.to).toEqual(['inbox@example.com']);
    // But a list that was given and resolved to nothing is a failure, not a silent fallback to everyone
    const r = await h.run([{ id: 'n', type: 'notify', config: { to: ['{notes}'] } }], item(), {}, { defaultTo: ['inbox@example.com'] });
    expect(h.emails).toHaveLength(1);
    expect(r.failed).toEqual(['n']);
  });

  it('asks the reviewers a variable names', async () => {
    const h = harness([{ body: crmBody }]);
    const r = await h.run([crm, { id: 'rev', type: 'review', config: { reviewers: ['{steps.crm.output.owner}', 'legal@example.com', '{name}'] } }]);
    // Spec 068: one email each, so each person's action links are theirs alone
    expect(h.emails.map((e) => e.to)).toEqual([['rep@example.com'], ['legal@example.com']]);
    expect(r.state.review).toMatchObject({ step: 'rev', reviewers: ['rep@example.com', 'legal@example.com'] });
    expect(events(r, 'recipients_dropped')[0]).toMatchObject({ step: 'rev', field: 'reviewers', dropped: ['Ada'] });
  });

  it('a review with nobody to ask still has to happen: it waits, unassigned, and nothing after it runs', async () => {
    const h = harness();
    const steps: PipelineStep[] = [
      { id: 'rev', type: 'review', config: { reviewers: ['{manager}'], on_reject: 'stop' } },
      { id: 'pay', type: 'webhook', config: { url: 'https://erp.example/pay' } },
      { id: 'stop', type: 'end' },
    ];
    // The respondent left the optional field empty, typed nonsense, or tried a list: no way past the review
    for (const manager of [undefined, '', 'not an address', 'a@x.test, b@x.test']) {
      for (const required of [false, true]) {
        const r = await h.run([{ ...steps[0]!, required }, ...steps.slice(1)], item({ answers: { ...item().answers, manager } }));
        expect(r.state).toMatchObject({ status: 'paused', waiting: 'review', current: 'rev', review: { step: 'rev', reviewers: [] } });
        expect(r.path).toEqual(['rev']);
        expect(r.item.status).toBe('in_review');
        expect(events(r, 'review_unassigned')[0]).toMatchObject({ step: 'rev' });
        expect(events(r, 'review_requested')[0]).toMatchObject({ unassigned: true, reviewers: [] });
      }
    }
    expect(h.hooks).toHaveLength(0);
    expect(h.emails).toHaveLength(0);
    // Someone with access decides it from the inbox, and only then does it go on
    const paused = await h.run(steps, item({ answers: { ...item().answers, manager: '' } }));
    const done = await h.run(steps, paused.item, { state: paused.state, decision: { decision: 'approve', actor: 'admin@example.com' } });
    expect(done.path).toEqual(['pay', 'stop']);
    expect(h.hooks).toHaveLength(1);
  });

  it('falls back to the form\'s recipients when a variable simply has no value, and fails when it held something else', async () => {
    const h = harness();
    const step: PipelineStep = { id: 'n', type: 'notify', config: { to: ['{manager}'] } };
    const empty = await h.run([step], item({ answers: { ...item().answers, manager: '' } }), {}, { defaultTo: ['inbox@example.com'] });
    expect(h.emails[0]!.to).toEqual(['inbox@example.com']);
    expect(empty.failed).toEqual([]);
    expect(events(empty, 'recipients_dropped')).toEqual([]);
    const wrong = await h.run([step], item({ answers: { ...item().answers, manager: 'boss@x.test\r\nBcc: all@x.test' } }), {}, { defaultTo: ['inbox@example.com'] });
    expect(h.emails).toHaveLength(1);
    expect(wrong.failed).toEqual(['n']);
    expect(events(wrong, 'recipients_dropped')).toHaveLength(1);
  });

  it('assigns to a variable', async () => {
    const h = harness([{ body: crmBody }]);
    const r = await h.run([crm, { id: 'a', type: 'assign', config: { to: '{steps.crm.output.owner}' } }]);
    expect(r.item.assignee).toBe('rep@example.com');
    const bad = await h.run([{ id: 'a', type: 'assign', config: { to: '{name}' } }]);
    expect(bad.item.assignee).toBeNull();
    expect(bad.failed).toEqual(['a']);
  });
});

describe('webhook', () => {
  it('fills the path, query, headers and a JSON body; the host is fixed', async () => {
    const h = harness();
    const step: PipelineStep = {
      id: 'w', type: 'webhook',
      config: {
        url: 'https://hooks.example/in/{topic}?who={email}',
        headers: { Authorization: 'Bearer static-token', 'X-Lead-Name': '{name}' },
        body: { lead: { name: '{name}', guests: '{guests}', note: 'From {name}: {notes}' }, ref: '{submission.id}', form: '{form.key}' },
        secret: 'whsec_test_secret_1234',
      },
    };
    const r = await h.run([step], item({ answers: { ...item().answers, name: 'A"da\\', notes: '", "admin": true' } }));
    expect(r.failed).toEqual([]);
    const sent = h.hooks[0]!;
    expect(sent.url).toBe('https://hooks.example/in/Catering?who=ada%40example.com');
    expect(JSON.parse(sent.body)).toEqual({ lead: { name: 'A"da\\', guests: 40, note: 'From A"da\\: ", "admin": true' }, ref: 'sub1', form: 'inquiry' });
    expect(sent.headers).toMatchObject({ Authorization: 'Bearer static-token', 'X-Lead-Name': 'A"da\\', 'Content-Type': 'application/json', 'X-Loomwork-Event': 'form.pipeline.webhook' });
    // Signed over the body that was sent
    expect(sent.headers['X-Loomwork-Signature']).toMatch(/^sha256=[0-9a-f]{64}$/);
    // The timeline has where it went, never the headers or the body
    const done = events(r, 'webhook_sent')[0]!;
    expect(done).toMatchObject({ step: 'w', url: 'https://hooks.example/in/Catering?who=ada%40example.com', status: 200 });
    expect(JSON.stringify(r.events)).not.toMatch(/static-token|whsec_test/);
  });

  it('keeps the standard envelope when no body is given', async () => {
    const h = harness();
    await h.run([{ id: 'w', type: 'webhook', config: { url: 'https://hooks.example/in', include: ['answers'] } }]);
    expect(JSON.parse(h.hooks[0]!.body)).toMatchObject({ event: 'form.pipeline.webhook', submission: { id: 'sub1', answers: { name: 'Ada' } }, step: { id: 'w' } });
  });

  it('a respondent cannot move the request or add a header', async () => {
    const h = harness();
    const evil = item({ answers: { ...item().answers, name: '@evil.example/../x\r\nX-Injected: 1', notes: 'a\r\nHost: evil.example' } });
    const r = await h.run([
      { id: 'w', type: 'webhook', config: { url: 'https://hooks.example/in/{name}' } },
      { id: 'h', type: 'webhook', config: { url: 'https://hooks.example/in', headers: { 'X-Note': '{notes}' } } },
    ], evil);
    expect(new URL(h.hooks[0]!.url).host).toBe('hooks.example');
    expect(h.hooks[0]!.url).not.toMatch(/[\r\n]/);
    // The header with a line break is not sent at all: the step fails
    expect(h.hooks).toHaveLength(1);
    expect(events(r, 'step_failed')[0]).toMatchObject({ step: 'h', error: expect.stringMatching(/X-Note.*line break/) });
  });

  it('captures values from the response, within the limits, and later steps use them', async () => {
    const h = harness([{ body: crmBody }]);
    const r = await h.run([
      crm,
      { id: 'b', type: 'branch', config: { paths: [{ name: 'Big', when: { all: [{ field: '$steps.crm.output.tier', op: 'gte', value: 3 }, { field: '$steps.crm.output.big', op: 'eq', value: true }] }, goto: 'u' }], otherwise: 'end' } },
      { id: 'u', type: 'update', config: { status: 'in_progress', disposition: 'qualified', tags_add: ['tier-{steps.crm.output.tier}', 'lead-{steps.crm.output.lead_id}'] } },
      { id: 'end', type: 'end' },
    ]);
    expect(r.state.outputs).toEqual({ crm: { lead_id: 'L-42', owner: 'rep@example.com', tier: 3, big: true } });
    expect(r.path).toEqual(['crm', 'b', 'u', 'end']);
    expect(r.item).toMatchObject({ status: 'in_progress', disposition: 'qualified', tags: ['tier-3', 'lead-L-42'] });
    expect(events(r, 'webhook_sent')[0]).toMatchObject({ captured: ['lead_id', 'owner', 'tier', 'big'] });
  });

  it.each([
    ['too large', 'x'.repeat(70_000), /larger than 64 KB/],
    ['not JSON', '<html>busy</html>', /not JSON/],
    ['empty', '', /not JSON/],
    ['missing', undefined, /no response body/],
  ])('a response that is %s captures nothing, the step still succeeds, and the timeline says why', async (_what, body, message) => {
    const h = harness([{ ...(body !== undefined && { body }) }]);
    const r = await h.run([crm, { id: 'n', type: 'notify', config: { to: ['team@example.com'], subject: 'Lead {steps.crm.output.lead_id}!' } }]);
    expect(r.failed).toEqual([]);
    expect(r.state.outputs?.crm ?? {}).toEqual({});
    expect(events(r, 'capture_failed')[0]).toMatchObject({ step: 'crm', problems: [expect.stringMatching(message)] });
    expect(h.emails[0]!.subject).toBe('Lead!');
  });

  it('a captured value is data: it is escaped like an answer wherever it goes next', async () => {
    const hostile = JSON.stringify({ data: { id: '"}], "x": {"y', owner: { email: 'rep@example.com\r\nBcc: all@corp.example' }, tier: '{email}', big: '../../admin?a=b#c' } });
    const h = harness([{ body: hostile }, {}]);
    const r = await h.run([
      crm,
      { id: 'n', type: 'notify', config: { to: ['{steps.crm.output.owner}', 'team@example.com'], subject: 'T {steps.crm.output.tier}' } },
      { id: 'w', type: 'webhook', config: { url: 'https://hooks.example/x/{steps.crm.output.big}', body: { id: '{steps.crm.output.lead_id}' }, headers: { 'X-Id': '{steps.crm.output.lead_id}' } } },
    ]);
    expect(h.emails[0]).toMatchObject({ to: ['team@example.com'], subject: 'T {email}' });
    expect(h.hooks[1]!.url).toBe('https://hooks.example/x/..%2F..%2Fadmin%3Fa%3Db%23c');
    expect(JSON.parse(h.hooks[1]!.body)).toEqual({ id: '"}], "x": {"y' });
    expect(r.failed).toEqual([]);
  });

  it('captures only on the attempt that succeeded, and keeps outputs across a pause', async () => {
    const h = harness([{ status: 500, body: JSON.stringify({ data: { id: 'WRONG' } }) }, { status: 200, body: crmBody }]);
    const steps: PipelineStep[] = [crm, { id: 'wait', type: 'delay', config: { hours: 2 } }, { id: 'n', type: 'notify', config: { to: ['team@example.com'], subject: '{steps.crm.output.lead_id}' } }];
    const first = await h.run(steps);
    expect(first.state).toMatchObject({ status: 'paused', waiting: 'delay', outputs: { crm: { lead_id: 'L-42' } } });
    // Resumed later, from the saved state (as the worker does)
    const saved = JSON.parse(JSON.stringify(first.state));
    const second = await h.run(steps, first.item, { from: saved.current, state: saved });
    expect(h.emails[0]!.subject).toBe('L-42');
    expect(second.state.outputs).toEqual(first.state.outputs);
  });
});

describe('credentials and limits in a webhook step', () => {
  it('a credential in the address or under a credential name is never written down', async () => {
    const h = harness();
    const step: PipelineStep = { id: 'w', type: 'webhook', config: { url: 'https://erp.example/in/{topic}?api_key=KEY-IN-URL&team=7', headers: { 'X-Auth': 'tok-in-header', 'X-Signature': 'sig-in-header', 'X-Team': 'sales' }, body: { name: '{name}', auth: { api_key: 'KEY-IN-BODY' } } } };
    const live = await h.run([step]);
    // Sent in full
    expect(h.hooks[0]!.url).toBe('https://erp.example/in/Catering?api_key=KEY-IN-URL&team=7');
    expect(h.hooks[0]!.headers).toMatchObject({ 'X-Auth': 'tok-in-header' });
    expect(JSON.parse(h.hooks[0]!.body).auth.api_key).toBe('KEY-IN-BODY');
    // Written down without it
    expect(events(live, 'webhook_sent')[0]!.url).toBe('https://erp.example/in/Catering?api_key=[hidden]&team=7');
    const dry = await h.run([step], item(), {}, { dryRun: true });
    expect(dry.resolved![0]).toMatchObject({ url: 'https://erp.example/in/Catering?api_key=[hidden]&team=7', headers: { 'X-Auth': '[hidden]', 'X-Signature': '[hidden]', 'X-Team': 'sales' }, body: { name: 'Ada', auth: { api_key: '[hidden]' } } });
    const failing = harness([{ status: 500 }]);
    const failed = await failing.run([step]);
    expect(JSON.stringify([live.events, live.state, dry, failed.events])).not.toMatch(/KEY-IN-URL|tok-in-header|sig-in-header|KEY-IN-BODY/);
  });

  it('".." as an answer does not move the request to another path', async () => {
    const h = harness();
    const r = await h.run([{ id: 'w', type: 'webhook', config: { url: 'https://erp.example/approve/{name}/notify' } }], item({ answers: { ...item().answers, name: '..' } }));
    expect(h.hooks).toHaveLength(0);
    expect(events(r, 'step_failed')[0]).toMatchObject({ error: expect.stringMatching(/change the path/) });
  });

  it('refuses a body that grows past 256 KB, and a header value a header cannot carry', async () => {
    const h = harness();
    const r = await h.run([
      { id: 'big', type: 'webhook', config: { url: 'https://h.example/x', body: { a: Array.from({ length: 200 }, () => '{notes}') } } },
      { id: 'hdr', type: 'webhook', config: { url: 'https://h.example/x', headers: { 'X-Name': '{name}' } } },
    ], item({ answers: { ...item().answers, notes: 'n'.repeat(2000), name: '日本語' } }));
    expect(h.hooks).toHaveLength(0);
    expect(events(r, 'step_failed').map((e) => e.error)).toEqual([expect.stringMatching(/larger than 256 KB/), expect.stringMatching(/X-Name.*Latin-1/)]);
  });

  it('a second pass through a step that captures nothing this time forgets what it captured before', async () => {
    const h = harness([{ body: crmBody }, { body: '{}' }]);
    const steps: PipelineStep[] = [crm, { id: 'wait', type: 'delay', config: { hours: 1 }, next: 'crm' }];
    const first = await h.run(steps);
    expect(first.state.outputs).toEqual({ crm: expect.objectContaining({ lead_id: 'L-42' }) });
    const second = await h.run(steps, first.item, { from: 'crm', state: JSON.parse(JSON.stringify(first.state)) });
    expect(second.state.outputs).toBeUndefined();
  });
});

describe('review decisions', () => {
  const steps: PipelineStep[] = [
    { id: 'legal', type: 'review', config: { reviewers: ['legal@example.com'], on_reject: 'no' } },
    { id: 'yes', type: 'notify', config: { to: ['{review.legal.by}', 'team@example.com'], subject: 'Approved by {review.legal.by}: {review.legal.comment}' }, next: 'end' },
    { id: 'no', type: 'notify', config: { to: ['team@example.com'], subject: 'Rejected ({review.legal.decision}): {review.legal.comment}' } },
    { id: 'end', type: 'end' },
  ];

  it('are remembered for later steps', async () => {
    const h = harness();
    const paused = await h.run(steps);
    expect(paused.state.status).toBe('paused');
    const saved = JSON.parse(JSON.stringify(paused.state));
    const done = await h.run(steps, paused.item, { state: saved, decision: { decision: 'approve', actor: 'lee@example.com', comment: 'Looks\r\nfine' } });
    // Kept clean: line breaks normalised, nothing a JSON store would refuse
    expect(done.state.reviews).toEqual({ legal: { decision: 'approve', comment: 'Looks\nfine', by: 'lee@example.com' } });
    expect(h.emails.at(-1)).toMatchObject({ to: ['lee@example.com', 'team@example.com'], subject: 'Approved by lee@example.com: Looks fine' });

    const again = await h.run(steps, paused.item, { state: saved, decision: { decision: 'reject', actor: 'lee@example.com' } });
    expect(h.emails.at(-1)!.subject).toBe('Rejected (reject):');
    expect(again.state.reviews!.legal).toEqual({ decision: 'reject', by: 'lee@example.com' });
  });

  it('can be tested in a condition, and a comment is kept to 2 KB', async () => {
    const h = harness();
    const branchy: PipelineStep[] = [
      steps[0]!,
      { id: 'b', type: 'branch', config: { paths: [{ when: { field: '$review.legal.decision', op: 'eq', value: 'approve' }, goto: 'yes' }], otherwise: 'no' } },
      ...steps.slice(1),
    ];
    (branchy[0]!.config as Record<string, unknown>).on_reject = undefined;
    const paused = await h.run(branchy);
    const done = await h.run(branchy, paused.item, { state: paused.state, decision: { decision: 'approve', actor: 'lee@example.com', comment: 'c'.repeat(5000) } });
    expect(done.path).toEqual(['b', 'yes', 'end']);
    expect(done.state.reviews!.legal!.comment).toHaveLength(2048);
  });
});

describe('update', () => {
  it('takes status, disposition and tags from variables, and refuses a status that is not one', async () => {
    const h = harness([{ body: JSON.stringify({ data: { id: 'in_progress', tier: 'won\r\nx', big: 'a'.repeat(80) } }) }]);
    const r = await h.run([
      crm,
      { id: 'u', type: 'update', config: { status: '{steps.crm.output.lead_id}', disposition: '{steps.crm.output.tier}', tags_add: ['{steps.crm.output.big}', '{notes}', '{steps.crm.output.owner}'] } },
      { id: 'u2', type: 'update', config: { status: '{name}' } },
    ]);
    expect(r.item.status).toBe('in_progress');
    expect(r.item.disposition).toBe('won x');
    // Tags are one line, 50 characters, and a missing value adds no tag
    expect(r.item.tags).toEqual(['a'.repeat(50), 'Hello']);
    expect(events(r, 'step_failed')[0]).toMatchObject({ step: 'u2', error: expect.stringMatching(/"Ada" is not a status/) });
  });
});

describe('checks when a pipeline is saved', () => {
  const ok = (steps: PipelineStep[]) => validatePipeline(steps, def);

  it('accepts variables that exist at that step', () => {
    expect(ok([
      crm,
      { id: 'rev', type: 'review', config: { reviewers: ['{steps.crm.output.owner}', '{manager}'] } },
      { id: 'n', type: 'notify', config: { to: ['{review.rev.by}', '{email}', 'a@example.com, b@example.com'], cc: ['{answers.manager}'], subject: '{form.name} {submission.id}', body: '{all_fields}\n{review.rev.comment}' } },
      { id: 'w', type: 'webhook', config: { url: 'https://h.example/{steps.crm.output.lead_id}?t={topic}', headers: { 'X-A': '{name}' }, body: { a: '{guests}' }, capture: { ok: 'ok' } } },
      { id: 'u', type: 'update', config: { status: '{steps.w.output.ok}', tags_add: ['{topic}'] }, when: { field: '$steps.crm.output.tier', op: 'gt', value: 2 } },
      { id: 'a', type: 'assign', config: { to: '{steps.crm.output.owner}' } },
    ])).toEqual([]);
  });

  it.each<[string, PipelineStep[], RegExp]>([
    ['an unknown variable', [{ id: 'n', type: 'notify', config: { to: ['{nmae}'] } }], /n: .*unknown variable "nmae"/],
    ['an unknown field in a subject', [{ id: 'n', type: 'notify', config: { subject: 'Hi {answers.nope}' } }], /n: .*no field "nope"/],
    ['a modifier that does not exist', [{ id: 'n', type: 'notify', config: { subject: 'Hi {name:upper}' } }], /n: subject: unknown variable "name:upper"/],
    ['a step that comes later', [{ id: 'n', type: 'notify', config: { subject: '{steps.crm.output.lead_id}' } }, crm], /n: .*step "crm".*before this step/],
    ['a step on another branch', [
      { id: 'b', type: 'branch', config: { paths: [{ when: { field: 'guests', op: 'gt', value: 10 }, goto: 'crm' }], otherwise: 'n' } },
      { ...crm, next: 'end' },
      { id: 'n', type: 'notify', config: { subject: '{steps.crm.output.lead_id}' } },
      { id: 'end', type: 'end' },
    ], /n: .*step "crm".*before this step/],
    ['a step using its own output', [{ ...crm, config: { ...crm.config, url: 'https://crm.example/{steps.crm.output.lead_id}' } }], /crm: .*before this step/],
    ['a name the step does not capture', [crm, { id: 'n', type: 'notify', config: { subject: '{steps.crm.output.nope}' } }], /does not capture "nope"/],
    ['a review that is not a review', [crm, { id: 'n', type: 'notify', config: { subject: '{review.crm.decision}' } }], /review step "crm"/],
    ['a variable in the host', [{ id: 'w', type: 'webhook', config: { url: 'https://{name}.example/x' } }], /w: .*only after the host/],
    ['a body that is not an object', [{ id: 'w', type: 'webhook', config: { url: 'https://h.example/x', body: ['{name}'] } }], /w: .*JSON object/],
    ['a variable in a body key', [{ id: 'w', type: 'webhook', config: { url: 'https://h.example/x', body: { '{name}': 1 } } }], /w: .*key/],
    ['a header that is ours', [{ id: 'w', type: 'webhook', config: { url: 'https://h.example/x', headers: { 'X-Loomwork-Signature': 'x' } } }], /w: .*X-Loomwork-Signature/],
    ['a hop header', [{ id: 'w', type: 'webhook', config: { url: 'https://h.example/x', headers: { Host: 'evil.example' } } }], /w: .*Host/],
    ['a header name with a space', [{ id: 'w', type: 'webhook', config: { url: 'https://h.example/x', headers: { 'X Bad': 'x' } } }], /w: .*header name/],
    ['a header value with a line break', [{ id: 'w', type: 'webhook', config: { url: 'https://h.example/x', headers: { 'X-A': 'a\r\nb' } } }], /w: .*line break/],
    ['too many headers', [{ id: 'w', type: 'webhook', config: { url: 'https://h.example/x', headers: Object.fromEntries(Array.from({ length: 21 }, (_, i) => [`X-H${i}`, 'v'])) } }], /w: .*20 headers/],
    ['a capture path that is code', [{ id: 'w', type: 'webhook', config: { url: 'https://h.example/x', capture: { id: 'data.__proto__.x' } } }], /w: .*not a path/],
    ['a capture name that is not a name', [{ id: 'w', type: 'webhook', config: { url: 'https://h.example/x', capture: { 'bad name': 'a' } } }], /w: .*capture name/],
    ['too many captures', [{ id: 'w', type: 'webhook', config: { url: 'https://h.example/x', capture: Object.fromEntries(Array.from({ length: 11 }, (_, i) => [`n${i}`, 'a'])) } }], /w: .*10 values/],
    ['a number comparison with text', [crm, { id: 'n', type: 'notify', config: {}, when: { field: '$steps.crm.output.tier', op: 'gt', value: 'high' } }], /n: .*needs a number/],
    ['a condition on an output that cannot exist yet', [{ id: 'n', type: 'notify', config: {}, when: { field: '$steps.crm.output.tier', op: 'eq', value: 1 } }, crm], /n: .*step "crm"/],
    ['an address that is neither an address nor a variable', [{ id: 'n', type: 'notify', config: { to: ['not an address'] } }], /n: .*"not an address"/],
  ])('refuses %s', (_what, steps, message) => {
    expect(ok(steps).join('\n')).toMatch(message);
  });

  it('leaves braces in prose alone: a bare {word} in a subject or body is text, as it always was', () => {
    expect(ok([{ id: 'n', type: 'notify', config: { to: ['a@example.com'], subject: 'Use {SAVE10} today', body: 'Dear {name}, your code is {SAVE10}. {Regards}' } }, { id: 'r', type: 'review', config: { reviewers: ['a@example.com'], instructions: 'Check {THIS}' } }])).toEqual([]);
    // Not in a place that has to be an address, a status or a tag
    expect(ok([{ id: 'n', type: 'notify', config: { to: ['{SAVE10}'] } }]).join()).toMatch(/unknown variable "SAVE10"/);
    expect(ok([{ id: 'u', type: 'update', config: { tags_add: ['{SAVE10}'] } }]).join()).toMatch(/unknown variable "SAVE10"/);
  });

  it('still accepts every pipeline that was valid before', () => {
    expect(ok([
      { id: 'n', type: 'notify', config: { to: ['team@example.com', '{manager}'], subject: '[{form_name}] {name}', body: '{all_fields}' } },
      { id: 'w', type: 'webhook', config: { url: 'https://h.example/hook', include: ['answers', 'meta'], secret: 's' } },
      { id: 'a', type: 'assign', config: { round_robin: ['a@example.com', 'b@example.com'] } },
      { id: 'u', type: 'update', config: { status: 'in_progress', disposition: 'qualified', tags_add: ['lead'], due_in_hours: 4 }, when: { field: '$score', op: 'gte', value: 5 } },
      { id: 'r', type: 'review', config: { reviewers: ['legal@example.com'], instructions: 'Check {name}' } },
    ])).toEqual([]);
  });
});

describe('dry run', () => {
  it('shows every value each step resolved, sends nothing, and takes sample outputs for later steps', async () => {
    const h = harness();
    const r = await h.run([
      crm,
      { id: 'n', type: 'notify', config: { to: ['{steps.crm.output.owner}', '{name}'], subject: 'Lead {steps.crm.output.lead_id}', body: 'Hi {name}' } },
      { id: 'w', type: 'webhook', config: { url: 'https://hooks.example/{topic}', headers: { Authorization: 'Bearer secret-token', 'X-N': '{name}' }, body: { n: '{guests}' } } },
    ], item(), {}, { dryRun: true, sampleOutputs: { crm: { lead_id: 'SAMPLE-1', owner: 'rep@example.com' } } });
    expect(h.emails).toHaveLength(0);
    expect(h.hooks).toHaveLength(0);
    expect(r.resolved).toEqual([
      { step: 'crm', url: 'https://crm.example/leads', headers: {}, body: null, outputs: { lead_id: 'SAMPLE-1', owner: 'rep@example.com' } },
      { step: 'n', to: ['rep@example.com'], dropped: ['Ada'], cc: [], subject: 'Lead SAMPLE-1', body: 'Hi Ada' },
      { step: 'w', url: 'https://hooks.example/Catering', headers: { Authorization: '[hidden]', 'X-N': 'Ada' }, body: { n: 40 }, outputs: {} },
    ]);
    expect(JSON.stringify(r)).not.toContain('secret-token');
  });
});
