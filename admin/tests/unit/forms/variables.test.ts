/** Spec 066 in the designer: what a step may refer to, what the picker offers, and the checks shown before saving. */
import { describe, it, expect } from 'vitest';
import type { FormDefinition } from '@loomwork-cms/forms';
import { stepsBefore, variableProblems, variableScope, variablesAt } from '@/lib/forms/variables';
import { dryRun, validatePipeline } from '@/lib/forms/pipeline';
import { redactSecrets } from '@/lib/forms/redact-secrets';
import type { Pipeline, PipelineStep } from '@/lib/forms/types';

const def: FormDefinition = {
  fields: [
    { key: 'name', type: 'short_text', label: 'Name' },
    { key: 'email', type: 'email', label: 'Email' },
    { key: 'guests', type: 'number', label: 'Guests' },
  ],
};
const step = (s: Partial<PipelineStep> & Pick<PipelineStep, 'id' | 'type'>): PipelineStep => ({ config: {}, ...s }) as PipelineStep;
const crm = step({ id: 'crm', type: 'webhook', name: 'CRM', config: { url: 'https://crm.example/leads', capture: { lead_id: 'data.id', owner: 'data.owner' } } });
const pipeline: Pipeline = {
  steps: [
    step({ id: 'route', type: 'branch', config: { paths: [{ name: 'Big', when: { field: 'guests', op: 'gte', value: 40 }, goto: 'crm' }], otherwise: 'small' } }),
    { ...crm, next: 'legal' },
    step({ id: 'small', type: 'notify', config: { to: ['team@example.com'], subject: 'Small' }, next: 'done' }),
    step({ id: 'legal', type: 'review', name: 'Legal', config: { reviewers: ['legal@example.com'] } }),
    step({ id: 'tell', type: 'notify', config: { to: ['{steps.crm.output.owner}', '{review.legal.by}'], subject: 'Lead {steps.crm.output.lead_id}' } }),
    step({ id: 'done', type: 'end' }),
  ],
};

describe('what comes before a step', () => {
  it('follows the graph, not the order in the list', () => {
    const before = (id: string) => stepsBefore(pipeline, id).map((s) => s.id);
    expect(before('route')).toEqual([]);
    expect(before('crm')).toEqual(['route']);
    expect(before('small')).toEqual(['route']);
    expect(before('tell')).toEqual(['route', 'crm', 'legal']);
    expect(before('done').sort()).toEqual(['crm', 'legal', 'route', 'small', 'tell']);
  });

  it('gives the scope and the picker only what is valid there', () => {
    expect(variableScope(pipeline, def, 'small')).toMatchObject({ outputs: {}, reviews: new Set() });
    const scope = variableScope(pipeline, def, 'tell');
    expect([...scope.outputs.crm!]).toEqual(['lead_id', 'owner']);
    expect([...scope.reviews]).toEqual(['legal']);

    const tags = (id: string) => variablesAt(pipeline, def, id).map((t) => t.tag);
    expect(tags('small')).toEqual(expect.arrayContaining(['{name}', '{email}', '{all_fields}', '{submission.id}', '{form.key}']));
    expect(tags('small').filter((t) => t.startsWith('{steps.') || t.startsWith('{review.'))).toEqual([]);
    expect(tags('tell')).toEqual(expect.arrayContaining(['{steps.crm.output.lead_id}', '{steps.crm.output.owner}', '{review.legal.decision}', '{review.legal.by}', '{review.legal.comment}']));
    // A step never offers its own outputs
    expect(tags('crm').filter((t) => t.startsWith('{steps.crm'))).toEqual([]);
    expect(variablesAt(pipeline, def, 'tell').find((t) => t.tag === '{steps.crm.output.lead_id}')).toMatchObject({ label: 'CRM: lead_id', group: 'Earlier steps' });
  });
});

describe('checks in the designer', () => {
  const problems = (steps: PipelineStep[]) => [...validatePipeline({ steps }, def), ...variableProblems({ steps }, def)].map((p) => `${p.step}: ${p.message}`);

  it('braces in prose are text: a bare {word} in a subject or body is left as written', () => {
    expect(problems([step({ id: 'n', type: 'notify', config: { to: ['a@example.com'], subject: 'Use {SAVE10}', body: '{Regards}' } })])).toEqual([]);
  });

  it('a valid pipeline with variables has no problems', () => {
    expect(problems(pipeline.steps)).toEqual([]);
  });

  it.each<[string, PipelineStep[], RegExp]>([
    ['a typo where an address has to be', [step({ id: 'n', type: 'notify', config: { to: ['{nmae}'], subject: 'Hi' } })], /n: Recipients: unknown variable "nmae"/],
    ['a field that does not exist', [step({ id: 'n', type: 'notify', config: { to: ['a@example.com'], subject: 'Hi {answers.nmae}' } })], /n: Subject: .*no field "nmae"/],
    ['an output from another branch', [...pipeline.steps.slice(0, 2), step({ id: 'small', type: 'notify', config: { to: ['a@example.com'], subject: '{steps.crm.output.lead_id}' }, next: 'done' }), ...pipeline.steps.slice(3)], /small: Subject: .*step "crm"/],
    ['a variable in the host', [step({ id: 'w', type: 'webhook', config: { url: 'https://{name}.example/x' } })], /w: URL: .*only after the host/],
    ['a reserved header', [step({ id: 'w', type: 'webhook', config: { url: 'https://h.example/x', headers: { 'X-Loomwork-Signature': 'x' } } })], /w: Headers: X-Loomwork-Signature is set by Loomwork/],
    ['a body that is a list', [step({ id: 'w', type: 'webhook', config: { url: 'https://h.example/x', body: [] } })], /w: Body: .*JSON object/],
    ['a capture path that is code', [step({ id: 'w', type: 'webhook', config: { url: 'https://h.example/x', capture: { id: 'a.__proto__' } } })], /w: Capture id: .*not a path/],
    ['an address that is neither', [step({ id: 'r', type: 'review', config: { reviewers: ['somebody'] } })], /r: "somebody" is not an email address or a variable/],
  ])('shows %s', (_what, steps, message) => {
    expect(problems(steps).join('\n')).toMatch(message);
  });
});

describe('test run', () => {
  it('shows what every value resolves to, with sample captures, and hides credential headers', () => {
    const steps = [
      { ...crm, config: { ...crm.config, url: 'https://crm.example/leads/{name}', headers: { Authorization: 'Bearer secret-token', 'X-Guests': '{guests}' }, body: { name: '{name}', guests: '{guests}' } } },
      step({ id: 'tell', type: 'notify', config: { to: ['{steps.crm.output.owner}', '{name}'], subject: 'Lead {steps.crm.output.lead_id}', body: 'Hi {name}' } }),
    ];
    const out = dryRun({ steps }, def, { answers: { name: 'Ada/Lovelace', email: 'ada@example.com', guests: 40 }, outputs: { crm: { lead_id: 'L-1', owner: 'rep@example.com' } } }, 'Inquiry');
    expect(out[0]).toMatchObject({ detail: 'Would POST to https://crm.example/leads/Ada%2FLovelace' });
    const hook = Object.fromEntries(out[0]!.resolved!.map((r) => [r.label, r.value]));
    expect(hook['Header Authorization']).toBe('[hidden]');
    expect(hook['Header X-Guests']).toBe('40');
    expect(JSON.parse(hook.Body!)).toEqual({ name: 'Ada/Lovelace', guests: 40 });
    expect(JSON.stringify(out)).not.toContain('secret-token');

    const mail = Object.fromEntries(out[1]!.resolved!.map((r) => [r.label, r.value]));
    expect(out[1]!.detail).toBe('Would email rep@example.com: "Lead L-1"');
    expect(mail).toMatchObject({ To: 'rep@example.com', 'Dropped (not an address)': 'Ada/Lovelace', Subject: 'Lead L-1', Body: 'Hi Ada/Lovelace' });
  });

  it('fills the form and response values too', () => {
    const out = dryRun({ steps: [step({ id: 'w', type: 'webhook', config: { url: 'https://h.example/in?source={form.key}&f={form.id}', body: { form: '{form.name}', ref: '{submission.id}' } } })] }, def, { answers: {} }, { name: 'Inquiry', key: 'inquiry', id: 'f_1' });
    expect(out[0]!.detail).toBe('Would POST to https://h.example/in?source=inquiry&f=f_1');
    expect(JSON.parse(out[0]!.resolved!.find((r) => r.label === 'Body')!.value)).toEqual({ form: 'Inquiry', ref: 'test' });
  });

  it('says when a step would fail for want of an address', () => {
    const out = dryRun({ steps: [step({ id: 'n', type: 'notify', config: { to: ['{name}'], subject: 'x' } }), step({ id: 'a', type: 'assign', config: { to: '{name}' } })] }, def, { answers: { name: 'Ada' } });
    expect(out.map((o) => o.detail)).toEqual(['Would fail: no valid address is left in "To"', 'Would fail: no valid address is left in "Assign to"']);
  });
});

describe('what people below Admin are shown, and what comes back when they save', () => {
  const stored = {
    pipeline: {
      steps: [{
        id: 'w', type: 'webhook',
        config: {
          url: 'https://h.example/leads/{topic}?ref={email}&api_key=K1&team=7',
          secret: 'whsec',
          headers: { Authorization: 'Bearer real', 'X-Auth': 'tok', 'X-Signature': 'sig', 'X-Team': 'sales', 'X-Empty-Token': '' },
          capture: { token: 'data.token', key_id: 'data.key' },
          body: { note: '{name}', api_key: 'BODYKEY', nested: { token: '{steps.auth.output.token}' } },
        },
      }],
    },
  };

  it('hides credentials by value and shows everything else exactly as it is', () => {
    const c = redactSecrets(stored).pipeline.steps[0]!.config;
    expect(c.url).toBe('https://h.example/leads/{topic}?ref={email}&api_key=[redacted]&team=7');
    expect(c.secret).toBe('[redacted]');
    expect(c.headers).toEqual({ Authorization: '[redacted]', 'X-Auth': '[redacted]', 'X-Signature': '[redacted]', 'X-Team': 'sales', 'X-Empty-Token': '' });
    expect(c.capture).toEqual({ token: 'data.token', key_id: 'data.key' });
    expect(c.body).toEqual({ note: '{name}', api_key: '[redacted]', nested: { token: '[redacted]' } });
    expect(JSON.stringify(redactSecrets(stored))).not.toMatch(/Bearer real|whsec|K1|BODYKEY|"tok"|"sig"/);
  });

  it('save → read → save again gives identical data: what an Editor is shown, sent back, is stored as it was', async () => {
    const { keepHiddenSecrets } = await import('../../../../api/src/modules/forms/kept-secrets');
    const shown = redactSecrets(structuredClone(stored));
    // The designer's own checks accept what the Editor is shown
    const def = { fields: [{ key: 'topic', type: 'short_text' }, { key: 'email', type: 'email' }, { key: 'name', type: 'short_text' }] } as FormDefinition;
    const auth = step({ id: 'auth', type: 'webhook', config: { url: 'https://h.example/auth', capture: { token: 'access' } } });
    expect(variableProblems({ steps: [auth, ...(shown.pipeline.steps as unknown as PipelineStep[])] }, def)).toEqual([]);
    const back = keepHiddenSecrets(shown, stored);
    expect(back.errors).toEqual([]);
    expect(back.settings).toEqual(stored);
    // ...and again, unchanged
    expect(keepHiddenSecrets(redactSecrets(structuredClone(back.settings)), back.settings).settings).toEqual(stored);
  });
});
