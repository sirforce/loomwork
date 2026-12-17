import { describe, it, expect } from 'vitest';
import {
  evaluate,
  stepsFor,
  pathFor,
  nextStep,
  visibleFields,
  cleanAnswers,
  validateAnswers,
  score,
  endingFor,
  validateDefinition,
  type FormDefinition,
} from '../src/index.js';

const catering: FormDefinition = {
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
    {
      key: 'guests',
      type: 'number',
      label: 'Guests',
      required: true,
      validation: { min: 1, max: 500 },
      show_if: { all: [{ field: 'topic', op: 'eq', value: 'catering' }] },
    },
    { key: 'details', type: 'long_text', label: 'Details' },
    { key: 'utm_source', type: 'hidden', source: 'query' },
  ],
  steps: [
    { id: 'who', fields: ['name', 'email'] },
    {
      id: 'what',
      fields: ['topic', 'guests'],
      next: [{ when: { all: [{ field: 'topic', op: 'eq', value: 'other' }] }, goto: 'end-general' }],
    },
    { id: 'more', fields: ['details'] },
  ],
  endings: [
    { id: 'end-catering', title: 'Thanks', message: 'Events team replies soon.', when: { all: [{ field: 'topic', op: 'eq', value: 'catering' }] } },
    { id: 'end-general', title: 'Thanks', message: 'We will be in touch.' },
  ],
};

describe('evaluate', () => {
  const ctx = { answers: { a: 'x', n: 5, list: ['red', 'blue'], empty: '', yes: true }, hidden: { src: 'ads' }, score: 12 };

  it.each([
    [{ field: 'a', op: 'eq', value: 'x' }, true],
    [{ field: 'a', op: 'neq', value: 'x' }, false],
    [{ field: 'n', op: 'eq', value: '5' }, true],
    [{ field: 'a', op: 'in', value: ['x', 'y'] }, true],
    [{ field: 'a', op: 'nin', value: ['x', 'y'] }, false],
    [{ field: 'n', op: 'gt', value: 4 }, true],
    [{ field: 'n', op: 'gte', value: 5 }, true],
    [{ field: 'n', op: 'lt', value: 5 }, false],
    [{ field: 'n', op: 'lte', value: 5 }, true],
    [{ field: 'a', op: 'gt', value: 1 }, false],
    [{ field: 'list', op: 'contains', value: 'red' }, true],
    [{ field: 'list', op: 'eq', value: 'blue' }, true],
    [{ field: 'list', op: 'in', value: ['green', 'blue'] }, true],
    [{ field: 'list', op: 'not_contains', value: 'red' }, false],
    [{ field: 'a', op: 'contains', value: 'X' }, true],
    [{ field: 'empty', op: 'empty' }, true],
    [{ field: 'missing', op: 'empty' }, true],
    [{ field: 'list', op: 'not_empty' }, true],
    [{ field: 'yes', op: 'eq', value: true }, true],
    [{ field: '$score', op: 'gte', value: 10 }, true],
    [{ field: '$hidden.src', op: 'eq', value: 'ads' }, true],
  ] as const)('%o is %s', (cond, expected) => {
    expect(evaluate(cond as never, ctx)).toBe(expected);
  });

  it('combines all and any, nested', () => {
    expect(evaluate({ all: [{ field: 'a', op: 'eq', value: 'x' }, { any: [{ field: 'n', op: 'gt', value: 10 }, { field: 'yes', op: 'eq', value: true }] }] }, ctx)).toBe(true);
    expect(evaluate({ any: [] }, ctx)).toBe(false);
    expect(evaluate({ all: [] }, ctx)).toBe(true);
  });
});

describe('steps and paths', () => {
  it('uses explicit steps, one step for single layout, and one field per step otherwise', () => {
    expect(stepsFor(catering).map((s) => s.id)).toEqual(['who', 'what', 'more']);
    expect(stepsFor({ ...catering, layout: 'single' })).toEqual([{ id: 'all', fields: ['name', 'email', 'topic', 'guests', 'details'] }]);
    const { steps: _s, ...noSteps } = catering;
    expect(stepsFor(noSteps).map((s) => s.id)).toEqual(['name', 'email', 'topic', 'guests', 'details']);
  });

  it('follows jump rules to an ending, otherwise continues', () => {
    expect(nextStep(catering, 'what', { topic: 'other' })).toEqual({ type: 'end', ending: 'end-general' });
    expect(nextStep(catering, 'what', { topic: 'catering', guests: 20 })).toEqual({ type: 'step', id: 'more' });
    expect(nextStep(catering, 'more', {})).toEqual({ type: 'end' });
    expect(pathFor(catering, { topic: 'other' })).toEqual({ steps: ['who', 'what'], ending: 'end-general' });
    expect(pathFor(catering, { topic: 'catering' })).toEqual({ steps: ['who', 'what', 'more'] });
  });

  it('skips steps whose fields are all hidden', () => {
    const def: FormDefinition = {
      fields: [
        { key: 'a', type: 'yes_no', label: 'A' },
        { key: 'b', type: 'short_text', label: 'B', show_if: { all: [{ field: 'a', op: 'eq', value: true }] } },
        { key: 'c', type: 'short_text', label: 'C' },
      ],
    };
    expect(pathFor(def, { a: false }).steps).toEqual(['a', 'c']);
    expect(nextStep(def, 'a', { a: false })).toEqual({ type: 'step', id: 'c' });
  });

  it('never repeats a step when a jump loops back', () => {
    const def: FormDefinition = {
      fields: [{ key: 'a', type: 'short_text', label: 'A' }, { key: 'b', type: 'short_text', label: 'B' }],
      steps: [{ id: 's1', fields: ['a'] }, { id: 's2', fields: ['b'], next: [{ when: { all: [] }, goto: 's1' }] }],
    };
    expect(pathFor(def, {}).steps).toEqual(['s1', 's2']);
  });
});

describe('visibility and cleaning', () => {
  it('drops answers to hidden, unknown and display-only fields, and fields off the path', () => {
    const answers = { name: ' Ada ', email: 'ada@example.com', topic: 'other', guests: 40, details: 'x', extra: 'y' };
    expect(visibleFields(catering, answers).map((f) => f.key)).toEqual(['name', 'email', 'topic', 'utm_source']);
    expect(cleanAnswers(catering, answers)).toEqual({ name: 'Ada', email: 'ada@example.com', topic: 'other' });
  });

  it('cascades: a field shown by a hidden field is hidden too', () => {
    const def: FormDefinition = {
      layout: 'single',
      fields: [
        { key: 'a', type: 'yes_no', label: 'A' },
        { key: 'b', type: 'short_text', label: 'B', show_if: { all: [{ field: 'a', op: 'eq', value: true }] } },
        { key: 'c', type: 'short_text', label: 'C', show_if: { all: [{ field: 'b', op: 'not_empty' }] } },
      ],
    };
    expect(visibleFields(def, { a: false, b: 'stale', c: 'x' }).map((f) => f.key)).toEqual(['a']);
  });

  it('coerces types and fills hidden fields from the hidden map or default', () => {
    const def: FormDefinition = {
      layout: 'single',
      fields: [
        { key: 'n', type: 'number', label: 'N' },
        { key: 'r', type: 'rating', label: 'R' },
        { key: 'ok', type: 'yes_no', label: 'OK' },
        { key: 'c', type: 'consent', label: 'C' },
        { key: 'm', type: 'multi_choice', label: 'M', options: [{ value: 'a', label: 'A' }, { value: 'b', label: 'B' }] },
        { key: 'src', type: 'hidden', source: 'query' },
        { key: 'plan', type: 'hidden', default: 'free' },
        { key: 'blank', type: 'short_text', label: 'Blank' },
      ],
    };
    expect(cleanAnswers(def, { n: '42.5', r: '4', ok: 'yes', c: 'true', m: 'a', blank: '   ' }, { src: 'newsletter' })).toEqual({
      n: 42.5, r: 4, ok: true, c: true, m: ['a'], src: 'newsletter', plan: 'free',
    });
  });
});

describe('validateAnswers', () => {
  const good = { name: 'Ada', email: 'ada@example.com', topic: 'catering', guests: 20 };

  it('accepts a complete submission and returns cleaned answers', () => {
    const r = validateAnswers(catering, good);
    expect(r.ok).toBe(true);
    expect(r.answers).toEqual(good);
  });

  it('requires visible required fields only', () => {
    expect(validateAnswers(catering, { ...good, topic: 'other', guests: undefined }).ok).toBe(true);
    const r = validateAnswers(catering, { name: '', email: 'ada@example.com', topic: 'catering' });
    expect(r.ok).toBe(false);
    expect(Object.keys(r.errors).sort()).toEqual(['guests', 'name']);
  });

  it('checks formats, ranges, options and patterns', () => {
    const def: FormDefinition = {
      layout: 'single',
      fields: [
        { key: 'email', type: 'email', label: 'E' },
        { key: 'url', type: 'url', label: 'U' },
        { key: 'phone', type: 'phone', label: 'P' },
        { key: 'n', type: 'number', label: 'N', validation: { min: 1, max: 10 } },
        { key: 't', type: 'short_text', label: 'T', validation: { min_length: 3, pattern: '^[A-Z]+$' } },
        { key: 'pick', type: 'dropdown', label: 'D', options: [{ value: 'a', label: 'A' }] },
        { key: 'm', type: 'multi_choice', label: 'M', options: [{ value: 'a', label: 'A' }, { value: 'b', label: 'B' }], validation: { max_choices: 1 } },
        { key: 'nps', type: 'nps', label: 'NPS' },
        { key: 'r', type: 'rating', label: 'R', max: 5 },
        { key: 'd', type: 'date', label: 'D' },
        { key: 'tm', type: 'time', label: 'T' },
        { key: 'c', type: 'consent', label: 'C', required: true },
      ],
    };
    const r = validateAnswers(def, {
      email: 'nope', url: 'javascript:alert(1)', phone: 'call me', n: 11, t: 'ab', pick: 'z', m: ['a', 'b'], nps: 11, r: 0, d: '2026-02-30', tm: '25:00', c: false,
    });
    expect(Object.keys(r.errors).sort()).toEqual(['c', 'd', 'email', 'm', 'n', 'nps', 'phone', 'pick', 'r', 't', 'tm', 'url'].sort());
    // Say what to do, not just that something is wrong
    expect(r.errors.c).toBe('Tick the box to continue');
    const ok = validateAnswers(def, {
      email: 'a@b.co', url: 'https://x.test', phone: '+1 (240) 555-0100', n: 10, t: 'ABC', pick: 'a', m: ['b'], nps: 0, r: 5, d: '2026-02-28', tm: '09:30', c: true,
    });
    expect(ok.errors).toEqual({});
  });

  it('limits text length by default', () => {
    const def: FormDefinition = { layout: 'single', fields: [{ key: 's', type: 'short_text', label: 'S' }] };
    expect(validateAnswers(def, { s: 'x'.repeat(501) }).ok).toBe(false);
  });
});

describe('score and endings', () => {
  it('sums option scores and numeric fields marked as score', () => {
    const def: FormDefinition = {
      layout: 'single',
      fields: [
        { key: 'a', type: 'single_choice', label: 'A', options: [{ value: 'x', label: 'X', score: 3 }] },
        { key: 'b', type: 'multi_choice', label: 'B', options: [{ value: 'p', label: 'P', score: 2 }, { value: 'q', label: 'Q', score: 5 }] },
        { key: 'c', type: 'rating', label: 'C', score: 'value' },
      ],
    };
    expect(score(def, { a: 'x', b: ['p', 'q'], c: '4' })).toBe(14);
  });

  it('picks the jump ending, then the first matching conditional ending, then a catch-all', () => {
    expect(endingFor(catering, { topic: 'other' })?.id).toBe('end-general');
    expect(endingFor(catering, { topic: 'catering', guests: 3 })?.id).toBe('end-catering');
    const { endings: _e, ...none } = catering;
    expect(endingFor(none, {})).toEqual({ id: 'default', title: 'Thank you', message: 'Your response has been received.' });
  });

  it('can branch endings on score', () => {
    const def: FormDefinition = {
      layout: 'single',
      fields: [{ key: 'nps', type: 'nps', label: 'NPS', score: 'value' }],
      endings: [
        { id: 'promoter', when: { all: [{ field: '$score', op: 'gte', value: 9 }] } },
        { id: 'other' },
      ],
    };
    expect(endingFor(def, { nps: 10 })?.id).toBe('promoter');
    expect(endingFor(def, { nps: 3 })?.id).toBe('other');
  });
});

describe('validateDefinition', () => {
  it('accepts a good definition', () => {
    expect(validateDefinition(catering)).toEqual({ ok: true, errors: [] });
  });

  it('reports structural problems', () => {
    const bad = {
      fields: [
        { key: 'Name', type: 'short_text', label: 'N' },
        { key: 'a', type: 'nope', label: 'A' },
        { key: 'a', type: 'short_text', label: 'dup' },
        { key: 'c', type: 'single_choice', label: 'C' },
        { key: 'd', type: 'short_text', label: 'D', show_if: { all: [{ field: 'ghost', op: 'eq', value: 1 }] } },
        { key: 'e', type: 'short_text', label: 'E', show_if: { all: [{ field: 'd', op: 'like', value: 1 }] } },
        { key: 'f', type: 'short_text', label: 'F', validation: { pattern: '(' } },
      ],
      steps: [
        { id: 's1', fields: ['d', 'missing'] },
        { id: 's2', fields: ['d'], next: [{ when: { all: [] }, goto: 'nowhere' }] },
        { id: 's3', fields: ['e'], next: [{ when: { all: [] }, goto: 's1' }] },
      ],
      endings: [{ id: 'x', redirect_url: 'javascript:alert(1)' }],
    } as unknown as FormDefinition;
    const r = validateDefinition(bad);
    expect(r.ok).toBe(false);
    const text = r.errors.join('\n');
    for (const fragment of [
      'Name: key must', 'unknown type "nope"', 'duplicate key "a"', 'c: choices need options', 'unknown field "ghost"',
      'unknown operator "like"', 'f: invalid pattern', 'missing" is not a field', 'd" is on more than one step',
      'goto "nowhere"', 'backwards to "s1"', 'redirect_url',
    ]) {
      expect(text).toContain(fragment);
    }
  });

  it('limits condition depth', () => {
    const deep = { all: [{ all: [{ all: [{ all: [{ all: [{ field: 'a', op: 'empty' }] }] }] }] }] };
    const r = validateDefinition({ layout: 'single', fields: [{ key: 'a', type: 'short_text', label: 'A' }, { key: 'b', type: 'short_text', label: 'B', show_if: deep as never }] });
    expect(r.errors.join()).toContain('nested deeper than 4');
  });
});
