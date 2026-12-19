/**
 * The Loomwork form engine (spec 053). Pure functions, no dependencies: the API validates with it, the Admin UI
 * previews with it, and the sites render with it, so a form behaves the same everywhere.
 */
import { calculate } from './formula.js';
import {
  DISPLAY_TYPES,
  type Answers,
  type Condition,
  type Ending,
  type EvalContext,
  type Field,
  type FormDefinition,
  type Hidden,
  type Step,
  type StepResult,
  type ValidationResult,
} from './types.js';

const DISPLAY = new Set<string>(DISPLAY_TYPES);
const CHOICE = new Set(['single_choice', 'multi_choice', 'dropdown']);
const TEXT_LIMIT: Record<string, number> = { short_text: 500, long_text: 10000, email: 320, phone: 40, url: 2000 };
const NAME_PARTS = ['prefix', 'first', 'middle', 'last', 'suffix'];
export const ADDRESS_PARTS = ['line1', 'line2', 'city', 'region', 'postal_code', 'country'];
/** Cap on each name/address part and on visitor-supplied hidden values. */
export const PART_MAX = 200;
export const HIDDEN_MAX = 500;
/** Cap on the string length that an author pattern is tested against (ReDoS bound). */
export const PATTERN_INPUT_MAX = 200;
export const isDisplay = (f: Field) => DISPLAY.has(f.type);
export const isInput = (f: Field) => !DISPLAY.has(f.type);

// =============================================================================
// Conditions
// =============================================================================

/** What a pipeline condition may test beside answers (spec 066). The shape only; whether it exists is checked when the pipeline is saved. */
export const PIPELINE_VARIABLE = /^\$(steps\.[a-z0-9][a-z0-9_-]{0,39}\.output\.[a-z][a-z0-9_]{0,39}|review\.[a-z0-9][a-z0-9_-]{0,39}\.(decision|comment|by)|submission\.status)$/i;

function lookup(field: string, ctx: EvalContext): unknown {
  if (field === '$score') return ctx.score ?? 0;
  if (field.startsWith('$hidden.')) return ctx.hidden?.[field.slice(8)];
  if (field.startsWith('$meta.')) return ctx.meta?.[field.slice(6)];
  if (PIPELINE_VARIABLE.test(field)) return ctx.vars?.(field.slice(1));
  return ctx.answers[field];
}

const isEmpty = (v: unknown): boolean =>
  v === undefined ||
  v === null ||
  (typeof v === 'string' && v.trim() === '') ||
  (Array.isArray(v) && v.length === 0) ||
  (typeof v === 'object' && !Array.isArray(v) && Object.values(v as object).every((x) => isEmpty(x)));

const same = (a: unknown, b: unknown) => (typeof a === 'boolean' || typeof b === 'boolean' ? String(a) === String(b) : String(a) === String(b));
const num = (v: unknown) => (typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN);
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : [v]);

export function evaluate(cond: Condition, ctx: EvalContext): boolean {
  if ('all' in cond) return cond.all.every((c) => evaluate(c, ctx));
  if ('any' in cond) return cond.any.some((c) => evaluate(c, ctx));
  const actual = lookup(cond.field, ctx);
  const expected = cond.value;
  switch (cond.op) {
    case 'eq':
      return Array.isArray(actual) ? actual.some((a) => same(a, expected)) : same(actual, expected);
    case 'neq':
      return !evaluate({ ...cond, op: 'eq' }, ctx);
    case 'in':
      return list(actual).some((a) => list(expected).some((e) => same(a, e)));
    case 'nin':
      return !evaluate({ ...cond, op: 'in' }, ctx);
    case 'gt':
    case 'gte':
    case 'lt':
    case 'lte': {
      const a = num(actual);
      const b = num(expected);
      if (Number.isNaN(a) || Number.isNaN(b)) return false;
      return cond.op === 'gt' ? a > b : cond.op === 'gte' ? a >= b : cond.op === 'lt' ? a < b : a <= b;
    }
    case 'contains':
      if (Array.isArray(actual)) return actual.some((a) => same(a, expected));
      return typeof actual === 'string' && actual.toLowerCase().includes(String(expected ?? '').toLowerCase());
    case 'not_contains':
      return !evaluate({ ...cond, op: 'contains' }, ctx);
    case 'empty':
      return isEmpty(actual);
    case 'not_empty':
      return !isEmpty(actual);
    default:
      return false;
  }
}

// =============================================================================
// Coercion
// =============================================================================

const str = (v: unknown) => (typeof v === 'string' ? v.trim() : typeof v === 'number' || typeof v === 'boolean' ? String(v) : '');
const truthy = (v: unknown) => v === true || (typeof v === 'string' && ['true', 'yes', 'on', '1'].includes(v.trim().toLowerCase())) || v === 1;

function parts(v: unknown, keys: string[]): Record<string, string> | undefined {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return undefined;
  const out: Record<string, string> = {};
  for (const k of keys) {
    const s = str((v as Record<string, unknown>)[k]);
    if (s) out[k] = s;
  }
  return Object.keys(out).length ? out : undefined;
}/** One answer in its canonical type, or undefined when empty. */
export function coerce(field: Field, raw: unknown): unknown {
  if (raw === undefined || raw === null) return undefined;
  switch (field.type) {
    case 'number':
    case 'rating':
    case 'nps':
    case 'scale': {
      const n = num(raw);
      if (Number.isNaN(n)) return typeof raw === 'string' && raw.trim() === '' ? undefined : raw;
      return field.type === 'number' ? n : Math.round(n);
    }
    case 'yes_no':
    case 'consent':
      if (typeof raw === 'string' && raw.trim() === '') return undefined;
      return truthy(raw);
    case 'multi_choice': {
      const values = list(raw).map(str).filter(Boolean);
      return values.length ? values : undefined;
    }
    case 'name':
      return parts(raw, NAME_PARTS);
    case 'address':
      return parts(raw, ADDRESS_PARTS);
    case 'file':
      if (typeof raw === 'string') return raw.trim() || undefined;
      return raw && typeof raw === 'object' && typeof (raw as { id?: unknown }).id === 'string' ? raw : undefined;
    default: {
      const s = str(raw);
      return s === '' ? undefined : s;
    }
  }
}

// =============================================================================
// Steps, paths and visibility
// =============================================================================

export function stepsFor(def: FormDefinition): Step[] {
  const inputs = def.fields.filter((f) => f.type !== 'hidden' && f.type !== 'calculation' && !f.admin_only);
  if (def.layout === 'single') return [{ id: 'all', fields: inputs.map((f) => f.key) }];
  if (def.steps?.length) return def.steps;
  return inputs.map((f) => ({ id: f.key, fields: [f.key] }));
}

/**
 * Fields whose show_if passes, evaluated in definition order against answers of fields already shown, so a
 * field revealed by a now-hidden field is hidden too.
 */
function logicallyVisible(def: FormDefinition, answers: Answers, hidden?: Hidden): Set<string> {
  const shown = new Set<string>();
  const known: Answers = {};
  for (const f of def.fields) {
    if (f.admin_only) continue;
    const ctx: EvalContext = { answers: known, ...(hidden && { hidden }), score: scoreOf(def, known) };
    if (f.show_if && !evaluate(f.show_if, ctx)) continue;
    shown.add(f.key);
    const v = f.type === 'hidden' ? hiddenValue(f, answers, hidden) : coerce(f, answers[f.key]);
    if (v !== undefined) known[f.key] = v;
  }
  return shown;
}

/**
 * Resolve a hidden field. Author-fixed values (no `source: "query"`) always use the field default.
 * Query-sourced values come from the `hidden` map only (never from `answers`), capped at HIDDEN_MAX.
 */
function hiddenValue(f: Field, _answers: Answers, hidden?: Hidden): unknown {
  if (f.source === 'query') {
    const raw = hidden?.[f.key];
    if (typeof raw === 'string' && raw !== '') return coerce(f, raw.slice(0, HIDDEN_MAX));
    return coerce(f, f.default);
  }
  return coerce(f, f.default);
}
const stepHasVisible = (step: Step, shown: Set<string>) => step.fields.some((k) => shown.has(k));

function walk(def: FormDefinition, answers: Answers, hidden: Hidden | undefined, shown: Set<string>): { steps: string[]; ending?: string } {
  const steps = stepsFor(def);
  const index = new Map(steps.map((s, i) => [s.id, i]));
  const endings = new Set((def.endings ?? []).map((e) => e.id));
  const visited: string[] = [];
  const ctx: EvalContext = { answers, ...(hidden && { hidden }), score: scoreOf(def, answers) };
  let i = steps.findIndex((s) => stepHasVisible(s, shown));
  while (i >= 0 && i < steps.length) {
    const step = steps[i]!;
    if (visited.includes(step.id)) break;
    visited.push(step.id);
    const rule = step.next?.find((r) => evaluate(r.when, ctx));
    let target = i + 1;
    if (rule) {
      if (endings.has(rule.goto)) return { steps: visited, ending: rule.goto };
      const j = index.get(rule.goto);
      if (j !== undefined) target = j;
    }
    while (target < steps.length && !stepHasVisible(steps[target]!, shown)) target++;
    i = target;
  }
  return { steps: visited };
}

/** The steps a respondent with these answers goes through, and the ending a jump rule sent them to, if any. */
export function pathFor(def: FormDefinition, answers: Answers, hidden?: Hidden): { steps: string[]; ending?: string } {
  return walk(def, answers, hidden, logicallyVisible(def, answers, hidden));
}

/** Where to go after the given step. */
export function nextStep(def: FormDefinition, currentStepId: string, answers: Answers, hidden?: Hidden): StepResult {
  const steps = stepsFor(def);
  const shown = logicallyVisible(def, answers, hidden);
  const i = steps.findIndex((s) => s.id === currentStepId);
  if (i < 0) return { type: 'end' };
  const ctx: EvalContext = { answers, ...(hidden && { hidden }), score: scoreOf(def, answers) };
  const rule = steps[i]!.next?.find((r) => evaluate(r.when, ctx));
  let target = i + 1;
  if (rule) {
    if ((def.endings ?? []).some((e) => e.id === rule.goto)) return { type: 'end', ending: rule.goto };
    const j = steps.findIndex((s) => s.id === rule.goto);
    if (j >= 0 && j !== i) target = j;
  }
  while (target < steps.length && !stepHasVisible(steps[target]!, shown)) target++;
  return target < steps.length ? { type: 'step', id: steps[target]!.id } : { type: 'end' };
}

/** Fields shown to this respondent: on the path and passing their show_if. Hidden fields always count. */
export function visibleFields(def: FormDefinition, answers: Answers, hidden?: Hidden): Field[] {
  const shown = logicallyVisible(def, answers, hidden);
  const onPath = new Set(walk(def, answers, hidden, shown).steps.flatMap((id) => stepsFor(def).find((s) => s.id === id)?.fields ?? []));
  return def.fields.filter(
    (f) => shown.has(f.key) && (f.type === 'hidden' || f.type === 'calculation' || onPath.has(f.key))
  );
}

/** Answers for visible input fields only, coerced, with hidden and calculated values filled in. */
export function cleanAnswers(def: FormDefinition, answers: Answers, hidden?: Hidden): Answers {
  const out: Answers = {};
  const visible = visibleFields(def, answers, hidden);
  for (const f of visible) {
    if (isDisplay(f) || f.type === 'calculation') continue;
    const v = f.type === 'hidden' ? hiddenValue(f, answers, hidden) : coerce(f, answers[f.key]);
    if (v !== undefined) out[f.key] = v;
  }
  for (const f of visible) {
    if (f.type !== 'calculation' || !f.formula) continue;
    const v = calculate(f.formula, out, f.decimals ?? 2);
    if (v !== undefined) out[f.key] = v;
  }
  return out;
}

// =============================================================================
// Validation
// =============================================================================

/** Local-part @ domain with at least one dot; no spaces, controls, `?`, `&`, or a second `@`. */
const EMAIL =
  /^[a-zA-Z0-9.!#$%'*+/=^_`{|}~-]+@[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)+$/;
const PHONE = /^\+?[0-9 ().-]{6,25}$/;

function validDate(s: string) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!m) return false;
  const d = new Date(Date.UTC(+m[1]!, +m[2]! - 1, +m[3]!));
  return d.getUTCFullYear() === +m[1]! && d.getUTCMonth() === +m[2]! - 1 && d.getUTCDate() === +m[3]!;
}

/**
 * Author patterns that look like nested quantifiers (classic ReDoS shapes) are refused when the form is saved.
 * Safe to call from browsers; the API also runs pattern checks with a timeout.
 */
export function isSafeAuthorPattern(p: string): boolean {
  if (!p || p.length > 200) return false;
  // Groups or classes that themselves contain a quantifier, then another quantifier: (a+)+, ([a-z]*)*, a++
  if (/(\)[+*{?]|\[[^\]]*[+*{][^\]]*\][+*{]|[+*]{2})/.test(p)) return false;
  if (/(\((?:[^()\\]|\\.)*[+*{?](?:[^()\\]|\\.)*\)[+*{?])/.test(p)) return false;
  try {
    new RegExp(p);
    return true;
  } catch {
    return false;
  }
}

function safePattern(p: string): RegExp | null {
  if (!isSafeAuthorPattern(p)) return null;
  try {
    return new RegExp(p);
  } catch {
    return null;
  }
}

export function isValidEmail(s: string): boolean {
  return EMAIL.test(s) && !/[\s\x00-\x1f\x7f?&,;:<>"\\/]/.test(s) && (s.match(/@/g) ?? []).length === 1;
}
function checkField(f: Field, v: unknown, opts: { require?: boolean } = {}): string | null {
  const required = opts.require !== false && f.required === true;
  if (f.type === 'consent') {
    if (required && v !== true) return 'Tick the box to continue';
    return null;
  }
  if (v === undefined) return required ? 'This field is required' : null;
  const val = f.validation ?? {};
  switch (f.type) {
    case 'name': {
      const p = v as Record<string, string>;
      if (required && (!p.first || !p.last)) return 'Please enter a first and last name';
      if (Object.values(p).some((s) => s.length > PART_MAX)) return `Must be at most ${PART_MAX} characters`;
      return null;
    }
    case 'address': {
      const p = v as Record<string, string>;
      const asked = (f.parts ?? ADDRESS_PARTS).filter((k) => k !== 'line2');
      if (required && asked.some((k) => !p[k])) return 'Please complete the address';
      if (Object.values(p).some((s) => s.length > PART_MAX)) return `Must be at most ${PART_MAX} characters`;
      return null;
    }
    case 'file':
      return null;
    case 'number':
    case 'rating':
    case 'nps':
    case 'scale': {
      if (typeof v !== 'number' || !Number.isFinite(v)) return 'Please enter a number';
      const [lo, hi] =
        f.type === 'rating' ? [1, f.max ?? 5] : f.type === 'nps' ? [0, 10] : f.type === 'scale' ? [f.min ?? 1, f.max ?? 10] : [val.min, val.max];
      if (lo !== undefined && v < lo) return `Must be at least ${lo}`;
      if (hi !== undefined && v > hi) return `Must be at most ${hi}`;
      return null;
    }
    case 'yes_no':
      return null;
    case 'single_choice':
    case 'dropdown':
      return (f.options ?? []).some((o) => o.value === v) ? null : 'Please choose one of the options';
    case 'multi_choice': {
      const values = v as string[];
      if (values.some((x) => !(f.options ?? []).some((o) => o.value === x))) return 'Please choose from the options';
      if (val.min_choices !== undefined && values.length < val.min_choices) return `Choose at least ${val.min_choices}`;
      if (val.max_choices !== undefined && values.length > val.max_choices) return `Choose at most ${val.max_choices}`;
      return null;
    }
    case 'date':
      return validDate(String(v)) ? null : 'Please enter a valid date';
    case 'time':
      return /^([01]\d|2[0-3]):[0-5]\d$/.test(String(v)) ? null : 'Please enter a valid time';
    default: {
      const s = String(v);
      if (f.type === 'email' && !isValidEmail(s)) return 'Please enter a valid email address';
      if (f.type === 'url' && !/^https?:\/\/[^\s\x00-\x1f\x7f]+$/i.test(s)) return 'Please enter a web address starting with http:// or https://';
      if (f.type === 'phone' && !PHONE.test(s)) return 'Please enter a valid phone number';
      const max = val.max_length ?? TEXT_LIMIT[f.type] ?? 1000;
      if (s.length > max) return `Must be at most ${max} characters`;
      if (val.min_length !== undefined && s.length < val.min_length) return `Must be at least ${val.min_length} characters`;
      if (val.pattern) {
        const re = safePattern(val.pattern);
        // Bound the subject so a published pattern cannot hang the process on a long visitor string
        if (re && s.length <= PATTERN_INPUT_MAX && !re.test(s)) return 'Please match the requested format';
        if (re && s.length > PATTERN_INPUT_MAX) return 'Please match the requested format';
      }
      return null;
    }
  }
}

/** Validate answers against the definition. Only visible fields are checked; `answers` is the cleaned result. */
export function validateAnswers(def: FormDefinition, answers: Answers, hidden?: Hidden): ValidationResult {
  const visible = visibleFields(def, answers, hidden);
  const errors: Record<string, string> = {};
  for (const f of visible) {
    if (isDisplay(f) || f.type === 'hidden' || f.type === 'calculation') continue;
    const message = checkField(f, coerce(f, answers[f.key]));
    if (message) errors[f.key] = message;
  }
  return { ok: Object.keys(errors).length === 0, errors, answers: cleanAnswers(def, answers, hidden) };
}

/**
 * Type-check present answers without requiring completeness (drafts and partial entries).
 * Empty required fields are fine; wrong types, lengths, options and patterns are not.
 */
export function validatePartialAnswers(def: FormDefinition, answers: Answers, hidden?: Hidden): ValidationResult {
  const visible = visibleFields(def, answers, hidden);
  const errors: Record<string, string> = {};
  for (const f of visible) {
    if (isDisplay(f) || f.type === 'hidden' || f.type === 'calculation') continue;
    const coerced = coerce(f, answers[f.key]);
    if (coerced === undefined) continue;
    const message = checkField(f, coerced, { require: false });
    if (message) errors[f.key] = message;
  }
  // Keep only keys that passed; drop unknown / failing ones from the cleaned result
  const cleaned = cleanAnswers(def, answers, hidden);
  if (Object.keys(errors).length) {
    for (const k of Object.keys(errors)) delete cleaned[k];
  }
  return { ok: Object.keys(errors).length === 0, errors, answers: cleaned };
}
/** Validate only the fields of one step (for step-by-step forms). */
export function validateStep(def: FormDefinition, stepId: string, answers: Answers, hidden?: Hidden): Record<string, string> {
  const step = stepsFor(def).find((s) => s.id === stepId);
  if (!step) return {};
  const shown = new Set(visibleFields(def, answers, hidden).map((f) => f.key));
  const errors: Record<string, string> = {};
  for (const key of step.fields) {
    const f = def.fields.find((x) => x.key === key);
    if (!f || !shown.has(key) || isDisplay(f) || f.type === 'hidden' || f.type === 'calculation') continue;
    const message = checkField(f, coerce(f, answers[key]));
    if (message) errors[key] = message;
  }
  return errors;
}

// =============================================================================
// Score and endings
// =============================================================================

function scoreOf(def: FormDefinition, answers: Answers): number {
  let total = 0;
  for (const f of def.fields) {
    const v = answers[f.key];
    if (v === undefined) continue;
    if (CHOICE.has(f.type)) {
      for (const chosen of list(v)) total += f.options?.find((o) => o.value === String(chosen))?.score ?? 0;
    } else if (f.score === 'value') {
      const n = num(v);
      if (!Number.isNaN(n)) total += n;
    }
  }
  return total;
}

/** Sum of chosen options' scores plus numeric answers marked `score: "value"` (visible answers only). */
export function score(def: FormDefinition, answers: Answers, hidden?: Hidden): number {
  return scoreOf(def, cleanAnswers(def, answers, hidden));
}

export const DEFAULT_ENDING: Ending = { id: 'default', title: 'Thank you', message: 'Your response has been received.' };

/** The ending a respondent sees: a jump rule's ending, else the first matching conditional one, else a catch-all. */
export function endingFor(def: FormDefinition, answers: Answers, hidden?: Hidden): Ending {
  const endings = def.endings ?? [];
  const path = pathFor(def, answers, hidden);
  if (path.ending) {
    const e = endings.find((x) => x.id === path.ending);
    if (e) return e;
  }
  const clean = cleanAnswers(def, answers, hidden);
  const ctx: EvalContext = { answers: clean, ...(hidden && { hidden }), score: scoreOf(def, clean) };
  return (
    endings.find((e) => e.when && evaluate(e.when, ctx)) ??
    endings.find((e) => !e.when) ??
    endings[endings.length - 1] ??
    DEFAULT_ENDING
  );
}
