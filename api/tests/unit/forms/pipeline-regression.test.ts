/**
 * Spec 066 regression: every form that exists today (the sample sets' form packs and the built-in templates)
 * still saves, and its pipeline renders exactly the text it rendered before variables were added.
 */
import { describe, it, expect, vi } from 'vitest';
import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { renderTemplate, resolveText, type FormDefinition } from '@loomwork-cms/forms';
import { validatePipeline, executePipeline, effectivePipeline, type PipelineStep, type PipelineDeps, type WorkItem } from '../../../src/modules/forms/pipeline.js';
import { FORM_TEMPLATES } from '../../../src/modules/forms/templates.js';
import { settingsOf } from '../../../src/modules/forms/settings.js';

const SAMPLES = join(__dirname, '../../../../samples');
interface Pack { name: string; definition: FormDefinition; settings: unknown }

const packs: Pack[] = [
  ...readdirSync(SAMPLES)
    .map((set) => join(SAMPLES, set, 'content', 'forms'))
    .filter((dir) => existsSync(dir))
    .flatMap((dir) => readdirSync(dir).filter((f) => f.endsWith('.json')).map((f) => {
      const pack = JSON.parse(readFileSync(join(dir, f), 'utf8')) as { form?: Pack; definition?: FormDefinition; settings?: unknown };
      const form = pack.form ?? (pack as unknown as Pack);
      return { name: `${dir.split('/').slice(-3, -2)[0]}/${f}`, definition: form.definition, settings: form.settings ?? {} };
    })),
  ...FORM_TEMPLATES.map((t) => ({ name: `template/${t.key}`, definition: t.definition as unknown as FormDefinition, settings: t.settings ?? {} })),
];

/** A plausible answer for every field, including text that would trip a careless renderer. */
function answersFor(def: FormDefinition, who = 'ada'): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const f of def.fields) {
    const first = f.options?.[0]?.value;
    out[f.key] =
      f.type === 'email' ? `${who}@example.com`
      : f.type === 'number' || f.type === 'rating' || f.type === 'scale' ? 4
      : f.type === 'checkbox' ? true
      : f.type === 'multiple_choice' ? (first ? [first] : [])
      : first !== undefined ? first
      : f.type === 'date' ? '2027-01-05'
      : f.type === 'name' ? { first: 'Ada', last: 'Lovelace' }
      : f.type === 'address' ? { line1: '1 Main St', city: 'Leeds' }
      : f.type === 'long_text' ? 'First line\nSecond line with {braces} and "quotes"'
      : 'Ada {name} & Co';
  }
  return out;
}

describe('existing forms', () => {
  it('finds the sample packs and the templates', () => {
    expect(packs.length).toBeGreaterThan(12);
    expect(packs.every((p) => Array.isArray(p.definition?.fields))).toBe(true);
  });

  it.each(packs.map((p) => [p.name, p] as const))('%s: its pipeline is still valid and renders what it rendered', async (_name, pack) => {
    const settings = settingsOf(pack.settings);
    const steps = effectivePipeline(settings, 'inbox@example.com') as PipelineStep[];
    expect(validatePipeline((settings.pipeline?.steps ?? []) as unknown as PipelineStep[], pack.definition)).toEqual([]);

    // One respondent per pack: auto-replies are limited per address
    const answers = answersFor(pack.definition, `r${packs.indexOf(pack)}`);
    const emails: Array<{ to: string[]; subject: string; text: string }> = [];
    const deps: PipelineDeps = {
      now: () => new Date('2026-12-18T12:00:00Z'),
      sendEmail: vi.fn(async (m) => void emails.push(m)),
      postWebhook: async () => ({ status: 200 }),
      sleep: async () => {},
      roundRobinIndex: async () => 0,
      defaultTo: ['inbox@example.com'],
    };
    const item: WorkItem = {
      id: 'sub1', formId: 'f1', formName: 'The form', formKey: 'the-form', createdAt: '2026-12-18T11:00:00.000Z', answers, hidden: { utm_source: 'ads' }, score: 3, meta: {},
      status: 'new', disposition: null, assignee: null, tags: [], dueAt: null, respondentEmail: 'ada@example.com',
    };
    const result = await executePipeline(steps, pack.definition, item, deps);
    expect(result.events.filter((e) => e.type === 'step_failed')).toEqual([]);

    // Every notify step: the subject and body are what the old renderer produced
    const old = { answers, hidden: { utm_source: 'ads' }, score: 3, formName: 'The form' };
    const notifies = steps.filter((s) => s.type === 'notify' && result.path.includes(s.id));
    for (const [i, s] of notifies.entries()) {
      const c = (s.config ?? {}) as { subject?: string; body?: string };
      const sent = emails.filter((e) => !e.subject.includes('Review needed'))[i];
      if (!sent) continue;
      expect(sent.subject).toBe(renderTemplate(c.subject ?? '[{form_name}] New response', pack.definition, old, { singleLine: true }).slice(0, 250));
      expect(sent.text).toBe(renderTemplate(c.body ?? '{all_fields}', pack.definition, old));
    }
  });

  it('the new renderer and the old agree on every template text the packs contain', () => {
    const strings = (v: unknown): string[] => (typeof v === 'string' ? [v] : Array.isArray(v) ? v.flatMap(strings) : v && typeof v === 'object' ? Object.values(v).flatMap(strings) : []);
    let compared = 0;
    for (const pack of packs) {
      const answers = answersFor(pack.definition);
      const ctx = { def: pack.definition, answers, hidden: { utm_source: 'ads' }, score: 3, form: { name: 'The form' } };
      for (const t of strings(pack.settings).filter((x) => x.includes('{'))) {
        expect(resolveText(t, ctx), `${pack.name}: ${t.slice(0, 60)}`).toBe(renderTemplate(t, pack.definition, { answers, hidden: { utm_source: 'ads' }, score: 3, formName: 'The form' }));
        compared++;
      }
    }
    expect(compared).toBeGreaterThan(5);
  });
});
