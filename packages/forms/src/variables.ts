/**
 * Variables (spec 066): one resolver for every place a form pipeline takes text.
 *
 *   {answers.<field>}  {<field>}  {<field>:label}  {all_fields}  {score}  {form_name}  {hidden.<key>}
 *   {submission.id|created_at|status|score}  {form.name|key|id}
 *   {steps.<step id>.output.<name>}  {review.<step id>.decision|comment|by}
 *
 * A name is matched against that table and looked up as data. Nothing is evaluated, and there is no namespace
 * for settings, environment variables or secrets.
 *
 * The escape is chosen by where the value goes, never by the author: there is one function per target
 * (`resolveText`, `resolveUrl`, `resolveUrlPath`, `resolveJson`, `resolveHeader`, `resolveEmails`), and each
 * makes sure a value cannot break out of the place it lands in. Values are never scanned for variables again.
 */
import type { Answers, FormDefinition, Field, Hidden } from './types.js';
import { isValidEmail } from './engine.js';
import { displayValue } from './template.js';

export type OutputValue = string | number | boolean;

export interface VariableContext {
  def: FormDefinition;
  answers: Answers;
  hidden?: Hidden | undefined;
  score?: number | undefined;
  form?: { id?: string | undefined; key?: string | null | undefined; name?: string | undefined } | undefined;
  submission?: { id?: string | undefined; created_at?: string | null | undefined; status?: string | undefined } | undefined;
  /** Values earlier steps captured, by step id */
  outputs?: Record<string, Record<string, OutputValue>> | undefined;
  /** What earlier review steps decided, by step id */
  reviews?: Record<string, { decision?: string | undefined; comment?: string | undefined; by?: string | undefined }> | undefined;
}

/** What a template may refer to at one point of a pipeline (for checks when it is saved, and for pickers). */
export interface VariableScope {
  /** Field keys of the form; leave out to skip the check */
  fields?: Set<string> | undefined;
  /** Names captured by each step that can have run before this one */
  outputs: Record<string, Set<string>>;
  /** Review steps that can have run before this one */
  reviews: Set<string>;
}

export const CAPTURE_MAX_BYTES = 64 * 1024;
export const CAPTURE_VALUE_MAX = 2048;
export const CAPTURE_MAX_NAMES = 10;
export const HEADER_VALUE_MAX = 1000;
export const EMAILS_MAX = 50;
export const JSON_TEMPLATE_MAX = 32_000;
const JSON_TEMPLATE_DEPTH = 10;

/** A variable as it is written. Anything else in braces is prose and is left alone. */
const TAG = /\{([a-z_$][a-z0-9_.]*)(?::(label))?\}/gi;
/** The same, with any modifier, to tell an author about one that does not exist. */
const LOOSE_TAG = /\{([a-z_$][a-z0-9_.]*)(?::([a-z_]+))?\}/gi;
const STEP_ID = /^[a-z0-9][a-z0-9_-]{0,39}$/i;
const NAME = /^[a-z][a-z0-9_]{0,39}$/i;
const SUBMISSION = new Set(['id', 'created_at', 'status', 'score']);
const FORM = new Set(['name', 'key', 'id']);
const REVIEW = new Set(['decision', 'comment', 'by']);
const own = (o: object | undefined | null, k: string): boolean => !!o && Object.prototype.hasOwnProperty.call(o, k);

/** C0 and C1 controls (tab, LF and CR aside), and the characters that reorder or hide text. */
// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\u200b\u202a-\u202e\u2066-\u2069\ufeff\ue000]/g;
// eslint-disable-next-line no-control-regex
const LINE_BREAK = /[\r\n\u000b\u000c\u0085\u2028\u2029]/;
/** Marks where a known variable had no value, so the gap around it can be closed. Never present in output. */
const EMPTY = '\ue000';

/** Half of a surrogate pair on its own: not a character, and refused by JSON stores and URL encoding. */
const LONE_SURROGATE = /[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g;

const clean = (s: string, singleLine: boolean): string => {
  const out = s.replace(/\r\n?/g, '\n').replace(CONTROL, '').replace(LONE_SURROGATE, '');
  return singleLine ? out.replace(/[\n\t\u0085\u2028\u2029]+/g, ' ') : out;
};

export interface Resolved {
  /** The name is a variable (it may still have no value) */
  known: boolean;
  /** The value as it is: a number or boolean stays one. Undefined when there is none */
  value: unknown;
  /** The value as text, as it is shown (choice labels, one-line names and addresses); '' when there is none */
  text: string;
}

const UNKNOWN: Resolved = { known: false, value: undefined, text: '' };
const of = (value: unknown, text?: string): Resolved => {
  const none = value === undefined || value === null || value === '';
  return { known: true, value: none ? undefined : value, text: none ? '' : (text ?? String(value)) };
};

/** Look a variable up. Data only: own properties of the context, by the names in the table above. */
export function resolveValue(name: string, ctx: VariableContext, modifier?: string): Resolved {
  const fields = new Map<string, Field>(ctx.def.fields.map((f) => [f.key, f]));
  const field = (key: string): Resolved => {
    const f = fields.get(key);
    if (!f) return UNKNOWN;
    if (modifier === 'label') return of(f.label ?? f.key);
    const v = own(ctx.answers, key) ? ctx.answers[key] : undefined;
    // Numbers and yes/no keep their type for places that take typed values; everything else is its shown text
    return of(typeof v === 'number' || typeof v === 'boolean' ? v : displayValue(f, v), displayValue(f, v));
  };

  if (modifier && modifier !== 'label') return UNKNOWN;
  if (!name.includes('.')) {
    if (modifier) return field(name);
    if (name === 'all_fields') {
      const lines = ctx.def.fields
        .filter((f) => own(ctx.answers, f.key) && ctx.answers[f.key] !== undefined && f.type !== 'hidden' && !f.admin_only)
        .map((f) => `${f.label ?? f.key}: ${displayValue(f, ctx.answers[f.key])}`);
      return of(lines.join('\n'));
    }
    if (name === 'score') return of(ctx.score ?? 0);
    if (name === 'form_name') return of(ctx.form?.name);
    return field(name);
  }

  const parts = name.split('.');
  const [ns, a, b, c] = parts;
  if (modifier) return ns === 'answers' && parts.length === 2 ? field(a!) : UNKNOWN;
  switch (ns) {
    case 'answers':
      return parts.length === 2 ? field(a!) : UNKNOWN;
    case 'hidden':
      if (parts.length !== 2) return UNKNOWN;
      // Field-key shape only; own properties only
      return of(NAME.test(a!) && own(ctx.hidden, a!) ? String((ctx.hidden as Record<string, unknown>)[a!] ?? '') : undefined);
    case 'submission':
      if (parts.length !== 2 || !SUBMISSION.has(a!)) return UNKNOWN;
      return of(a === 'score' ? (ctx.score ?? 0) : (ctx.submission as Record<string, unknown> | undefined)?.[a!]);
    case 'form':
      if (parts.length !== 2 || !FORM.has(a!)) return UNKNOWN;
      return of((ctx.form as Record<string, unknown> | undefined)?.[a!]);
    case 'steps': {
      if (parts.length !== 4 || b !== 'output' || !STEP_ID.test(a!) || !NAME.test(c!)) return UNKNOWN;
      const outputs = own(ctx.outputs, a!) ? ctx.outputs![a!] : undefined;
      const v = own(outputs, c!) ? outputs![c!] : undefined;
      return of(typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean' ? v : undefined);
    }
    case 'review': {
      if (parts.length !== 3 || !STEP_ID.test(a!) || !REVIEW.has(b!)) return UNKNOWN;
      const review = own(ctx.reviews, a!) ? ctx.reviews![a!] : undefined;
      const v = own(review, b!) ? (review as Record<string, unknown>)[b!] : undefined;
      return of(typeof v === 'string' ? v : undefined);
    }
    default:
      return UNKNOWN;
  }
}

/** The variables a template names, in order (what looks like one; whether it exists is `validateTemplate`'s job). */
export function templateVariables(template: string): Array<{ name: string; modifier?: string }> {
  return [...String(template ?? '').matchAll(TAG)].map((m) => ({ name: m[1]!, ...(m[2] && { modifier: m[2] }) }));
}

/** Fill a template; `each` turns a resolved variable into what is inserted. Unknown names stay as written. */
function fill(template: string, ctx: VariableContext, each: (r: Resolved, written: string) => string): string {
  return String(template ?? '').replace(TAG, (written, name: string, modifier?: string) => {
    const r = resolveValue(name, ctx, modifier);
    return r.known ? each(r, written) : written;
  });
}

/**
 * Close the gap a missing value leaves: no doubled spaces, no space before punctuation, no line that held only
 * it. One pass over each line, by index: a respondent's text is in here, so nothing may backtrack over it.
 */
function closeGaps(s: string): string {
  if (!s.includes(EMPTY)) return s;
  const blank = (ch: string | undefined) => ch === ' ' || ch === '\t';
  const out: string[] = [];
  for (const line of s.split('\n')) {
    if (!line.includes(EMPTY)) {
      out.push(line);
      continue;
    }
    let kept = '';
    let only = true;
    let i = 0;
    while (i < line.length) {
      if (line[i] !== EMPTY) {
        if (!blank(line[i])) only = false;
        kept += line[i++];
        continue;
      }
      while (line[i] === EMPTY) i++;
      // Spaces already written before the gap, and spaces that follow it
      let before = kept.length;
      while (before > 0 && blank(kept[before - 1])) before--;
      const hadBefore = before < kept.length;
      let after = i;
      while (blank(line[after])) after++;
      const hadAfter = after > i;
      const next = line[after];
      const first = before === 0;
      if (hadBefore && hadAfter) {
        kept = first || next === undefined ? kept.slice(0, before) : `${kept.slice(0, before)} `;
        i = after;
      } else if (hadBefore) {
        if (next === undefined || ',.;:!?)]'.includes(next)) kept = kept.slice(0, before);
      } else if (hadAfter && first) {
        i = after;
      }
    }
    // A line that held nothing but the missing value (and spaces) is dropped
    if (!only) out.push(kept);
  }
  return out.join('\n');
}

/** Text. Control characters are removed; in a single line (a subject, a tag) line breaks and tabs become a space. */
export function resolveText(template: string, ctx: VariableContext, options: { singleLine?: boolean } = {}): string {
  const single = options.singleLine === true;
  return closeGaps(fill(String(template ?? '').split(EMPTY).join(''), ctx, (r) => (r.text === '' ? EMPTY : clean(r.text, single))));
}

/** Where a value will go, while the text around it is tidied: values are never looked at by the tidying. */
const VALUE_OPEN = '\ue001';
const VALUE_CLOSE = '\ue002';
// eslint-disable-next-line no-control-regex
const MARKERS = /[\ue000-\ue002]/g;
const VALUE_SLOT = /\ue001(\d+)\ue002/g;

export interface LookedUp {
  known: boolean;
  text: string;
  /** Insert the text exactly as it is (no cleaning of control characters or line breaks) */
  raw?: boolean | undefined;
}

/**
 * Text, for a table of variables that is not a form's (spec 072). `lookup` says whether a name is known and
 * what it holds; everything else is as `resolveText`: a value is never scanned for variables again, unknown
 * names stay as written, and the gap an empty value leaves is closed.
 *
 * With `separators`, what an empty value leaves hanging in the **template's own text** goes too: a separator at
 * either end or doubled, a comma or colon before the gap, an empty pair of brackets. Values are put in after
 * that, untouched: a value that begins with a dash keeps it, and its spaces are its own.
 *
 * `dropUnresolved` removes what still looks like a variable after the lookup (for templates that always did).
 * Text without a known variable in it is returned as it was.
 */
export function resolveTextWith(
  template: string,
  lookup: (name: string, modifier?: string) => LookedUp,
  options: { singleLine?: boolean; separators?: readonly string[]; dropUnresolved?: RegExp } = {}
): string {
  const source = String(template ?? '');
  const single = options.singleLine === true;
  const values: string[] = [];
  let any = false;
  let skeleton = source.replace(MARKERS, '').replace(TAG, (written, name: string, modifier?: string) => {
    const r = lookup(name, modifier);
    if (!r.known) return written;
    any = true;
    const text = (r.raw ? String(r.text ?? '') : clean(String(r.text ?? ''), single)).replace(MARKERS, '');
    if (text.trim() === '') return EMPTY;
    values.push(text);
    return `${VALUE_OPEN}${values.length - 1}${VALUE_CLOSE}`;
  });
  if (options.dropUnresolved) {
    skeleton = skeleton.replace(options.dropUnresolved, () => {
      any = true;
      return EMPTY;
    });
  }
  if (!any) return source;
  const tidy = options.separators?.length ? dropHanging(skeleton, new Set(options.separators)) : closeGaps(skeleton);
  return tidy.split(EMPTY).join('').replace(VALUE_SLOT, (_m, index: string) => values[Number(index)] ?? '');
}

const GLUED_PUNCTUATION = /^[,.;:!?)\]]+$/;
const TRAILING_JOINER = /[,:;]+$/;
const EMPTY_PAIRS: ReadonlyArray<[string, string]> = [['(', ')'], ['[', ']'], ['«', '»'], ['"', '"'], ["'", "'"], ['“', '”'], ['‘', '’']];

/**
 * Close the gaps of one line and take away what they left hanging. Only spaces and tabs divide words here, so a
 * non-breaking space stays where the author put it, and spacing that no gap touched is kept as written.
 */
function dropHanging(line: string, separators: Set<string>): string {
  if (!line.includes(EMPTY)) return line;
  const single = [...separators].filter((s) => [...s].length === 1);
  const parts = line.split(/([ \t]+)/);
  interface Kept {
    text: string;
    separator: boolean;
    before: string;
  }
  const out: Kept[] = [];
  let gap = false;
  let cutAtStart = false;
  /** A comma or colon the last word ended with, written for what is now a gap */
  const unhang = () => {
    const last = out[out.length - 1];
    if (last && !last.separator) last.text = last.text.replace(TRAILING_JOINER, '');
  };
  for (let i = 0; i < parts.length; i += 2) {
    const raw = parts[i]!;
    const before = i > 0 ? parts[i - 1]! : '';
    if (raw === '') continue;
    let text = raw;
    const touched = text.includes(EMPTY);
    if (touched) {
      // Brackets or quotes around nothing, and a separator on both sides of nothing ("a|{x}|b")
      for (const [open, close] of EMPTY_PAIRS) text = text.split(`${open}${EMPTY}${close}`).join(EMPTY);
      for (const sep of single) text = text.split(`${sep}${EMPTY}${sep}`).join(sep);
      text = text.split(EMPTY).join('');
    }
    if (touched && text === '') {
      gap = true;
      if (out.length === 0) cutAtStart = true;
      continue;
    }
    if (touched && GLUED_PUNCTUATION.test(text)) {
      // "{city}," with no city: the comma belonged to the gap. Punctuation that ends a phrase ("{country}:") moves
      // to the word before, in place of what that word ended with.
      const last = out[out.length - 1];
      if (last && !last.separator && /^[:.!?]+$/.test(text)) last.text = last.text.replace(TRAILING_JOINER, '') + text;
      gap = true;
      if (out.length === 0) cutAtStart = true;
      continue;
    }
    const separator = separators.has(text);
    const last = out[out.length - 1];
    if (separator && gap) {
      unhang();
      if (!last || last.separator) {
        if (!last) cutAtStart = true;
        continue;
      }
    }
    out.push({ text, separator, before: out.length === 0 && cutAtStart ? '' : before });
    if (!separator) gap = false;
  }
  if (gap) {
    while (out.length && out[out.length - 1]!.separator) out.pop();
    unhang();
  }
  // Spaces after the last word are kept unless a gap was cut from the end
  const trailing = parts.length >= 3 && parts[parts.length - 1] === '' ? parts[parts.length - 2]! : '';
  return out.map((t) => t.before + t.text).join('') + (gap ? '' : trailing);
}

/** A URL (a redirect): each value is percent-encoded, and the result must still be http(s). */
export function resolveUrl(template: string, ctx: VariableContext): string {
  const strip = () => String(template ?? '').replace(TAG, '');
  const out = String(template ?? '').replace(TAG, (written, name: string, modifier?: string) => {
    const r = resolveValue(name, ctx, modifier);
    return encodeURIComponent(r.known ? clean(r.text, true) : written);
  });
  return /^https?:\/\/[^\s]+$/i.test(out) ? out : strip();
}

/** A value that is a path instruction, not a name: it would remove a segment of the address it is put in. */
const isDotSegment = (v: string) => {
  const t = v.trim();
  return t === '.' || t === '..';
};

const ORIGIN = /^(https?:\/\/[^/?#\s]+)([\s\S]*)$/i;

/** Problems with a URL whose scheme, host and port must be fixed text (a webhook's). */
export function validateUrlPathTemplate(template: string): string[] {
  const t = String(template ?? '');
  if (/\s/.test(t)) return ['the address must not contain spaces'];
  const m = ORIGIN.exec(t);
  if (!m) return ['the address must start with http:// or https:// and a host'];
  if (/[{}@\\]/.test(m[1]!)) return ['variables are allowed only after the host: the scheme, host and port are fixed, so a response cannot change where a request goes'];
  try {
    const url = new URL(m[1]! + m[2]!.replace(TAG, 'x'));
    if (url.username || url.password) return ['the address must not hold a user name or password'];
  } catch {
    return ['the address is not a valid URL'];
  }
  return [];
}

/** A webhook URL: variables fill the path and query only, each value percent-encoded; the host never changes. */
export function resolveUrlPath(template: string, ctx: VariableContext): { ok: true; url: string } | { ok: false; error: string } {
  const problems = validateUrlPathTemplate(template);
  if (problems.length) return { ok: false, error: problems[0]! };
  const [, origin, rest] = ORIGIN.exec(String(template))!;
  let dots = false;
  const pathEnd = rest!.search(/[?#]/);
  const filled = rest!.replace(TAG, (written: string, name: string, modifier: string | undefined, at: number) => {
    const r = resolveValue(name, ctx, modifier);
    const value = r.known ? clean(r.text, true) : written;
    // "." and ".." are not encoded by any encoder and are followed by every URL parser, encoded or not:
    // in the path, a value that is one would move the request to another path of the same host
    if ((pathEnd === -1 || at < pathEnd) && isDotSegment(value)) dots = true;
    return encodeURIComponent(value);
  });
  if (dots) return { ok: false, error: 'a value is "." or "..", which would change the path of the address' };
  try {
    const before = new URL(origin!);
    // The template with every variable as a plain word: what the path looks like when values are only values
    const shape = new URL(origin! + rest!.replace(TAG, 'x'));
    const after = new URL(origin! + filled);
    if (after.host !== before.host || after.protocol !== before.protocol || after.username || after.password) return { ok: false, error: 'the address would change host' };
    if (after.pathname.split('/').length !== shape.pathname.split('/').length) return { ok: false, error: 'a value would change the path of the address' };
    return { ok: true, url: after.toString() };
  } catch {
    return { ok: false, error: 'the address is not a valid URL' };
  }
}

const WHOLE = /^\{([a-z_$][a-z0-9_.]*)(?::(label))?\}$/i;

/**
 * JSON. The template is already parsed; only its string **values** are filled, so a value is inserted as a JSON
 * value and never spliced into text. A string that is exactly one variable takes the variable's own type (a
 * number stays a number) and is `null` when there is no value. Keys are fixed text.
 */
export function resolveJson(template: unknown, ctx: VariableContext, depth = 0): unknown {
  if (depth > JSON_TEMPLATE_DEPTH + 2) return null;
  if (typeof template === 'string') {
    const whole = WHOLE.exec(template);
    if (whole) {
      const r = resolveValue(whole[1]!, ctx, whole[2]);
      if (r.known) return r.value === undefined ? null : typeof r.value === 'number' || typeof r.value === 'boolean' ? r.value : clean(r.text, false);
    }
    return resolveText(template, ctx);
  }
  if (Array.isArray(template)) return template.map((v) => resolveJson(v, ctx, depth + 1));
  if (template && typeof template === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(template)) if (k !== '__proto__') out[k] = resolveJson(v, ctx, depth + 1);
    return out;
  }
  return template;
}

/** Problems with a JSON body template as its author typed it (text). */
export function validateJsonTemplate(text: string): string[] {
  if (typeof text !== 'string' || text.trim() === '') return ['the body must be JSON'];
  if (text.length > JSON_TEMPLATE_MAX) return [`the body is longer than ${JSON_TEMPLATE_MAX.toLocaleString('en-US')} characters`];
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return ['the body is not valid JSON. Put variables inside quotes: "{name}"'];
  }
  return validateJsonValue(parsed);
}

/** The same for a template that is already parsed. */
export function validateJsonValue(parsed: unknown): string[] {
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return ['the body must be a JSON object'];
  const errors: string[] = [];
  const walk = (v: unknown, depth: number) => {
    if (errors.length) return;
    if (depth > JSON_TEMPLATE_DEPTH) return void errors.push(`the body is nested deeper than ${JSON_TEMPLATE_DEPTH} levels`);
    if (Array.isArray(v)) return v.forEach((x) => walk(x, depth + 1));
    if (v && typeof v === 'object') {
      for (const [k, x] of Object.entries(v)) {
        if (templateVariables(k).length) return void errors.push(`"${k}": a key cannot hold a variable; keys are fixed text`);
        walk(x, depth + 1);
      }
    }
  };
  walk(parsed, 1);
  return errors;
}

/** A header value. A line break in any value is refused: it would start another header. */
export function resolveHeader(template: string, ctx: VariableContext): { ok: true; value: string } | { ok: false; error: string } {
  let broken = LINE_BREAK.test(String(template ?? ''));
  const value = fill(String(template ?? ''), ctx, (r) => {
    if (LINE_BREAK.test(r.text)) broken = true;
    return clean(r.text, true);
  }).replace(CONTROL, '').replace(/\t/g, ' ').trim();
  if (broken) return { ok: false, error: 'a header value cannot contain a line break' };
  // HTTP header values are bytes: a character outside Latin-1 cannot be sent, and would fail every attempt
  if (/[^\u0020-\u00ff]/.test(value)) return { ok: false, error: 'a header value can only hold Latin-1 characters; put other text in the body' };
  if (value.length > HEADER_VALUE_MAX) return { ok: false, error: `a header value can be at most ${HEADER_VALUE_MAX.toLocaleString('en-US')} characters` };
  return { ok: true, value };
}

/**
 * Email addresses. The author's text may list several, separated by commas; a variable gives one address at
 * most, so an answer that holds a list, a name or header-looking text is dropped whole. Returns what is valid
 * (without repeats, 50 at most) and what was dropped, for the timeline.
 */
export function resolveEmails(templates: readonly unknown[], ctx: VariableContext): { valid: string[]; dropped: string[] } {
  const valid: string[] = [];
  const dropped: string[] = [];
  const seen = new Set<string>();
  for (const template of templates) {
    if (typeof template !== 'string') continue;
    for (const part of template.split(/[,;]/)) {
      const value = fill(part, ctx, (r) => clean(r.text, true)).trim();
      if (!value) continue;
      if (!isValidEmail(value) || /[\s,;<>"\\]/.test(value) || value.length > 254) {
        if (dropped.length < EMAILS_MAX) dropped.push(value.slice(0, 200));
        continue;
      }
      const key = value.toLowerCase();
      if (seen.has(key) || valid.length >= EMAILS_MAX) continue;
      seen.add(key);
      valid.push(value);
    }
  }
  return { valid, dropped };
}

/** Problems with the variables of a template, given what exists at that point of the pipeline. */
export function validateTemplate(template: string, scope: VariableScope, options: { prose?: boolean } = {}): string[] {
  const errors: string[] = [];
  for (const m of String(template ?? '').matchAll(LOOSE_TAG)) {
    const [written, name, modifier] = m as unknown as [string, string, string | undefined];
    const unknown = () => errors.push(`unknown variable "${written.slice(1, -1)}"`);
    const field = (key: string) => {
      if (!scope.fields || scope.fields.has(key)) return;
      // In prose (a subject, a body) a bare {word} that is no field is left as written, as it always was:
      // "{SAVE10}" in an email is text. Everywhere else, and for anything with a namespace, it is a mistake.
      if (options.prose && !name.includes('.') && !modifier) return;
      errors.push(name.includes('.') ? `"${written}": the form has no field "${key}"` : `unknown variable "${key}"`);
    };
    if (modifier && modifier !== 'label') {
      unknown();
      continue;
    }
    const parts = name!.split('.');
    const [ns, a, b, c] = parts;
    if (parts.length === 1) {
      if (modifier || !['all_fields', 'score', 'form_name'].includes(name!)) field(name!);
      continue;
    }
    if (modifier && ns !== 'answers') {
      unknown();
      continue;
    }
    if (ns === 'answers' && parts.length === 2) field(a!);
    else if (ns === 'hidden' && parts.length === 2 && NAME.test(a!)) continue;
    else if (ns === 'submission' && parts.length === 2 && SUBMISSION.has(a!)) continue;
    else if (ns === 'form' && parts.length === 2 && FORM.has(a!)) continue;
    else if (ns === 'steps' && parts.length === 4 && b === 'output' && STEP_ID.test(a!) && NAME.test(c!)) {
      if (!own(scope.outputs, a!)) errors.push(`"${written}": step "${a}" does not exist, captures nothing, or cannot have run before this step`);
      else if (!scope.outputs[a!]!.has(c!)) errors.push(`"${written}": step "${a}" does not capture "${c}"`);
    } else if (ns === 'review' && parts.length === 3 && STEP_ID.test(a!) && REVIEW.has(b!)) {
      if (!scope.reviews.has(a!)) errors.push(`"${written}": review step "${a}" does not exist or cannot have run before this step`);
    } else unknown();
  }
  return errors;
}

// --- Captures: values taken from a step's JSON response ---------------------------------------------------------

const SEGMENT = /^([A-Za-z_][A-Za-z0-9_-]{0,63})((?:\[\d{1,4}\])*)$/;
const FORBIDDEN = new Set(['__proto__', 'constructor', 'prototype']);

function pathSteps(path: string): Array<string | number> | null {
  if (typeof path !== 'string' || path.length === 0 || path.length > 200) return null;
  const segments = path.split('.');
  if (segments.length > 10) return null;
  const out: Array<string | number> = [];
  for (const segment of segments) {
    const m = SEGMENT.exec(segment);
    if (!m || FORBIDDEN.has(m[1]!)) return null;
    out.push(m[1]!);
    for (const index of m[2]!.matchAll(/\[(\d+)\]/g)) out.push(Number(index[1]));
  }
  return out;
}

/** Problems with a capture path: dotted names with optional `[n]` indexes, ten segments at most. */
export function validateCapturePath(path: string): string[] {
  return pathSteps(path) ? [] : [`"${String(path).slice(0, 60)}" is not a path: use names separated by dots, with [0] for a list item (data.items[0].id)`];
}

/** Follow a path through parsed JSON. A lookup of own properties and list items, nothing else. */
export function readPath(value: unknown, path: string): unknown {
  const steps = pathSteps(path);
  if (!steps) return undefined;
  let at: unknown = value;
  for (const step of steps) {
    if (typeof step === 'number') {
      if (!Array.isArray(at)) return undefined;
      at = at[step];
    } else {
      if (!at || typeof at !== 'object' || Array.isArray(at) || !own(at, step)) return undefined;
      at = (at as Record<string, unknown>)[step];
    }
    if (at === undefined || at === null) return undefined;
  }
  return at;
}

/** A string cut to a number of UTF-8 bytes, on a character boundary. */
function cut(s: string, maxBytes: number): string {
  let bytes = 0;
  let out = '';
  for (const ch of s) {
    const size = ch.codePointAt(0)! < 0x80 ? 1 : ch.codePointAt(0)! < 0x800 ? 2 : ch.codePointAt(0)! < 0x10000 ? 3 : 4;
    if (bytes + size > maxBytes) break;
    bytes += size;
    out += ch;
  }
  return out;
}

/**
 * Take the declared values out of a response body. At most 64 KB is looked at; a value must be text, a number or
 * yes/no, and is kept to 2 KB. `problems` says, per name, why something was not captured. Captured values are
 * untrusted data: wherever they are used they go through the same rules as an answer.
 */
export function captureOutputs(body: string, capture: Record<string, string>): { outputs: Record<string, OutputValue>; problems: string[] } {
  const outputs = Object.create(null) as Record<string, OutputValue>;
  if (new TextEncoder().encode(body ?? '').length > CAPTURE_MAX_BYTES) return { outputs, problems: ['the response is larger than 64 KB, so nothing was captured'] };
  let parsed: unknown;
  try {
    parsed = JSON.parse(body);
  } catch {
    return { outputs, problems: ['the response is not JSON, so nothing was captured'] };
  }
  if (!parsed || typeof parsed !== 'object') return { outputs, problems: ['the response is not a JSON object or list, so nothing was captured'] };
  const problems: string[] = [];
  for (const [name, path] of Object.entries(capture).slice(0, CAPTURE_MAX_NAMES)) {
    if (!NAME.test(name)) continue;
    const v = readPath(parsed, path);
    if (v === undefined) problems.push(`"${name}": the path found nothing`);
    // Control characters and half surrogate pairs are removed before anything is stored (a JSON store refuses them)
    else if (typeof v === 'string') outputs[name] = cut(clean(v, false), CAPTURE_VALUE_MAX);
    else if (typeof v === 'number' && Number.isInteger(v) && !Number.isSafeInteger(v)) problems.push(`"${name}": the number is too large to keep exactly; have the receiver send it as text`);
    else if (typeof v === 'number' && Number.isFinite(v)) outputs[name] = v;
    else if (typeof v === 'boolean') outputs[name] = v;
    else problems.push(`"${name}": not a text, number or yes/no value`);
  }
  return { outputs, problems };
}

/** Text as it may be stored or shown: control characters and half surrogate pairs removed. */
export const cleanText = (s: string, singleLine = false): string => clean(s, singleLine);

// --- Credentials in a step's configuration ----------------------------------------------------------------------

/** A header, query parameter or key whose name says it holds a credential. One list, used wherever one is hidden. */
export const SECRET_NAME = /auth|token|secret|key|password|passwd|cookie|sig|credential|session|bearer/i;
export const isSecretName = (name: string): boolean => SECRET_NAME.test(name);
export const HIDDEN_VALUE = '[hidden]';

/** An address with the values of credential-looking query parameters hidden. Written as text, so the rest of the address (variables included) is unchanged. */
export function maskUrlSecrets(url: string, placeholder: string = HIDDEN_VALUE): string {
  const q = url.indexOf('?');
  if (q === -1) return url;
  const hash = url.indexOf('#', q);
  const query = url.slice(q + 1, hash === -1 ? undefined : hash);
  const masked = query
    .split('&')
    .map((pair) => {
      const eq = pair.indexOf('=');
      if (eq === -1) return pair;
      let name = pair.slice(0, eq);
      try {
        name = decodeURIComponent(name);
      } catch {
        // Not decodable: judge it as written
      }
      return isSecretName(name) && pair.slice(eq + 1) !== '' ? `${pair.slice(0, eq)}=${placeholder}` : pair;
    })
    .join('&');
  return `${url.slice(0, q + 1)}${masked}${hash === -1 ? '' : url.slice(hash)}`;
}

/** JSON with the values of credential-named keys hidden, at any depth. */
export function maskJsonSecrets<T>(value: T, placeholder: string = HIDDEN_VALUE): T {
  if (Array.isArray(value)) return value.map((v) => maskJsonSecrets(v, placeholder)) as T;
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(
    Object.entries(value).map(([k, v]) => [k, isSecretName(k) && (typeof v === 'string' || typeof v === 'number') && v !== '' ? placeholder : maskJsonSecrets(v, placeholder)])
  ) as T;
}
