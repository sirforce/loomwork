import { describe, it, expect } from 'vitest';
import {
  calculate,
  formulaRefs,
  renderTemplate,
  validateAnswers,
  validatePartialAnswers,
  validateStep,
  cleanAnswers,
  stepsFor,
  validateDefinition,
  isSafeAuthorPattern,
  type FormDefinition,
} from '../src/index.js';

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

describe('security hardening', () => {
  it('rejects emails with query strings, spaces, control characters or more than one @', () => {
    const def: FormDefinition = { layout: 'single', fields: [{ key: 'email', type: 'email', label: 'E' }] };
    for (const email of [
      'a@b.co?bcc=x%40evil.example&body=hi',
      'a@b.co&cc=x',
      'a b@c.co',
      'a@b@c.co',
      'a\u0000@b.co',
      'a@b',
      '@b.co',
      'a@.co',
      'a@b.',
    ]) {
      expect(validateAnswers(def, { email }).errors.email, email).toBe('Please enter a valid email address');
    }
    expect(validateAnswers(def, { email: 'ada+tag@example.com' }).ok).toBe(true);
    expect(validateAnswers(def, { email: 'a@b.co' }).ok).toBe(true);
  });

  it('does not let answers override author-fixed hidden fields; query-sourced ones take the hidden map only', () => {
    const def: FormDefinition = {
      layout: 'single',
      fields: [
        { key: 'fixed', type: 'hidden', default: 'server' },
        { key: 'utm_source', type: 'hidden', source: 'query' },
        { key: 'name', type: 'short_text', label: 'N' },
      ],
    };
    expect(cleanAnswers(def, { fixed: 'attacker', utm_source: 'from-answers', name: 'Ada' }, { utm_source: 'ads', fixed: 'ignored' })).toEqual({
      fixed: 'server',
      utm_source: 'ads',
      name: 'Ada',
    });
  });

  it('rejects nested-quantifier patterns and overlong formulas when the definition is saved', () => {
    expect(isSafeAuthorPattern('^[A-Z0-9-]{3,12}$')).toBe(true);
    expect(isSafeAuthorPattern('^(a+)+$')).toBe(false);
    const nested = validateDefinition({
      layout: 'single',
      fields: [{ key: 'code', type: 'short_text', label: 'Code', validation: { pattern: '^(a+)+$' } }],
    });
    expect(nested.errors.join()).toMatch(/unsafe pattern|nested quantifier/i);
    const long = validateDefinition({
      layout: 'single',
      fields: [{ key: 't', type: 'calculation', formula: '{a} + '.repeat(200) + '1' }],
    });
    expect(long.errors.join()).toMatch(/formula/i);
  });

  it('rejects non-finite numbers and bounds name/address parts', () => {
    const def: FormDefinition = {
      layout: 'single',
      fields: [
        { key: 'n', type: 'number', label: 'N' },
        { key: 'who', type: 'name', label: 'Name' },
      ],
    };
    expect(validateAnswers(def, { n: '1e999' }).errors.n).toMatch(/number/i);
    expect(validateAnswers(def, { who: { first: 'x'.repeat(300), last: 'L' } }).errors.who).toMatch(/at most|characters/i);
  });

  it('skips required checks for partial validation but still type-checks present values', () => {
    const def: FormDefinition = {
      layout: 'single',
      fields: [
        { key: 'name', type: 'short_text', label: 'Name', required: true },
        { key: 'email', type: 'email', label: 'Email', required: true },
        { key: 'rating', type: 'rating', label: 'R', max: 5 },
        { key: 'site', type: 'url', label: 'URL' },
      ],
    };
    const empty = validatePartialAnswers(def, {});
    expect(empty.ok).toBe(true);
    expect(empty.answers).toEqual({});
    const bad = validatePartialAnswers(def, { email: 'nope', rating: 500000000, site: 'javascript:alert(1)' });
    expect(bad.ok).toBe(false);
    expect(Object.keys(bad.errors).sort()).toEqual(['email', 'rating', 'site']);
  });

  it('does not resolve inherited Object names as formula functions, and ignores __proto__ hidden keys', () => {
    expect(calculate('constructor(1)', {})).toBeUndefined();
    const def: FormDefinition = { layout: 'single', fields: [{ key: 'n', type: 'short_text', label: 'N' }] };
    const hidden = Object.create(null) as Record<string, string>;
    (hidden as Record<string, string>).__proto__ = 'x';
    expect(renderTemplate('{hidden.__proto__} ok', def, { answers: {}, hidden: { __proto__: 'bad' } as never })).toBe(' ok');
  });

  it('excludes admin-only fields from {all_fields}', () => {
    const def: FormDefinition = {
      layout: 'single',
      fields: [
        { key: 'name', type: 'short_text', label: 'Name' },
        { key: 'note', type: 'long_text', label: 'Internal', admin_only: true },
      ],
    };
    expect(renderTemplate('{all_fields}', def, { answers: { name: 'Ada', note: 'secret' } })).toBe('Name: Ada');
  });
});

describe('a file answer as text (spec 082)', () => {
  const def = { fields: [{ key: 'cv', type: 'file', label: 'CV' }] } as unknown as FormDefinition;
  const text = (cv: unknown) => renderTemplate('{cv} | {all_fields}', def, { answers: { cv } });

  it('is the name of the file, never its storage address', () => {
    const url = 'https://media.example/o/form-uploads/f/0f8fad5b-d9cb-469f-a165-70867728950e/cv.pdf';
    expect(text({ id: '0f8fad5b-d9cb-469f-a165-70867728950e', name: 'cv.pdf', size: 9, type: 'application/pdf', url })).toBe('cv.pdf | CV: cv.pdf');
    expect(text({ id: 'x', url })).toBe('file | CV: file');
    expect(text({ id: 'x', url })).not.toContain('media.example');
  });

  it('says when the file expired or is no longer in storage', () => {
    expect(text({ id: 'x', name: 'cv.pdf', size: 9, type: 'application/pdf', expired: true })).toBe('cv.pdf (expired) | CV: cv.pdf (expired)');
    expect(text({ id: 'x', name: 'cv.pdf', missing: true })).toBe('cv.pdf (no longer in storage) | CV: cv.pdf (no longer in storage)');
  });
});
