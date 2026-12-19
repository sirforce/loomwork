/** Spec 066: what a pipeline step may refer to, from the pipeline's graph. */
import { describe, it, expect } from 'vitest';
import { pipelineExits, stepsBefore, variableScopeAt, variablesAt, validateTemplate, type FormDefinition, type PipelineStepLike } from '../src/index.js';

const def: FormDefinition = { fields: [{ key: 'name', type: 'short_text', label: 'Name' }, { key: 'guests', type: 'number', label: 'Guests' }, { key: 'utm', type: 'hidden' }] as FormDefinition['fields'] };
const steps: PipelineStepLike[] = [
  { id: 'route', type: 'branch', config: { paths: [{ goto: 'crm' }], otherwise: 'small' } },
  { id: 'crm', type: 'webhook', name: 'CRM', config: { capture: { lead_id: 'data.id', 'bad name': 'x' } }, next: 'legal' },
  { id: 'small', type: 'notify', next: 'done' },
  { id: 'legal', type: 'review', name: 'Legal', config: { on_reject: 'done' } },
  { id: 'tell', type: 'notify' },
  { id: 'done', type: 'end' },
];

describe('the graph', () => {
  it('knows where each step can go', () => {
    expect(steps.map((_s, i) => pipelineExits(steps, i))).toEqual([['crm', 'small'], ['legal'], ['done'], ['tell', 'done'], ['done'], []]);
    expect(pipelineExits([{ id: 'only', type: 'notify' }], 0)).toEqual([null]);
  });

  it('knows what can have run before a step, by path and not by position', () => {
    const before = (id: string) => stepsBefore(steps, id).map((s) => s.id);
    expect(before('route')).toEqual([]);
    expect(before('small')).toEqual(['route']);
    expect(before('tell')).toEqual(['route', 'crm', 'legal']);
    expect(before('done')).toEqual(['route', 'crm', 'small', 'legal', 'tell']);
    expect(before('nope')).toEqual([]);
    // A loop back through a review: the later step can come before the earlier one, never before itself
    const loop: PipelineStepLike[] = [{ id: 'a', type: 'notify' }, { id: 'r', type: 'review', config: { on_reject: 'a' } }];
    expect(stepsBefore(loop, 'a').map((s) => s.id)).toEqual(['r']);
    expect(stepsBefore(loop, 'r').map((s) => s.id)).toEqual(['a']);
  });
});

describe('what a step may use', () => {
  it('scope: fields, outputs of earlier webhook steps, earlier reviews', () => {
    expect(variableScopeAt(steps, def, 'small')).toMatchObject({ outputs: {}, reviews: new Set() });
    const tell = variableScopeAt(steps, def, 'tell');
    expect([...tell.outputs.crm!]).toEqual(['lead_id', 'bad name']);
    expect([...tell.reviews]).toEqual(['legal']);
    expect([...tell.fields!]).toEqual(['name', 'guests', 'utm']);
  });

  it('every option it lists is accepted by the save-time check at that step, and by no step before it exists', () => {
    for (const s of steps) {
      const scope = variableScopeAt(steps, def, s.id);
      for (const option of variablesAt(steps, def, s.id)) expect(validateTemplate(option.variable, scope), `${s.id} ${option.variable}`).toEqual([]);
    }
    const tell = variablesAt(steps, def, 'tell');
    expect(tell.find((o) => o.variable === '{steps.crm.output.lead_id}')).toEqual({ variable: '{steps.crm.output.lead_id}', condition: '$steps.crm.output.lead_id', label: 'CRM: lead_id', group: 'Earlier steps' });
    expect(tell.map((o) => o.variable)).toEqual(expect.arrayContaining(['{name}', '{name:label}', '{all_fields}', '{hidden.utm}', '{submission.id}', '{review.legal.decision}', '{review.legal.by}', '{review.legal.comment}']));
    // Not a name: not offered
    expect(tell.some((o) => o.variable.includes('bad name'))).toBe(false);
    // The earlier branch is offered none of it
    expect(variablesAt(steps, def, 'small').filter((o) => /^\{(steps|review)\./.test(o.variable))).toEqual([]);
    expect(validateTemplate('{steps.crm.output.lead_id}', variableScopeAt(steps, def, 'small')).length).toBe(1);
  });
});
