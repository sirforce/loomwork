/** Form definitions on the server (spec 053): the site view and the respondent's identity. */
import { displayValue, type Answers, type FormDefinition } from '@loomwork-cms/forms';

/** The definition sites receive: admin-only fields removed (from fields and steps). */
export function publicDefinition(def: FormDefinition): FormDefinition {
  const internal = new Set(def.fields.filter((f) => f.admin_only).map((f) => f.key));
  if (internal.size === 0) return def;
  return {
    ...def,
    fields: def.fields.filter((f) => !internal.has(f.key)),
    ...(def.steps && { steps: def.steps.map((s) => ({ ...s, fields: s.fields.filter((k) => !internal.has(k)) })) }),
  };
}

/** The first email answer: the respondent's address for replies, auto-replies and "one per email". */
export function respondentEmail(def: FormDefinition, answers: Answers): string | null {
  for (const f of def.fields) {
    if (f.type === 'email' && typeof answers[f.key] === 'string' && answers[f.key]) return (answers[f.key] as string).toLowerCase();
  }
  return null;
}

/** A display name: a `name` field, else a short text field keyed or labelled "name". */
export function respondentName(def: FormDefinition, answers: Answers): string | null {
  const named = def.fields.find((f) => f.type === 'name' && answers[f.key]);
  if (named) return displayValue(named, answers[named.key]) || null;
  const text = def.fields.find((f) => f.type === 'short_text' && (/name/i.test(f.key) || /name/i.test(f.label ?? '')) && answers[f.key]);
  return text ? String(answers[text.key]).slice(0, 200) : null;
}

/** Every text answer joined (for word rules and search). */
export function answerText(answers: Answers): string {
  const out: string[] = [];
  const walk = (v: unknown) => {
    if (typeof v === 'string') out.push(v);
    else if (Array.isArray(v)) v.forEach(walk);
    else if (v && typeof v === 'object') Object.values(v).forEach(walk);
  };
  walk(answers);
  return out.join('\n');
}

/** JSON with sorted object keys, for comparing definitions (PostgreSQL jsonb does not keep key order). */
export function stableJson(value: unknown): string {
  const walk = (v: unknown): unknown =>
    Array.isArray(v) ? v.map(walk) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v as object).sort().map((k) => [k, walk((v as Record<string, unknown>)[k])])) : v;
  return JSON.stringify(walk(value));
}
