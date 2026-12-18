/** Spec 053: report numbers and the built-in templates. */
import { describe, it, expect } from 'vitest';
import { validateDefinition, type FormDefinition } from '@loomwork-cms/forms';
import { buildReport } from '../../../src/modules/forms/report.js';
import { FORM_TEMPLATES, templateByKey } from '../../../src/modules/forms/templates.js';
import { parseSettings } from '../../../src/modules/forms/settings.js';
import { validatePipeline, type PipelineStep } from '../../../src/modules/forms/pipeline.js';

const def: FormDefinition = {
  fields: [
    { key: 'topic', type: 'single_choice', label: 'Topic', options: [{ value: 'a', label: 'A' }, { value: 'b', label: 'B' }] },
    { key: 'extras', type: 'multi_choice', label: 'Extras', options: [{ value: 'x', label: 'X' }, { value: 'y', label: 'Y' }] },
    { key: 'guests', type: 'number', label: 'Guests' },
    { key: 'nps', type: 'nps', label: 'Recommend?' },
    { key: 'comment', type: 'long_text', label: 'Comment' },
    { key: 'email', type: 'email', label: 'Email' },
    { key: 'note', type: 'statement', text: 'Hi' },
  ],
};

const row = (day: string, answers: Record<string, unknown>, over: Partial<{ status: string; disposition: string | null; spam: boolean; partial: boolean }> = {}) => ({
  createdAt: new Date(`${day}T10:00:00Z`),
  status: 'new',
  disposition: null,
  spam: false,
  partial: false,
  answers,
  ...over,
});

describe('buildReport', () => {
  const rows = [
    row('2026-03-01', { topic: 'a', extras: ['x', 'y'], guests: 10, nps: 10, comment: 'Great', email: 'a@x.example' }, { status: 'done', disposition: 'qualified' }),
    row('2026-03-01', { topic: 'b', extras: ['x'], guests: 20, nps: 9, comment: 'Nice' }),
    row('2026-03-03', { topic: 'a', guests: 60, nps: 3 }, { status: 'done', disposition: 'resolved' }),
    row('2026-03-03', { topic: 'a', guests: 30, nps: 7, comment: 'Later' }),
    row('2026-03-02', { topic: 'b' }, { spam: true }),
    row('2026-03-02', { topic: 'a' }, { partial: true }),
  ];
  const stats = [
    { day: new Date('2026-03-01T00:00:00Z'), views: 20, starts: 10, submissions: 2 },
    { day: new Date('2026-03-03T00:00:00Z'), views: 10, starts: 5, submissions: 2 },
  ];
  const r = buildReport(def, rows, stats, { from: new Date('2026-03-01T00:00:00Z'), to: new Date('2026-03-03T23:59:59Z') });

  it('totals by status and disposition, without spam and partial entries', () => {
    expect(r.totals).toEqual({ submissions: 4, spam: 1, partial: 1, by_status: { done: 2, new: 2 }, by_disposition: { qualified: 1, resolved: 1, none: 2 } });
  });

  it('has a daily series for every day in the range', () => {
    expect(r.daily).toEqual([
      { day: '2026-03-01', submissions: 2, views: 20, starts: 10 },
      { day: '2026-03-02', submissions: 0, views: 0, starts: 0 },
      { day: '2026-03-03', submissions: 2, views: 10, starts: 5 },
    ]);
  });

  it('has the funnel and completion rate', () => {
    expect(r.funnel).toEqual({ views: 30, starts: 15, submissions: 4, start_rate: 0.5, completion_rate: 0.2667 });
    expect(r).toMatchObject({ views: 30, starts: 15, completion_rate: 0.2667 });
  });

  it('summarizes each input field', () => {
    const f = Object.fromEntries(r.fields.map((x) => [x.key, x]));
    expect(Object.keys(f)).toEqual(['topic', 'extras', 'guests', 'nps', 'comment', 'email']);
    expect(f.topic).toMatchObject({ answered: 4, choices: [{ value: 'a', label: 'A', count: 3 }, { value: 'b', label: 'B', count: 1 }] });
    expect(f.extras!.choices).toEqual([{ value: 'x', label: 'X', count: 2 }, { value: 'y', label: 'Y', count: 1 }]);
    expect(f.guests).toMatchObject({ answered: 4, numeric: { average: 30, median: 25, min: 10, max: 60 } });
    expect(f.guests!.numeric!.distribution.reduce((n, b) => n + b.count, 0)).toBe(4);
    expect(f.nps).toMatchObject({ nps: { score: 25, promoters: 2, passives: 1, detractors: 1 } });
    expect(f.nps!.numeric!.distribution).toHaveLength(11);
    expect(f.comment!.recent).toEqual([
      { value: 'Later', at: '2026-03-03T10:00:00.000Z' },
      { value: 'Nice', at: '2026-03-01T10:00:00.000Z' },
      { value: 'Great', at: '2026-03-01T10:00:00.000Z' },
    ]);
    expect(f.email).toEqual({ key: 'email', label: 'Email', type: 'email', answered: 1 });
  });
});

describe('templates', () => {
  it('has the nine built-in templates, each valid', () => {
    expect(FORM_TEMPLATES.map((t) => t.key)).toEqual([
      'contact',
      'quote-request',
      'event-inquiry',
      'event-registration',
      'newsletter',
      'nps-survey',
      'customer-feedback',
      'job-application',
      'support-request',
    ]);
    for (const t of FORM_TEMPLATES) {
      expect(validateDefinition(t.definition).errors, t.key).toEqual([]);
      expect(parseSettings(t.settings).success, t.key).toBe(true);
      expect(validatePipeline((t.settings.pipeline?.steps ?? []) as unknown as PipelineStep[], t.definition), t.key).toEqual([]);
      expect(t.name && t.description).toBeTruthy();
    }
    expect(templateByKey('job-application')!.definition.fields.some((f) => f.type === 'file')).toBe(true);
    expect(templateByKey('support-request')!.settings.pipeline!.steps.some((s) => s.type === 'branch')).toBe(true);
    expect(templateByKey('nope')).toBeUndefined();
  });
});
