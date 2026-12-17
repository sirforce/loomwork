import { describe, it, expect } from 'vitest';
import { calculate, formulaRefs, renderTemplate, validateAnswers, validateStep, cleanAnswers, stepsFor, validateDefinition, type FormDefinition } from '../src/index.js';

describe('calculate', () => {
  it('evaluates arithmetic, precedence, functions and references', () => {
    expect(calculate('{guests} * 45 + {extras}', { guests: 20, extras: '15' })).toBe(915);
    expect(calculate('(1 + 2) * 3 - -1', {})).toBe(10);
    expect(calculate('round({a} / 3, 1)', { a: 10 })).toBe(3.3);
    expect(calculate('max({a}, {b}, 7) + min(1, 2) + abs(-2) + ceil(1.2) + floor(1.8)', { a: 3, b: 9 })).toBe(15);
    expect(calculate('{missing} + 1', {})).toBe(1);
    expect(calculate('{list} * 2', { list: ['a', 'b'] })).toBe(4);
    expect(calculate('10 / 3', {}, 0)).toBe(3);
  });

  it('returns undefined for invalid formulas and non-finite results, never executing code', () => {
    expect(calculate('1 / 0', {})).toBeUndefined();
    expect(calculate('alert(1)', {})).toBeUndefined();
    expect(calculate('1 +', {})).toBeUndefined();
    expect(calculate('process.exit()', {})).toBeUndefined();
    expect(formulaRefs('{a} + {b} * 2')).toEqual(['a', 'b']);
  });

  it('fills calculation fields in cleaned answers', () => {
    const def: FormDefinition = {
      layout: 'single',
      fields: [
        { key: 'guests', type: 'number', label: 'Guests' },
        { key: 'total', type: 'calculation', label: 'Estimate', formula: '{guests} * 45', decimals: 0 },
      ],
    };
    expect(cleanAnswers(def, { guests: '12', total: 1 })).toEqual({ guests: 12, total: 540 });
  });

  it('rejects calculations with unknown references or bad syntax', () => {
    const r = validateDefinition({ layout: 'single', fields: [{ key: 't', type: 'calculation', formula: '{nope} +' }] });
    expect(r.errors.join()).toMatch(/invalid formula|unknown field/);
  });
});

describe('name and address', () => {
  const def: FormDefinition = {
    layout: 'single',
    fields: [
      { key: 'who', type: 'name', label: 'Name', required: true },
      { key: 'where', type: 'address', label: 'Address', required: true, parts: ['line1', 'line2', 'city', 'postal_code'] },
    ],
  };
  it('requires first and last name and every asked address part except line 2', () => {
    const r = validateAnswers(def, { who: { first: 'Ada' }, where: { line1: '1 Main St', city: 'Annapolis' } });
    expect(Object.keys(r.errors).sort()).toEqual(['where', 'who']);
    const ok = validateAnswers(def, { who: { first: 'Ada', last: 'Lovelace', junk: 'x' }, where: { line1: '1 Main St', city: 'Annapolis', postal_code: '21401' } });
    expect(ok.ok).toBe(true);
    expect(ok.answers.who).toEqual({ first: 'Ada', last: 'Lovelace' });
  });
});

describe('renderTemplate', () => {
  const def: FormDefinition = {
    layout: 'single',
    fields: [
      { key: 'who', type: 'name', label: 'Name' },
      { key: 'topic', type: 'single_choice', label: 'Topic', options: [{ value: 'catering', label: 'Catering & events' }] },
      { key: 'msg', type: 'long_text', label: 'Message' },
      { key: 'ok', type: 'yes_no', label: 'Newsletter' },
      { key: 'src', type: 'hidden' },
    ],
  };
  const data = { answers: { who: { first: 'Ada', last: 'L' }, topic: 'catering', msg: '<b>Hi</b>\nthere', ok: true, src: 'ads' }, hidden: { src: 'ads' }, score: 7, formName: 'Inquiry' };

  it('renders values, labels, score, form name and hidden values', () => {
    expect(renderTemplate('[{form_name}] {topic} from {who} ({score}) via {hidden.src}; {topic:label}', def, data)).toBe(
      '[Inquiry] Catering & events from Ada L (7) via ads; Topic'
    );
  });

  it('lists all fields, escapes HTML on request and keeps unknown tags', () => {
    const all = renderTemplate('{all_fields}', def, data);
    expect(all).toBe('Name: Ada L\nTopic: Catering & events\nMessage: <b>Hi</b>\nthere\nNewsletter: Yes');
    expect(renderTemplate('{msg} {nope}', def, data, { escape: 'html' })).toBe('&lt;b&gt;Hi&lt;/b&gt;\nthere {nope}');
    expect(renderTemplate('{msg}', def, data, { singleLine: true })).toBe('<b>Hi</b> there');
  });
});

describe('validateStep and admin-only fields', () => {
  const def: FormDefinition = {
    fields: [
      { key: 'a', type: 'short_text', label: 'A', required: true },
      { key: 'b', type: 'short_text', label: 'B', required: true },
      { key: 'internal', type: 'long_text', label: 'Internal notes', admin_only: true, required: true },
    ],
  };
  it('checks only the fields of the given step', () => {
    expect(validateStep(def, 'a', {})).toEqual({ a: 'This field is required' });
    expect(validateStep(def, 'a', { a: 'x' })).toEqual({});
  });
  it('never asks for or keeps admin-only fields', () => {
    expect(stepsFor(def).map((s) => s.id)).toEqual(['a', 'b']);
    const r = validateAnswers(def, { a: 'x', b: 'y', internal: 'z' });
    expect(r.ok).toBe(true);
    expect(r.answers).toEqual({ a: 'x', b: 'y' });
  });
});

describe('meta conditions', () => {
  it('reads $meta values for pipeline conditions and accepts them in validation', async () => {
    const { evaluate, validateCondition } = await import('../src/index.js');
    expect(evaluate({ field: '$meta.utm_source', op: 'eq', value: 'ads' }, { answers: {}, meta: { utm_source: 'ads' } })).toBe(true);
    expect(validateCondition({ all: [{ field: '$meta.page_url', op: 'contains', value: '/catering' }] }, new Set())).toEqual([]);
    expect(validateCondition({ field: 'x', op: 'eq' }, new Set(['y']))[0]).toContain('unknown field "x"');
  });
});
