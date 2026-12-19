/** Spec 053: the processing pipeline (validation and execution, with stubbed email and HTTP). */
import { describe, it, expect, vi } from 'vitest';
import { createHmac } from 'node:crypto';
import type { FormDefinition } from '@loomwork-cms/forms';
import {
  validatePipeline,
  effectivePipeline,
  executePipeline,
  type PipelineStep,
  type PipelineDeps,
  type WorkItem,
} from '../../../src/modules/forms/pipeline.js';

const def: FormDefinition = {
  fields: [
    { key: 'name', type: 'short_text', label: 'Name' },
    { key: 'email', type: 'email', label: 'Email' },
    { key: 'topic', type: 'single_choice', label: 'Topic', options: [{ value: 'catering', label: 'Catering', score: 10 }, { value: 'other', label: 'Other' }] },
    { key: 'guests', type: 'number', label: 'Guests' },
  ],
};

function item(over: Partial<WorkItem> = {}): WorkItem {
  return {
    id: 'sub1',
    formId: 'form1',
    formName: 'Inquiry',
    formKey: 'inquiry',
    createdAt: '2026-06-01T11:00:00.000Z',
    answers: { name: 'Ada', email: 'ada@example.com', topic: 'catering', guests: 40 },
    hidden: { utm_source: 'ads' },
    score: 10,
    meta: { utm_source: 'ads', page_url: 'https://x.example/' },
    status: 'new',
    disposition: null,
    assignee: null,
    tags: [],
    dueAt: null,
    respondentEmail: 'ada@example.com',
    ...over,
  };
}

function deps(over: Partial<PipelineDeps> = {}) {
  const emails: Array<Parameters<PipelineDeps['sendEmail']>[0]> = [];
  const hooks: Array<{ url: string; body: string; headers: Record<string, string> }> = [];
  const d: PipelineDeps = {
    now: () => new Date('2026-06-01T12:00:00Z'),
    sendEmail: vi.fn(async (m) => {
      emails.push(m);
    }),
    postWebhook: vi.fn(async (url, body, headers) => {
      hooks.push({ url, body, headers });
      return { status: 200 };
    }),
    sleep: async () => {},
    roundRobinIndex: async () => 0,
    reviewLink: (id) => `https://cms.example/forms/submissions/${id}`,
    ...over,
  };
  return { d, emails, hooks };
}

const step = (s: Partial<PipelineStep> & Pick<PipelineStep, 'id' | 'type'>): PipelineStep => ({ config: {}, ...s });

describe('validatePipeline', () => {
  it('accepts a valid pipeline', () => {
    const steps = [
      step({ id: 'route', type: 'branch', config: { paths: [{ name: 'Big', when: { field: 'guests', op: 'gte', value: 50 }, goto: 'review' }], otherwise: 'notify' } }),
      step({ id: 'review', type: 'review', config: { reviewers: ['boss@example.com'], on_approve: 'notify', on_reject: 'done' } }),
      step({ id: 'notify', type: 'notify', config: { to: ['team@example.com', '{email}'], subject: 'New {topic}' }, when: { field: '$meta.utm_source', op: 'eq', value: 'ads' } }),
      step({ id: 'done', type: 'end' }),
    ];
    expect(validatePipeline(steps, def)).toEqual([]);
  });

  it('reports duplicate ids, unknown types, missing targets, bad conditions and bad config', () => {
    const errors = validatePipeline(
      [
        step({ id: 'a', type: 'notify', config: { to: ['nope'] } }),
        step({ id: 'a', type: 'webhook', config: { url: 'ftp://x' } }),
        step({ id: 'b', type: 'teleport' as never }),
        step({ id: 'c', type: 'branch', config: { paths: [{ name: 'x', when: { field: 'missing', op: 'eq', value: 1 }, goto: 'zzz' }] } }),
        step({ id: 'd', type: 'review', config: { reviewers: [], on_approve: 'nowhere' } }),
        step({ id: 'e', type: 'delay', config: { hours: 0 }, next: 'gone' }),
        step({ id: 'f', type: 'assign', config: {} }),
      ],
      def
    );
    const text = errors.join('\n');
    expect(text).toMatch(/duplicate step id "a"/);
    expect(text).toMatch(/a: "nope" is not an email address or a \{field\} merge tag/);
    expect(text).toMatch(/a: webhook url must be http\(s\)/);
    expect(text).toMatch(/b: unknown step type "teleport"/);
    expect(text).toMatch(/c: unknown field "missing"/);
    expect(text).toMatch(/c: goto "zzz" is not a step/);
    expect(text).toMatch(/d: review needs at least one reviewer/);
    expect(text).toMatch(/d: on_approve "nowhere" is not a step/);
    expect(text).toMatch(/e: delay needs hours greater than 0/);
    expect(text).toMatch(/e: next "gone" is not a step/);
    expect(text).toMatch(/f: assign needs "to" or "round_robin"/);
  });

  it('rejects reachable cycles unless they pass through a review or delay step', () => {
    const loop = [step({ id: 'a', type: 'update', config: { tags_add: ['x'] } }), step({ id: 'b', type: 'update', config: {}, next: 'a' })];
    expect(validatePipeline(loop, def).join()).toMatch(/cycle/);
    const ok = [step({ id: 'a', type: 'delay', config: { hours: 24 } }), step({ id: 'b', type: 'update', config: {}, next: 'a' })];
    expect(validatePipeline(ok, def)).toEqual([]);
  });

  it('allows at most 50 steps', () => {
    const many = Array.from({ length: 51 }, (_, i) => step({ id: `s${i}`, type: 'end' }));
    expect(validatePipeline(many, def).join()).toMatch(/at most 50 steps/);
  });
});

describe('effectivePipeline', () => {
  it('defaults to one notify step to the environment address', () => {
    expect(effectivePipeline({}, 'info@example.com')).toEqual([{ id: 'notify', name: 'Notify', type: 'notify', config: { to: ['info@example.com'] } }]);
    expect(effectivePipeline({ notify: { to: ['a@example.com'] } }, 'info@example.com')[0]!.config).toEqual({ to: ['a@example.com'] });
    expect(effectivePipeline({ notify: { enabled: false } }, 'info@example.com')).toEqual([]);
    expect(effectivePipeline({}, undefined)).toEqual([]);
  });

  it('adds an auto-reply when enabled, and uses a designed pipeline as is', () => {
    const p = effectivePipeline({ autoreply: { enabled: true, email_field: 'email', subject: 'Thanks', body: 'Hi' } }, 'info@example.com');
    expect(p.map((s) => s.type)).toEqual(['notify', 'autoreply']);
    const designed = [{ id: 'x', type: 'end', config: {} }];
    expect(effectivePipeline({ pipeline: { steps: designed } }, 'info@example.com')).toEqual(designed);
  });
});

describe('executePipeline', () => {
  it('sends a notification with merge tags and reply-to the respondent', async () => {
    const { d, emails } = deps();
    const r = await executePipeline(
      [step({ id: 'n', type: 'notify', config: { to: ['team@example.com', '{email}'], cc: ['cc@example.com'], subject: '[{form_name}] {topic} from {name}', body: '{all_fields}\nScore {score}' } })],
      def,
      item(),
      d
    );
    expect(emails).toHaveLength(1);
    expect(emails[0]).toMatchObject({ to: ['team@example.com', 'ada@example.com'], cc: ['cc@example.com'], replyTo: 'ada@example.com', subject: '[Inquiry] Catering from Ada' });
    expect(emails[0]!.text).toContain('Topic: Catering');
    expect(emails[0]!.text).toContain('Score 10');
    expect(r.state.status).toBe('done');
    expect(r.events.map((e) => e.type)).toEqual(['step_started', 'email_sent', 'step_done']);
  });

  it('records a failed email and continues unless the step is required', async () => {
    const { d } = deps({ sendEmail: async () => { throw new Error('Resend returned 500'); } });
    const steps = [step({ id: 'n', type: 'notify', config: { to: ['t@example.com'] } }), step({ id: 'u', type: 'update', config: { status: 'in_progress' } })];
    const r = await executePipeline(steps, def, item(), d);
    expect(r.events.map((e) => e.type)).toEqual(['step_started', 'email_failed', 'step_failed', 'step_started', 'status_changed', 'step_done']);
    expect(r.item.status).toBe('in_progress');
    expect(r.state.status).toBe('done');
    expect(r.failed).toEqual(['n']);

    const req = await executePipeline([{ ...steps[0]!, required: true }, steps[1]!], def, item(), d);
    expect(req.state.status).toBe('failed');
    expect(req.item.status).toBe('new');
  });

  it('sends an auto-reply to the respondent without merging visitor text into the subject', async () => {
    const { d, emails } = deps();
    await executePipeline(
      [step({ id: 'a', type: 'autoreply', config: { email_field: 'email', subject: 'Thanks {name}', body: 'Hi {name}, see https://evil.example/x' } })],
      def,
      item(),
      d
    );
    expect(emails[0]).toMatchObject({ to: ['ada@example.com'], subject: 'Thanks' });
    expect(emails[0]!.text).toContain('Hi Ada');
    expect(emails[0]!.text).toContain('[link removed]');
    expect(emails[0]!.text).not.toContain('evil.example');
  });

  it('posts a signed webhook and retries 3 times', async () => {
    let calls = 0;
    const { d, hooks } = deps({
      postWebhook: vi.fn(async (url, body, headers) => {
        calls++;
        hooks.push({ url, body, headers });
        return { status: calls < 3 ? 500 : 200 };
      }),
    });
    const r = await executePipeline([step({ id: 'w', type: 'webhook', config: { url: 'https://hooks.example/in', secret: 'shh', include: ['answers'] } })], def, item(), d);
    expect(calls).toBe(3);
    const { body, headers } = hooks[2]!;
    const sig = createHmac('sha256', 'shh').update(`${headers['X-Loomwork-Timestamp']}.${body}`).digest('hex');
    expect(headers['X-Loomwork-Signature']).toBe(`sha256=${sig}`);
    const payload = JSON.parse(body);
    expect(payload).toMatchObject({
      event: 'form.pipeline.webhook',
      form: { id: 'form1', key: 'inquiry', name: 'Inquiry' },
      submission: { id: 'sub1', status: 'new', score: 10, created: '2026-06-01T11:00:00.000Z', answers: { name: 'Ada' } },
      change: null,
      actor: { type: 'system', id: 'pipeline', label: 'Pipeline' },
      step: { id: 'w' },
    });
    expect(payload.submission.meta).toBeUndefined();
    expect(headers['X-Loomwork-Event']).toBe('form.pipeline.webhook');
    expect(headers['X-Loomwork-Delivery']).toMatch(/^[0-9a-f-]{36}$/);
    expect(new Set(hooks.map((h) => h.headers['X-Loomwork-Delivery'])).size).toBe(1);
    const sent = r.events.find((e) => e.type === 'webhook_sent')!;
    expect((sent.data.attempts as Array<{ status: number }>).map((a) => a.status)).toEqual([500, 500, 200]);

    // Answers only when the step asks for them
    const bare = deps();
    await executePipeline([step({ id: 'w2', type: 'webhook', config: { url: 'https://hooks.example/two' } })], def, item(), bare.d);
    expect(JSON.parse(bare.hooks[0]!.body).submission.answers).toBeUndefined();
    expect(bare.hooks[0]!.headers['X-Loomwork-Signature']).toBeUndefined();

    const failing = deps({ postWebhook: vi.fn(async () => ({ status: 503 })) });
    const f = await executePipeline([step({ id: 'w', type: 'webhook', config: { url: 'https://hooks.example/in' } })], def, item(), failing.d);
    expect(failing.d.postWebhook).toHaveBeenCalledTimes(4);
    expect(f.failed).toEqual(['w']);
  });

  it('runs several webhook steps, each with its own URL, secret and condition, after reviews and in branches', async () => {
    const steps = [
      step({ id: 'route', type: 'branch', config: { paths: [{ name: 'Catering', when: { field: 'topic', op: 'eq', value: 'catering' }, goto: 'crm' }], otherwise: 'rev' } }),
      step({ id: 'crm', type: 'webhook', config: { url: 'https://crm.example/in', secret: 'one', include: ['answers'] } }),
      step({ id: 'slack', type: 'webhook', when: { field: '$score', op: 'gte', value: 5 }, config: { url: 'https://chat.example/in', secret: 'two' } }),
      step({ id: 'rev', type: 'review', config: { reviewers: ['b@example.com'], on_approve: 'after' } }),
      step({ id: 'after', type: 'webhook', config: { url: 'https://after.example/in' } }),
    ];
    expect(validatePipeline(steps, def)).toEqual([]);
    const { d, hooks } = deps();
    const r = await executePipeline(steps, def, item(), d);
    expect(hooks.map((h) => h.url)).toEqual(['https://crm.example/in', 'https://chat.example/in']);
    const approved = await executePipeline(steps, def, r.item, d, { state: r.state, decision: { decision: 'approve', actor: 'b@example.com' } });
    expect(approved.state.status).toBe('done');
    expect(hooks.map((h) => h.url)).toEqual(['https://crm.example/in', 'https://chat.example/in', 'https://after.example/in']);
  });

  it('assigns, including round robin, and updates workflow fields', async () => {
    const { d } = deps({ roundRobinIndex: async () => 3 });
    const r = await executePipeline(
      [
        step({ id: 'a', type: 'assign', config: { round_robin: ['a@example.com', 'b@example.com'] } }),
        step({ id: 'u', type: 'update', config: { status: 'in_progress', disposition: 'qualified', tags_add: ['vip', 'big'], tags_remove: ['big'], due_in_hours: 24 } }),
      ],
      def,
      item({ tags: ['old'] }),
      d
    );
    expect(r.item.assignee).toBe('b@example.com');
    expect(r.item.status).toBe('in_progress');
    expect(r.item.disposition).toBe('qualified');
    expect(r.item.tags).toEqual(['old', 'vip']);
    expect(r.item.dueAt?.toISOString()).toBe('2026-06-02T12:00:00.000Z');
    expect(r.events.map((e) => e.type)).toEqual(
      expect.arrayContaining(['assigned', 'status_changed', 'disposition_set', 'tagged'])
    );
  });

  it('skips steps whose condition fails, including $meta conditions', async () => {
    const { d, emails } = deps();
    const r = await executePipeline(
      [step({ id: 'n', type: 'notify', config: { to: ['t@example.com'] }, when: { field: '$meta.utm_source', op: 'eq', value: 'newsletter' } })],
      def,
      item(),
      d
    );
    expect(emails).toHaveLength(0);
    expect(r.events.map((e) => e.type)).toEqual(['step_skipped']);
  });

  it('branches to the first matching path, else otherwise', async () => {
    const steps = [
      step({ id: 'route', type: 'branch', config: { paths: [{ name: 'Catering', when: { field: 'topic', op: 'eq', value: 'catering' }, goto: 'cat' }], otherwise: 'gen' } }),
      step({ id: 'gen', type: 'update', config: { tags_add: ['general'] }, next: 'stop' }),
      step({ id: 'cat', type: 'update', config: { tags_add: ['catering'] } }),
      step({ id: 'stop', type: 'end' }),
    ];
    const { d } = deps();
    const r1 = await executePipeline(steps, def, item(), d);
    expect(r1.item.tags).toEqual(['catering']);
    expect(r1.path).toEqual(['route', 'cat', 'stop']);
    expect(r1.events.find((e) => e.type === 'routed')!.data).toMatchObject({ step: 'route', path: 'Catering', goto: 'cat' });
    const r2 = await executePipeline(steps, def, item({ answers: { topic: 'other' } }), d);
    expect(r2.item.tags).toEqual(['general']);
    expect(r2.path).toEqual(['route', 'gen', 'stop']);
  });

  it('pauses at a review step and continues on approve or reject', async () => {
    const steps = [
      step({ id: 'rev', type: 'review', config: { reviewers: ['boss@example.com'], instructions: 'Check budget', due_in_hours: 48, on_approve: 'yes', on_reject: 'no' } }),
      step({ id: 'yes', type: 'update', config: { disposition: 'qualified' }, next: 'fin' }),
      step({ id: 'no', type: 'update', config: { disposition: 'not_qualified' } }),
      step({ id: 'fin', type: 'end' }),
    ];
    const { d, emails } = deps();
    const r = await executePipeline(steps, def, item(), d);
    expect(r.state).toMatchObject({ status: 'paused', waiting: 'review', current: 'rev' });
    expect(r.item.status).toBe('in_review');
    expect(r.item.dueAt?.toISOString()).toBe('2026-06-03T12:00:00.000Z');
    expect(emails[0]!.to).toEqual(['boss@example.com']);
    expect(emails[0]!.text).toContain('https://cms.example/forms/submissions/sub1');
    expect(r.events.map((e) => e.type)).toContain('review_requested');

    const approved = await executePipeline(steps, def, r.item, d, { state: r.state, decision: { decision: 'approve', actor: 'boss@example.com', comment: 'ok' } });
    expect(approved.item.disposition).toBe('qualified');
    expect(approved.state.status).toBe('done');
    // Spec 068: the individual decision, then what the step ended with
    expect(approved.events[0]).toMatchObject({ type: 'review_decided', data: { step: 'rev', outcome: 'approve', actor: 'boss@example.com', comment: 'ok' } });
    expect(approved.events[1]).toMatchObject({ type: 'approved', data: { step: 'rev', outcome: 'approve', comment: 'ok' } });

    const rejected = await executePipeline(steps, def, r.item, d, { state: r.state, decision: { decision: 'reject', actor: 'boss@example.com' } });
    expect(rejected.item.disposition).toBe('not_qualified');
  });

  it('waits at a delay step and resumes at the next step', async () => {
    const steps = [step({ id: 'wait', type: 'delay', config: { hours: 2 } }), step({ id: 'u', type: 'update', config: { status: 'waiting' } })];
    const { d } = deps();
    const r = await executePipeline(steps, def, item(), d);
    expect(r.state).toMatchObject({ status: 'paused', waiting: 'delay', current: 'u', resume_at: '2026-06-01T14:00:00.000Z' });
    const resumed = await executePipeline(steps, def, r.item, d, { state: r.state, from: 'u' });
    expect(resumed.item.status).toBe('waiting');
  });

  it('dry run: sends nothing, follows a review decision and skips delays, and reports the path', async () => {
    const steps = [
      step({ id: 'n', type: 'notify', config: { to: ['t@example.com'] } }),
      step({ id: 'w', type: 'webhook', config: { url: 'https://hooks.example' } }),
      step({ id: 'rev', type: 'review', config: { reviewers: ['b@example.com'], on_reject: 'end' } }),
      step({ id: 'wait', type: 'delay', config: { hours: 1 } }),
      step({ id: 'end', type: 'end' }),
    ];
    const { d } = deps({ dryRun: true });
    const r = await executePipeline(steps, def, item(), d, { decision: { decision: 'reject', actor: 'test' } });
    expect(d.sendEmail).not.toHaveBeenCalled();
    expect(d.postWebhook).not.toHaveBeenCalled();
    expect(r.path).toEqual(['n', 'w', 'rev', 'end']);
    expect(r.state.status).toBe('done');
  });

  it('runs again from a chosen step and never loops forever', async () => {
    const { d } = deps();
    const steps = [step({ id: 'a', type: 'update', config: { tags_add: ['a'] } }), step({ id: 'b', type: 'update', config: { tags_add: ['b'] } })];
    const r = await executePipeline(steps, def, item(), d, { from: 'b' });
    expect(r.item.tags).toEqual(['b']);
    const loop = [step({ id: 'a', type: 'update', config: {}, next: 'a' })];
    const l = await executePipeline(loop, def, item(), d);
    expect(l.state.status).toBe('failed');
  });
});
