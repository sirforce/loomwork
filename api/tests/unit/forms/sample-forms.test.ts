/** Spec 053: the sample sets' forms are valid for the engine, the settings schema and the pipeline rules. */
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { validateDefinition, endingFor, validateAnswers, type FormDefinition } from '@loomwork-cms/forms';
import { parseSettings } from '../../../src/modules/forms/settings.js';
import { validatePipeline, type PipelineStep } from '../../../src/modules/forms/pipeline.js';

const SAMPLES = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../../samples');
const sets = fs.readdirSync(SAMPLES).filter((d) => fs.existsSync(path.join(SAMPLES, d, 'content', 'pack.json')));
/** Real sites (Loomwork's own website) set `"fictional": false` in pack.json and carry no demo notices. */
const fictional = (set: string) =>
  (JSON.parse(fs.readFileSync(path.join(SAMPLES, set, 'content', 'pack.json'), 'utf8')) as { fictional?: boolean }).fictional !== false;

describe('sample forms', () => {
  it('every sample set has a contact form', () => {
    // The five original demos, the DJ and product-launch demos, and Loomwork's own website
    expect(sets.length).toBeGreaterThanOrEqual(8);
    for (const s of sets) expect(fs.existsSync(path.join(SAMPLES, s, 'content', 'forms', 'contact.json')), s).toBe(true);
  });

  for (const s of sets) {
    const dir = path.join(SAMPLES, s, 'content', 'forms');
    for (const file of fs.readdirSync(dir).filter((f) => f.endsWith('.json'))) {
      it(`${s}/${file} is valid`, () => {
        const form = JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8')) as { definition: FormDefinition; settings?: unknown };
        expect(validateDefinition(form.definition).errors).toEqual([]);
        const settings = parseSettings(form.settings ?? {});
        expect(settings.success).toBe(true);
        const steps = ((settings.success && settings.data.pipeline?.steps) || []) as unknown as PipelineStep[];
        expect(validatePipeline(steps, form.definition)).toEqual([]);
        const hasNotice = form.definition.fields.some((f) => f.type === 'statement' && /demo/i.test(f.text ?? ''));
        expect(hasNotice).toBe(fictional(s));
      });
    }
  }

  it('Harbor Table estimates catering and picks the large-party ending', () => {
    const form = JSON.parse(fs.readFileSync(path.join(SAMPLES, 'harbor-table/content/forms/catering-inquiry.json'), 'utf8')) as { definition: FormDefinition };
    const answers = { event_type: 'wedding', event_date: '2027-06-12', guests: '60', per_person: '90', name: 'Ada', email: 'ada@example.com' };
    const r = validateAnswers(form.definition, answers);
    expect(r.errors).toEqual({});
    expect(r.answers.estimate).toBe(5400);
    expect(endingFor(form.definition, answers).id).toBe('large');
  });
});
