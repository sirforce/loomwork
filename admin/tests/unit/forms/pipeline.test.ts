import { describe, expect, it } from 'vitest';
import type { FormDefinition } from '@loomwork-cms/forms';
import {
  DEFAULT_PIPELINE,
  dryRun,
  edgesOf,
  mergeTagsFor,
  moveStep,
  newStep,
  reachableCycles,
  removeStep,
  validatePipeline,
} from '@/lib/forms/pipeline';
import type { Pipeline, PipelineStep } from '@/lib/forms/types';

const def: FormDefinition = {
  fields: [
    { key: 'email', type: 'email', label: 'Email' },
    { key: 'topic', type: 'single_choice', label: 'Topic', options: [{ value: 'catering', label: 'Catering', score: 10 }, { value: 'other', label: 'Other' }] },
    { key: 'utm', type: 'hidden', source: 'query' },
  ],
};

const step = (s: Partial<PipelineStep> & Pick<PipelineStep, 'id' | 'type'>): PipelineStep => ({ config: {}, ...s });

const pipeline: Pipeline = {
  steps: [
    step({ id: 'route', type: 'branch', config: { paths: [{ name: 'Catering', when: { all: [{ field: 'topic', op: 'eq', value: 'catering' }] }, goto: 'events' }], otherwise: 'general' } }),
    step({ id: 'events', type: 'notify', config: { to: ['events@example.com'], subject: 'Catering from {email}' }, next: 'review' }),
    step({ id: 'general', type: 'notify', config: { to: ['info@example.com'], subject: 'Hello' }, next: 'done' }),
    step({ id: 'review', type: 'review', config: { reviewers: ['boss@example.com'], on_approve: 'qualify', on_reject: 'done' } }),
    step({ id: 'qualify', type: 'update', config: { disposition: 'qualified' } }),
    step({ id: 'done', type: 'end' }),
  ],
};

describe('pipeline validation', () => {
  it('accepts a valid pipeline and the default one', () => {
    expect(validatePipeline(pipeline, def)).toEqual([]);
    expect(validatePipeline(DEFAULT_PIPELINE, def)).toEqual([]);
  });

  it('flags duplicate ids, missing targets, bad config and conditions', () => {
    const bad: Pipeline = {
      steps: [
        step({ id: 'a', type: 'notify', config: { to: ['nope'], subject: '' }, next: 'missing' }),
        step({ id: 'a', type: 'webhook', config: { url: 'ftp://x' } }),
        step({ id: 'b', type: 'branch', config: { paths: [{ name: 'X', when: { all: [{ field: 'ghost', op: 'eq', value: 1 }] }, goto: 'zzz' }] } }),
        step({ id: 'c', type: 'autoreply', config: { email_field: 'topic', subject: 'Hi' } }),
        step({ id: 'd', type: 'review', config: { reviewers: [] } }),
      ],
    };
    const messages = validatePipeline(bad, def).map((p) => `${p.step}: ${p.message}`);
    expect(messages).toEqual(
      expect.arrayContaining([
        'a: Duplicate step id "a"',
        'a: Next goes to "missing", which is not a step',
        'a: "nope" is not an email address or {field} tag',
        'a: Add a subject',
        'a: Enter an http(s) URL',
        'b: Path "X" goes to "zzz", which is not a step',
        'c: "topic" is not an email field',
        'd: Add at least one reviewer',
      ])
    );
    expect(messages.some((m) => m.includes('unknown field "ghost"'))).toBe(true);
  });

  it('allows merge tags as recipients and $meta in conditions', () => {
    const p: Pipeline = { steps: [step({ id: 'n', type: 'notify', config: { to: ['{email}'], subject: 'x' }, when: { all: [{ field: '$meta.utm_source', op: 'eq', value: 'ads' }] } })] };
    expect(validatePipeline(p, def)).toEqual([]);
  });

  it('rejects loops unless they pass through a review or delay', () => {
    const loop: Pipeline = {
      steps: [step({ id: 'x', type: 'update', config: { status: 'new' }, next: 'y' }), step({ id: 'y', type: 'update', config: { status: 'done' }, next: 'x' })],
    };
    expect(reachableCycles(loop.steps)).toEqual([['x', 'y']]);
    expect(validatePipeline(loop, def).some((p) => p.message.startsWith('Loop with no review or delay'))).toBe(true);
    const ok: Pipeline = { steps: [loop.steps[0]!, step({ id: 'y', type: 'delay', config: { hours: 2 }, next: 'x' })] };
    expect(validatePipeline(ok, def)).toEqual([]);
  });

  it('draws branch lanes and review exits as edges', () => {
    expect(edgesOf(pipeline.steps[0]!, pipeline.steps).map((e) => [e.label, e.to])).toEqual([
      ['Catering', 'events'],
      ['Otherwise', 'general'],
    ]);
    expect(edgesOf(pipeline.steps[3]!, pipeline.steps).map((e) => e.kind)).toEqual(['approve', 'reject']);
  });
});

describe('pipeline dry run', () => {
  it('follows the matching branch and simulates review decisions', () => {
    const path = dryRun(pipeline, def, { answers: { email: 'ada@example.com', topic: 'catering' } }, 'Contact');
    expect(path.map((p) => p.step)).toEqual(['route', 'events', 'review', 'qualify', 'done']);
    expect(path[1]!.detail).toBe('Would email events@example.com: "Catering from ada@example.com"');
    const rejected = dryRun(pipeline, def, { answers: { topic: 'catering' }, decisions: { review: 'reject' } });
    expect(rejected.map((p) => p.step)).toEqual(['route', 'events', 'review', 'done']);
  });

  it('takes the otherwise lane and skips steps whose condition fails', () => {
    const p: Pipeline = { steps: [step({ id: 'n', type: 'notify', config: { to: ['a@b.co'], subject: 's' }, when: { all: [{ field: '$score', op: 'gte', value: 5 }] } }), ...pipeline.steps] };
    const path = dryRun(p, def, { answers: { topic: 'other' } });
    expect(path[0]!.outcome).toBe('skipped');
    expect(path.map((x) => x.step)).toEqual(['n', 'route', 'general', 'done']);
  });
});

describe('pipeline editing helpers', () => {
  it('creates steps with unique ids and defaults', () => {
    const s = newStep('autoreply', { steps: [step({ id: 'autoreply-1', type: 'autoreply' })] }, def);
    expect(s.id).toBe('autoreply-2');
    expect(s.config.email_field).toBe('email');
  });

  it('reorders and removes steps, clearing references', () => {
    expect(moveStep(pipeline, 'done', 0).steps[0]!.id).toBe('done');
    const r = removeStep(pipeline, 'done');
    expect(r.steps.find((s) => s.id === 'general')!.next).toBeUndefined();
    expect(r.steps.find((s) => s.id === 'review')!.config.on_reject).toBe('');
  });

  it('lists merge tags for fields, labels, the form and hidden values', () => {
    const tags = mergeTagsFor(def).map((t) => t.tag);
    expect(tags).toEqual(expect.arrayContaining(['{email}', '{topic:label}', '{all_fields}', '{score}', '{form_name}', '{hidden.utm}']));
    expect(tags).not.toContain('{utm}');
  });
});

describe('renamePipelineStep', () => {
  it('renames a step and the targets that point at it', async () => {
    const { renamePipelineStep } = await import('@/lib/forms/pipeline');
    const r = renamePipelineStep(pipeline, 'done', 'finish');
    expect(r.steps.at(-1)!.id).toBe('finish');
    expect(r.steps.find((s) => s.id === 'general')!.next).toBe('finish');
    expect(r.steps.find((s) => s.id === 'review')!.config.on_reject).toBe('finish');
    expect(renamePipelineStep(pipeline, 'done', 'route')).toBe(pipeline);
  });
});
