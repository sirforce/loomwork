/** Structural checks for a form definition (spec 053). Returns every problem, as readable messages. */
import { formulaRefs, parseFormula, FORMULA_MAX } from './formula.js';
import { endingBodyProblems, endingButtonProblems, endingPageProblems } from './ending.js';
import { isSafeAuthorPattern, PIPELINE_VARIABLE } from './engine.js';
import { DISPLAY_TYPES, INPUT_TYPES, OPERATORS, type Condition, type FormDefinition } from './types.js';

const TYPES = new Set<string>([...INPUT_TYPES, ...DISPLAY_TYPES]);
const OPS = new Set<string>(OPERATORS);
const CHOICE = new Set(['single_choice', 'multi_choice', 'dropdown']);
const KEY = /^[a-z][a-z0-9_]{0,39}$/;
const ID = /^[a-z0-9][a-z0-9_-]{0,39}$/i;
export const LIMITS = { fields: 200, steps: 50, endings: 20, options: 200, depth: 4, formula: FORMULA_MAX };
/** Check one condition against the given field keys (used for pipeline conditions too). */
export function validateCondition(c: Condition, keys: Set<string>, where = 'condition', options: { pipeline?: boolean } = {}): string[] {
  const errors: string[] = [];
  const walk = (x: Condition, depth: number) => {
    if (depth > LIMITS.depth) return void errors.push(`${where}: conditions nested deeper than ${LIMITS.depth}`);
    if (x && typeof x === 'object' && ('all' in x || 'any' in x)) {
      const items = 'all' in x ? x.all : x.any;
      if (!Array.isArray(items)) return void errors.push(`${where}: all/any must be a list`);
      return items.forEach((y) => walk(y, depth + 1));
    }
    const leaf = x as { field?: string; op?: string };
    if (!leaf?.field || !(keys.has(leaf.field) || leaf.field === '$score' || /^\$(hidden|meta)\.[a-z0-9_]+$/i.test(leaf.field) || (options.pipeline && PIPELINE_VARIABLE.test(leaf.field)))) {
      errors.push(`${where}: unknown field "${String(leaf?.field)}" in a condition`);
    }
    if (!OPS.has(String(leaf?.op))) errors.push(`${where}: unknown operator "${String(leaf?.op)}"`);
  };
  walk(c, 1);
  return errors;
}

export function validateDefinition(def: FormDefinition): { ok: boolean; errors: string[] } {
  const errors: string[] = [];
  if (!def || !Array.isArray(def.fields)) return { ok: false, errors: ['fields must be a list'] };
  if (def.layout !== undefined && def.layout !== 'single' && def.layout !== 'steps') errors.push('layout must be "single" or "steps"');
  if (def.fields.length > LIMITS.fields) errors.push(`at most ${LIMITS.fields} fields`);

  const keys = new Set<string>();
  for (const f of def.fields) {
    const k = f?.key ?? '(no key)';
    if (!KEY.test(String(f?.key))) errors.push(`${k}: key must start with a lowercase letter and use a-z, 0-9 and _ (40 max)`);
    if (keys.has(k)) errors.push(`duplicate key "${k}"`);
    keys.add(k);
    if (!TYPES.has(f?.type)) errors.push(`${k}: unknown type "${String(f?.type)}"`);
  }

  const checkCondition = (c: Condition, where: string) => {
    errors.push(...validateCondition(c, keys, where));
  };

  for (const f of def.fields) {
    const k = f.key;
    if (CHOICE.has(f.type)) {
      if (!f.options?.length) errors.push(`${k}: choices need options`);
      else {
        if (f.options.length > LIMITS.options) errors.push(`${k}: at most ${LIMITS.options} options`);
        const values = new Set<string>();
        for (const o of f.options) {
          if (typeof o?.value !== 'string' || !o.value) errors.push(`${k}: every option needs a value`);
          else if (values.has(o.value)) errors.push(`${k}: duplicate option "${o.value}"`);
          else values.add(o.value);
        }
      }
    }
    if (f.validation?.pattern !== undefined) {
      if (!isSafeAuthorPattern(f.validation.pattern)) {
        errors.push(
          f.validation.pattern.length > 200 || (() => { try { new RegExp(f.validation.pattern); return false; } catch { return true; } })()
            ? `${k}: invalid pattern`
            : `${k}: unsafe pattern (nested quantifiers are not allowed)`
        );
      }
    }
    if (f.type === 'calculation') {
      if (!f.formula) errors.push(`${k}: calculation needs a formula`);
      else if (f.formula.length > LIMITS.formula) errors.push(`${k}: formula must be at most ${LIMITS.formula} characters`);
      else {
        try {
          parseFormula(f.formula);
          for (const ref of formulaRefs(f.formula)) if (!keys.has(ref)) errors.push(`${k}: formula refers to unknown field "${ref}"`);
        } catch (e) {
          errors.push(`${k}: invalid formula (${(e as Error).message})`);
        }
      }
    }
    if (f.show_if) checkCondition(f.show_if, k);
  }

  const steps = def.steps ?? [];
  const endings = def.endings ?? [];
  if (steps.length > LIMITS.steps) errors.push(`at most ${LIMITS.steps} steps`);
  if (endings.length > LIMITS.endings) errors.push(`at most ${LIMITS.endings} endings`);
  const ids = new Set<string>();
  for (const s of [...steps, ...endings]) {
    if (!ID.test(String(s?.id))) errors.push(`step or ending id "${String(s?.id)}" must be letters, digits, - or _`);
    if (ids.has(s.id)) errors.push(`duplicate step or ending id "${s.id}"`);
    ids.add(s.id);
  }
  const placed = new Set<string>();
  steps.forEach((s, i) => {
    for (const key of s.fields ?? []) {
      if (!keys.has(key)) errors.push(`step ${s.id}: "${key}" is not a field`);
      else if (placed.has(key)) errors.push(`field "${key}" is on more than one step`);
      placed.add(key);
    }
    for (const rule of s.next ?? []) {
      checkCondition(rule.when, `step ${s.id}`);
      const j = steps.findIndex((x) => x.id === rule.goto);
      if (j < 0 && !endings.some((e) => e.id === rule.goto)) errors.push(`step ${s.id}: goto "${rule.goto}" is not a step or ending`);
      else if (j >= 0 && j <= i) errors.push(`step ${s.id}: jumps backwards to "${rule.goto}" (only forward jumps are allowed)`);
    }
  });
  for (const e of endings) {
    if (e.when) checkCondition(e.when, `ending ${e.id}`);
    if (e.redirect_url !== undefined && !/^https?:\/\/[^\s]+$/i.test(e.redirect_url)) errors.push(`ending ${e.id}: redirect_url must be an http(s) URL`);
    if (e.body !== undefined) for (const p of endingBodyProblems(e.body)) errors.push(`ending ${e.id}: body: ${p}`);
    if (e.button !== undefined) for (const p of endingButtonProblems(e.button)) errors.push(`ending ${e.id}: ${p}`);
    if (e.page !== undefined) {
      for (const p of endingPageProblems(e.page)) errors.push(`ending ${e.id}: ${p}`);
      if (e.redirect_url !== undefined) errors.push(`ending ${e.id}: page and redirect_url cannot both be set: an ending goes to a page or to another address`);
    }
  }
  return { ok: errors.length === 0, errors };
}
