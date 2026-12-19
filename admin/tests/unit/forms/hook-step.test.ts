/** Spec 067 in the designer: the `hook` step's defaults, checks, what it offers later steps and its test run. */
import { describe, it, expect } from 'vitest';
import type { FormDefinition } from '@loomwork-cms/forms';
import { variableProblems, variablesAt } from '@/lib/forms/variables';
import { STEP_TYPES, defaultConfig, dryRun, validatePipeline } from '@/lib/forms/pipeline';
import { describeEvent, eventTone } from '@/lib/forms/events';
import type { Pipeline, PipelineStep } from '@/lib/forms/types';

const def: FormDefinition = { fields: [{ key: 'name', type: 'short_text', label: 'Name' }, { key: 'email', type: 'email', label: 'Email' }] };
const step = (s: Partial<PipelineStep> & Pick<PipelineStep, 'id' | 'type'>): PipelineStep => ({ config: {}, ...s }) as PipelineStep;
const pipeline = (config: Record<string, unknown>): Pipeline => ({
  steps: [
    step({ id: 'check', type: 'hook', name: 'Credit check', config }),
    step({ id: 'route', type: 'branch', config: { paths: [{ name: 'Allowed', when: { field: '$steps.check.output.allow', op: 'eq', value: true }, goto: 'ok' }], otherwise: 'no' } }),
    step({ id: 'ok', type: 'update', config: { tags_add: ['tier-{steps.check.output.tier}'] }, next: 'done' }),
    step({ id: 'no', type: 'notify', config: { to: ['team@example.com'], subject: 'Refused: {steps.check.output.message}' } }),
    step({ id: 'done', type: 'end' }),
  ],
});

describe('the hook step in the designer', () => {
  it('is offered, starts with nothing chosen, and says so', () => {
    expect(STEP_TYPES.find((t) => t.type === 'hook')).toMatchObject({ label: 'Ask a hook', automated: true });
    expect(defaultConfig('hook')).toEqual({ gate: '' });
    const problems = validatePipeline({ steps: [step({ id: 'h', type: 'hook', config: { gate: '' } })] }, def);
    expect(problems).toContainEqual({ step: 'h', message: 'Choose the gate or code hook to ask' });
    expect(validatePipeline({ steps: [step({ id: 'h', type: 'hook', config: { gate: 'g1' } })] }, def).filter((p) => p.step === 'h')).toEqual([]);
    expect(validatePipeline({ steps: [step({ id: 'h', type: 'hook', config: { module: 'credit' } })] }, def).filter((p) => p.step === 'h')).toEqual([]);
  });

  it('gives allow, message and what it captures to the steps after it, and nothing to itself', () => {
    const p = pipeline({ gate: 'g1', capture: { tier: 'customer.tier' } });
    const after = variablesAt(p, def, 'no').map((v) => v.tag);
    expect(after).toEqual(expect.arrayContaining(['{steps.check.output.allow}', '{steps.check.output.message}', '{steps.check.output.tier}']));
    expect(variablesAt(p, def, 'check').map((v) => v.tag).filter((t) => t.startsWith('{steps.'))).toEqual([]);
    expect(variableProblems(p, def)).toEqual([]);
    // A value it does not give is a problem where it is used
    const bad = pipeline({ gate: 'g1' });
    expect(variableProblems(bad, def).map((x) => x.step)).toEqual(['ok']);
  });

  it('checks its body and captures like a webhook step, and keeps allow and message for itself', () => {
    const problems = (config: Record<string, unknown>) => variableProblems({ steps: [step({ id: 'h', type: 'hook', config })] }, def).map((p) => p.message).join(' | ');
    expect(problems({ gate: 'g1', capture: { allow: 'x' } })).toContain('always gives "allow"');
    expect(problems({ gate: 'g1', capture: { message: 'x' } })).toContain('always gives "message"');
    expect(problems({ gate: 'g1', capture: { 'bad name': 'x' } })).toContain('is not a name');
    expect(problems({ gate: 'g1', body: { who: '{no_such_field}' } })).toContain('no_such_field');
    expect(problems({ gate: 'g1', body: { who: '{name}' }, capture: { tier: 'customer.tier' } })).toBe('');
  });

  it('follows the sample answer in a test run, without asking anything', () => {
    const p = pipeline({ gate: 'g1', body: { who: '{email}' }, capture: { tier: 'customer.tier' } });
    const answers = { name: 'Ada', email: 'ada@example.com' };
    // No sample: the hook allows
    const allowed = dryRun(p, def, { answers, outputs: { check: { tier: 'gold' } } }, 'Inquiry');
    expect(allowed.map((e) => e.step)).toEqual(['check', 'route', 'ok', 'done']);
    expect(allowed[0]).toMatchObject({ outcome: 'ran', detail: 'Would ask HTTP gate g1; the sample answer allows' });
    expect(allowed[0]!.resolved!.find((r) => r.label === 'Body')!.value).toContain('ada@example.com');
    expect(allowed[2]!.detail).toContain('tier-gold');
    // The sample says refused (as text, the way the form sends it)
    const refused = dryRun(p, def, { answers, outputs: { check: { allow: 'false', message: 'Outstanding balance' } } }, 'Inquiry');
    expect(refused.map((e) => e.step)).toEqual(['check', 'route', 'no', 'done']);
    expect(refused[0]!.detail).toBe('Would ask HTTP gate g1; the sample answer refuses');
    expect(refused[2]!.detail).toContain('Refused: Outstanding balance');
    expect(dryRun({ steps: [step({ id: 'h', type: 'hook', config: { module: 'credit' } })] }, def, { answers }, 'Inquiry')[0]!.detail).toBe('Would ask code hook credit; the sample answer allows');
  });

  it('reads on the timeline as what happened', () => {
    expect(describeEvent({ type: 'hook_called', data: { hook: 'Credit check', allow: true } } as never)).toBe('“Credit check” allowed');
    expect(describeEvent({ type: 'hook_called', data: { hook: 'Credit check', allow: false, message: 'Outstanding balance' } } as never)).toBe('“Credit check” refused: Outstanding balance');
    expect(describeEvent({ type: 'hook_failed', data: { hook: 'Credit check', reason: 'timeout', allow: false } } as never)).toBe('“Credit check” could not answer (no answer in time); counted as refused');
    expect(describeEvent({ type: 'hook_failed', data: { hook: 'Old gate', reason: 'missing', allow: false } } as never)).toContain('does not exist here');
    expect(eventTone('hook_failed')).toBe('danger');
  });
});
