/**
 * CMS forms on the site (spec 053), framework-neutral:
 *  - the renderer's state machine (steps, jumps, conditional fields, validation, progress, the payload),
 *    built on the shared engine @loomwork-cms/forms, so the site behaves exactly like the API's validation;
 *  - the server side of the site's own submit route, which forwards to the CMS with the server-held key
 *    and maps API errors to field errors and friendly messages;
 *  - a built-in contact form for environments with no published `contact` form (spec 052 legacy body).
 */
import {
  calculate,
  cleanAnswers,
  endingFor,
  isDisplay,
  nextStep,
  pathFor,
  sanitizeEndingBody,
  stepsFor,
  validateStep,
  visibleFields,
  type Answers,
  type Ending,
  type Field,
  type FormDefinition,
  type Hidden,
  type Step,
} from '@loomwork-cms/forms';

export type { Answers, Ending, Field, FormDefinition, Hidden, Step };
import type { NativeForm } from './form-native';
import { endingPage, type EndingPage } from './form-result';
import { safeUrl } from './url';
import { visitorIp, type VisitorIpEnv } from './visitor-ip';

/** A form as the page receives it from the site's server. */
export interface FormPayload {
  key: string;
  name: string;
  definition: FormDefinition;
  settings: { turnstile: boolean; closed: boolean; closed_message?: string | null };
  started_token?: string;
  /** The built-in contact form: submitted with the spec 052 body (name, email, message). */
  legacy?: boolean;
  /**
   * What a file field does on this site (`LOOMWORK_FORM_FILES`, see `formFilesMode`): `upload` takes the file,
   * `demo` shows a file picker whose file is never sent, `off` (also when unset here) shows a note.
   */
  files?: FormFilesMode;
  /** Set by the page's server: where the form returns without JavaScript, and that submit's result (form-native.ts). */
  native?: NativeForm;
}

export interface EndingButton {
  label: string;
  url: string;
}

/**
 * An ending as the API returns it. `body_html` and `button` came with spec 080 and are absent from an older API.
 * This is the starter's own type (not the client's `FormEnding`), so nothing here waits for the packages.
 */
export interface ApiEnding {
  id?: string;
  title?: string;
  message?: string;
  redirect_url?: string | null;
  /** The ending's rich text with the variables filled in. Sanitized again by the site (`safeEnding`, `endingBodyHtml`). */
  body_html?: string | null;
  button?: EndingButton | null;
  /** Spec 080 step 2: a page of this site to show the ending on. Absent from an older API; checked by `endingPage`. */
  page?: EndingPage | null;
}

/** What a site shows in place of the form. `body_html` is sanitized HTML, never the definition's raw `body`. */
export interface EndingView {
  title: string;
  /** Plain text: shown when there is no `body_html`. */
  message: string;
  body_html: string | null;
  button: EndingButton | null;
  redirect_url?: string;
  /** Spec 080 step 2: a page of this site to show the ending on (checked: a path that starts with one `/`). */
  page?: EndingPage;
}

export const FORM_KEY = /^[a-z0-9][a-z0-9-]{0,39}$/;

/** The plain contact form used when the CMS has no published `contact` form. */
export function fallbackContactForm(topics: string[] = []): FormPayload {
  const fields: Field[] = [
    { key: 'name', type: 'short_text', label: 'Your name', required: true, validation: { max_length: 200 } },
    { key: 'email', type: 'email', label: 'Email', required: true },
    ...(topics.length
      ? [{ key: 'topic', type: 'dropdown', label: 'Topic', options: topics.map((t) => ({ value: slugify(t), label: t })) } as Field]
      : []),
    { key: 'message', type: 'long_text', label: 'Message', required: true, validation: { max_length: 5000 } },
  ];
  return {
    key: 'contact',
    name: 'Contact',
    definition: { version: 1, layout: 'single', fields, endings: [{ id: 'sent', title: 'Thank you', message: 'Your message has been sent.' }] },
    settings: { turnstile: true, closed: false },
    legacy: true,
  };
}

export const slugify = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 60);

// =============================================================================
// Renderer state
// =============================================================================

export interface FormState {
  /** The step on screen. */
  step: string;
  /** Steps visited before it, for Back. */
  history: string[];
  answers: Answers;
  hidden: Hidden;
  errors: Record<string, string>;
  started: boolean;
  /** What file fields do (`FormPayload.files`): whether a file field has an answer, and the wording when it cannot. */
  files?: FormFilesMode;
}

/** Hidden fields from the query string, and defaults, plus any query prefill matching a choice. */
export function initialState(def: FormDefinition, query: URLSearchParams | Record<string, string> = {}, files: FormFilesMode = 'off'): FormState {
  const q = query instanceof URLSearchParams ? query : new URLSearchParams(query);
  const hidden: Hidden = {};
  const answers: Answers = {};
  for (const f of def.fields) {
    if (f.admin_only) continue;
    const fromQuery = q.get(f.key);
    if (f.type === 'hidden') {
      const v = f.source === 'query' ? fromQuery : null;
      if (v) hidden[f.key] = v.slice(0, 500);
      else if (f.default !== undefined && f.default !== null) hidden[f.key] = String(f.default);
      continue;
    }
    if (f.default !== undefined) answers[f.key] = f.default;
    // ?topic=private-dining preselects a matching choice (the CMS links to /contact?topic=...).
    if (fromQuery && f.options?.length) {
      const match = f.options.find((o) => o.value === fromQuery || slugify(o.label) === slugify(fromQuery));
      if (match) answers[f.key] = f.type === 'multi_choice' ? [match.value] : match.value;
    }
  }
  const first = pathFor(def, answers, hidden).steps[0] ?? stepsFor(def)[0]?.id ?? 'all';
  return { step: first, history: [], answers, hidden, errors: {}, started: false, ...(files !== 'off' && { files }) };
}

const fieldMap = (def: FormDefinition) => new Map(def.fields.map((f) => [f.key, f]));

/** The fields to render on the current step: visible, not hidden, not admin-only. */
export function stepFields(def: FormDefinition, state: FormState): Field[] {
  const step = stepsFor(def).find((s) => s.id === state.step);
  if (!step) return [];
  const shown = new Set(visibleFields(def, state.answers, state.hidden).map((f) => f.key));
  const map = fieldMap(def);
  const keys = new Set(step.fields);
  // Calculations not placed on a step show with the fields (one page) or on the last step.
  const placed = new Set(stepsFor(def).flatMap((s) => s.fields));
  const calcs = def.fields.filter((f) => f.type === 'calculation' && !placed.has(f.key));
  if (calcs.length && (def.layout === 'single' || nextStep(def, state.step, state.answers, state.hidden).type === 'end')) calcs.forEach((f) => keys.add(f.key));
  const ordered = def.layout === 'single' ? def.fields.map((f) => f.key).filter((k) => keys.has(k)) : [...keys];
  return ordered.map((k) => map.get(k)).filter((f): f is Field => !!f && shown.has(f.key) && f.type !== 'hidden' && !f.admin_only);
}

export function currentStep(def: FormDefinition, state: FormState): Step | undefined {
  return stepsFor(def).find((s) => s.id === state.step);
}

export function isLastStep(def: FormDefinition, state: FormState): boolean {
  return def.layout === 'single' || nextStep(def, state.step, state.answers, state.hidden).type === 'end';
}

/** "Step 2 of 4": the position on the path these answers take (it changes as jumps change). */
export function progress(def: FormDefinition, state: FormState): { index: number; total: number } {
  const path = pathFor(def, state.answers, state.hidden).steps;
  const total = Math.max(path.length, state.history.length + 1);
  const at = path.indexOf(state.step);
  return { index: (at >= 0 ? at : state.history.length) + 1, total };
}

/** Calculation fields' current values (read-only outputs). */
export function calculations(def: FormDefinition, state: FormState): Record<string, number | undefined> {
  const clean = cleanAnswers(def, state.answers, state.hidden);
  const out: Record<string, number | undefined> = {};
  for (const f of def.fields) if (f.type === 'calculation' && f.formula) out[f.key] = calculate(f.formula, clean, f.decimals ?? 2);
  return out;
}

// =============================================================================
// File fields (spec 081): one switch, three states
// =============================================================================

/** `upload`: the file is uploaded. `demo`: a file picker whose file is never sent. `off`: a note, no control. */
export type FormFilesMode = 'upload' | 'demo' | 'off';

/** An uploaded file: what the upload answers, and the answer of a file field in a submission. */
export interface FormUpload {
  id: string;
  name: string;
  size: number;
  type: string;
  /** Where the API keeps the file. An answer, not an address for the page: never rendered, linked or fetched here. */
  url: string;
}

/** The shape of an upload (hygiene only: whether the file is really there is the API's check). */
export function isFormUpload(v: unknown): v is FormUpload {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return false;
  const u = v as Record<string, unknown>;
  return (
    typeof u.id === 'string' && u.id.length > 0 && u.id.length <= 500 &&
    typeof u.name === 'string' && u.name.length <= 255 &&
    typeof u.size === 'number' && Number.isFinite(u.size) && u.size >= 0 &&
    typeof u.type === 'string' && u.type.length <= 200 &&
    typeof u.url === 'string' && u.url.length <= 2000
  );
}

/** One file may be this large (the API's limit; the site refuses more before sending it on). */
export const FILE_MAX_BYTES = 10 * 1024 * 1024;
export const FILE_TOO_LARGE = 'This file is larger than 10 MB. Please choose a smaller one.';
export const FILE_TYPE_REFUSED = 'This type of file is not accepted here.';
export const FILE_RATE_LIMITED = 'Too many uploads from your network. Please wait a few minutes and try again.';
export const FILE_UPLOAD_FAILED = 'The file could not be uploaded. Please try again.';
export const FILE_UPLOADING = 'Please wait until the file has finished uploading.';

/** "512 bytes", "340 KB", "2.4 MB". */
export function fileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '';
  if (bytes < 1024) return `${Math.round(bytes)} bytes`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/**
 * The switch. `LOOMWORK_DEMO_FILES=true` means `demo` whatever else is set (nothing set before spec 081 changes
 * meaning); else `LOOMWORK_FORM_FILES` (`upload`, `demo` or `off`; anything else is `off`); unset, a demo site
 * (`LOOMWORK_DEMO=true`) is `off`, because a public demonstration should not take files unless its owner says so,
 * and every other site is `upload`.
 */
export function formFilesMode(env: { LOOMWORK_FORM_FILES?: string | null; LOOMWORK_DEMO_FILES?: string | null; LOOMWORK_DEMO?: string | null }): FormFilesMode {
  if (demoFilesOn(env.LOOMWORK_DEMO_FILES)) return 'demo';
  const set = env.LOOMWORK_FORM_FILES?.trim().toLowerCase() ?? '';
  if (set) return set === 'upload' || set === 'demo' || set === 'off' ? set : 'off';
  return demoFilesOn(env.LOOMWORK_DEMO) ? 'off' : 'upload';
}

/** The file fields a form shows. */
export const fileFields = (def: FormDefinition): Field[] => (def?.fields ?? []).filter((f) => f.type === 'file' && !f.admin_only);

/**
 * The courtesy check before a file travels: its size, and its type against the field's `accept` (MIME types,
 * `image/*` and `.ext` entries). Null when it may be sent. The API's check of the content is the one that counts.
 */
export function fileProblem(f: Field, file: { name?: string; type?: string; size: number }): string | null {
  if (file.size > FILE_MAX_BYTES) return FILE_TOO_LARGE;
  const accept = (f.accept ?? []).map((a) => String(a).trim().toLowerCase()).filter(Boolean);
  if (!accept.length) return null;
  const type = (file.type ?? '').toLowerCase();
  const name = (file.name ?? '').toLowerCase();
  const ok = accept.some((a) => (a.startsWith('.') ? name.endsWith(a) : a.endsWith('/*') ? type.startsWith(a.slice(0, -1)) : type === a));
  return ok ? null : FILE_TYPE_REFUSED;
}

/** The note where a file upload would go: the site has no upload path. */
export const FILE_NOTE = "File uploads aren't available on this site. Please describe it in words instead, or email it after we reply.";
/** The note, and the error, of a required file field: nobody can answer it here, so the form cannot be sent. */
export const FILE_BLOCKED = 'This form asks for a file, and this site cannot take files. It cannot be sent from here.';

/**
 * Demonstration mode (`LOOMWORK_DEMO_FILES=true`, `FormPayload.demo_files`): a file field shows a real file picker,
 * and the chosen file stays in the browser. The input has no `name` and the component keeps no value for it, so
 * neither a form post nor the script ever sends anything about it; nothing is submitted for the field.
 */
export const FILE_DEMO_NOTE = 'Demonstration only: the file you choose is not uploaded or kept.';
/** A required file field in demonstration mode: the API needs a real upload, so the form still cannot be sent. */
export const FILE_DEMO_BLOCKED = 'This form requires a file, and this site only demonstrates the file picker. It cannot be sent from here. (The owner of the form can make the field optional.)';

/** Is the switch on? `LOOMWORK_DEMO_FILES=true` (also `1`, `yes` or `on`). */
export const demoFilesOn = (value: string | undefined | null): boolean => /^(1|true|yes|on)$/i.test(value?.trim() ?? '');

/** What a file field says in `off` (in place of a control) or `demo` (under the demonstration picker). */
export const fileNote = (f: Field, files: FormFilesMode = 'off'): string =>
  files === 'demo' ? (f.required ? `${FILE_DEMO_NOTE} ${FILE_DEMO_BLOCKED}` : FILE_DEMO_NOTE) : f.required ? FILE_BLOCKED : FILE_NOTE;

const NO_CONTROL = new Set(['hidden', 'calculation', 'heading', 'section', 'statement', 'file']);

/**
 * Does the page render a control for this field, which an error can be shown at and focus can move to? A file
 * field has one only where files are uploaded.
 */
export function hasControl(f: Field | undefined, files: FormFilesMode = 'off'): boolean {
  return !!f && !f.admin_only && (!NO_CONTROL.has(f.type) || (f.type === 'file' && files === 'upload'));
}

/**
 * Errors as this site shows them. Where files are not uploaded (`off`, `demo`), an error on a file field means the
 * form cannot be sent here, and says so; where they are, it is an error like any other, shown at the field.
 */
function siteErrors(def: FormDefinition, errors: Record<string, string>, files: FormFilesMode = 'off'): Record<string, string> {
  if (files === 'upload') return errors;
  const map = fieldMap(def);
  const blocked = files === 'demo' ? FILE_DEMO_BLOCKED : FILE_BLOCKED;
  return Object.fromEntries(Object.entries(errors).map(([k, m]) => [k, map.get(k)?.type === 'file' ? blocked : m]));
}

const sentence = (s: string) => (/[.!?…]$/.test(s.trim()) ? s.trim() : `${s.trim()}.`);

/**
 * What the message above the form says about these errors. Errors on fields with a control are shown at the field,
 * so they only get `lead` ("Please check the highlighted fields."). Errors on fields without one (a file field, a
 * hidden or calculated field, a key the form does not have) can be shown nowhere else, so they are always put in
 * words here. With no errors at all, `lead` alone.
 */
export function alertMessage(def: FormDefinition, errors: Record<string, string>, lead = '', files: FormFilesMode = 'off'): string {
  const map = fieldMap(def);
  const keys = Object.keys(errors);
  if (!keys.length) return lead;
  const out: string[] = [];
  if (lead && keys.some((k) => hasControl(map.get(k), files))) out.push(lead);
  const file = files === 'upload' ? undefined : keys.find((k) => map.get(k)?.type === 'file');
  if (file) out.push(errors[file]!);
  for (const k of keys) {
    const f = map.get(k);
    if (!hasControl(f, files) && f?.type !== 'file') out.push(sentence(`${f?.label ?? k}: ${errors[k]}`));
  }
  return out.join(' ');
}

/**
 * A step's errors. Where the site does not take files, the API still refuses a form without its required file, so a
 * required file field blocks here, with a message that says why; an optional one gives no error. Where it does, a
 * file field is answered by its upload (`FormUpload`) and validated like any other field.
 */
function stepErrors(def: FormDefinition, state: FormState): Record<string, string> {
  return siteErrors(def, validateStep(def, state.step, state.answers, state.hidden), state.files);
}

export type Advance =
  | { type: 'invalid'; state: FormState; focus: string }
  | { type: 'step'; state: FormState }
  | { type: 'submit'; state: FormState; ending?: string };

/** Next (or Enter): validate this step, then go to the next step on the path, or ask to submit. */
export function advance(def: FormDefinition, state: FormState): Advance {
  const errors = stepErrors(def, state);
  if (Object.keys(errors).length) {
    const order = stepFields(def, state).map((f) => f.key);
    const focus = order.find((k) => errors[k]) ?? Object.keys(errors)[0]!;
    return { type: 'invalid', state: { ...state, errors }, focus };
  }
  const clean = { ...state, errors: {} };
  if (def.layout === 'single') return { type: 'submit', state: clean };
  const next = nextStep(def, state.step, state.answers, state.hidden);
  if (next.type === 'end') return { type: 'submit', state: clean, ...(next.ending && { ending: next.ending }) };
  return { type: 'step', state: { ...clean, step: next.id, history: [...state.history, state.step] } };
}

export function back(state: FormState): FormState {
  if (!state.history.length) return state;
  return { ...state, step: state.history[state.history.length - 1]!, history: state.history.slice(0, -1), errors: {} };
}

/** Set one answer; clears that field's error. */
export function answer(state: FormState, key: string, value: unknown): FormState {
  const { [key]: _gone, ...errors } = state.errors;
  return { ...state, answers: { ...state.answers, [key]: value }, errors, started: true };
}

/** Put an error at one field (a file that was refused), keeping the others. */
export function fieldError(state: FormState, key: string, message: string): FormState {
  return { ...state, errors: { ...state.errors, [key]: message } };
}

/**
 * Validate one field after blur (or after the visitor leaves a choice group): keep other field errors,
 * set or clear this key so errors appear next to the control via aria-describedby.
 */
export function touchField(def: FormDefinition, state: FormState, key: string): FormState {
  const all = stepErrors(def, state);
  const { [key]: _prev, ...rest } = state.errors;
  return { ...state, errors: all[key] ? { ...rest, [key]: all[key]! } : rest };
}

/** Field errors from the server, keyed by field: shown on the step that holds the first one. */
export function withServerErrors(def: FormDefinition, state: FormState, fromServer: Record<string, string>): { state: FormState; focus?: string } {
  const errors = siteErrors(def, fromServer, state.files);
  const steps = stepsFor(def);
  const order = def.fields.map((f) => f.key);
  const keys = Object.keys(errors).sort((a, b) => order.indexOf(a) - order.indexOf(b));
  const first = keys.find((k) => order.includes(k));
  if (!first || def.layout === 'single') return { state: { ...state, errors }, ...(first && { focus: first }) };
  const target = steps.find((s) => s.fields.includes(first))?.id ?? state.step;
  const at = state.history.indexOf(target);
  const history = at >= 0 ? state.history.slice(0, at) : state.history;
  return { state: { ...state, step: target, history, errors }, focus: first };
}

/** The ending to show: from the API's response, else the engine's choice. */
export function endingToShow(def: FormDefinition, state: FormState, fromApi?: ApiEnding | null): Ending {
  if (fromApi && (fromApi.title || fromApi.message)) {
    // title, message and redirect only: the rendered body, button and page are read by `endingView`
    const { redirect_url, body_html: _body, button: _button, page: _page, ...rest } = fromApi;
    return { id: fromApi.id ?? 'end', ...rest, ...(redirect_url && { redirect_url }) } as Ending;
  }
  return endingFor(def, state.answers, state.hidden);
}

/** What the browser posts to the site's own route (never the CMS directly). */
export interface SiteSubmission {
  answers: Answers;
  hidden?: Hidden;
  page_url?: string;
  started_token?: string;
  turnstile_token?: string;
  website?: string;
  legacy?: boolean;
}

export function submission(def: FormDefinition, state: FormState, extra: Omit<SiteSubmission, 'answers' | 'hidden'>): SiteSubmission {
  const answers: Answers = {};
  const shown = visibleFields(def, state.answers, state.hidden).filter((f) => !isDisplay(f) && f.type !== 'hidden' && f.type !== 'calculation');
  const keep = new Set(shown.filter((f) => f.type !== 'file').map((f) => f.key));
  // a file field's answer is the upload the API answered, sent back unchanged, and only where files are uploaded
  const uploads = new Set(state.files === 'upload' ? shown.filter((f) => f.type === 'file').map((f) => f.key) : []);
  for (const [k, v] of Object.entries(state.answers)) if (keep.has(k) || (uploads.has(k) && isFormUpload(v))) answers[k] = v;
  return { answers, ...(Object.keys(state.hidden).length && { hidden: state.hidden }), ...extra };
}

// =============================================================================
// Endings with content (spec 080): rich text and a button, rendered by the API
// =============================================================================

/** A link in an ending that leaves the site (http or https): it gets rel="noopener noreferrer". */
export const isOutbound = (url: string) => /^https?:\/\//i.test(url);

/** An ending's button when it is safe to render: a label, and an http(s) URL or a path that starts with one `/`. */
export function endingButton(raw: unknown): EndingButton | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const { label, url } = raw as { label?: unknown; url?: unknown };
  if (typeof label !== 'string' || !label.trim()) return null;
  const safe = typeof url === 'string' && url.length <= 2000 ? safeUrl(url) : null;
  if (!safe || !(isOutbound(safe) || safe.startsWith('/'))) return null;
  return { label: label.trim().slice(0, 200), url: safe };
}

/**
 * The API's ending for the browser or the flash, with the two spec 080 parts made safe: `body_html` through
 * `html` (the site's sanitizer, `sanitizeEndingHtml` of sanitize.ts; without one the body is dropped and the plain
 * message shows) and `button` checked, then passed through `button` when given (a demo site's `demoButton`). An
 * ending without the two properties (an older API) is returned as it is.
 */
export function safeEnding(ending: ApiEnding | null | undefined, html?: (dirty: string) => string, button?: (b: EndingButton) => EndingButton): ApiEnding | null {
  if (!ending || typeof ending !== 'object') return null;
  const out: ApiEnding = { ...ending };
  if ('body_html' in ending) out.body_html = (typeof ending.body_html === 'string' && html ? html(ending.body_html).trim() : '') || null;
  if ('button' in ending) {
    const checked = endingButton(ending.button);
    out.button = checked && button ? endingButton(button(checked)) : checked;
  }
  // step 2: a page that may not be followed is answered as none, so the ending shows in place
  if ('page' in ending) out.page = endingPage(ending.page);
  return out;
}

/**
 * An ending's rich text as the form component puts it on the page (`v-html` / `{@html}`): through
 * `sanitizeEndingBody` of `@loomwork-cms/forms` right here, whatever the route did (the shared allowlist, with no
 * dependencies, safe in the browser), then with its headings one level down, because the ending's title is an `h3`
 * in these starters: `h3` and `h4` become `h4` and `h5`. The sanitizer writes every tag itself and escapes all
 * other text, so the four heading tags can be replaced as plain strings. Empty when nothing allowed is left.
 */
export function endingBodyHtml(html: unknown): string {
  if (typeof html !== 'string' || !html) return '';
  return sanitizeEndingBody(html)
    .trim()
    .replace(/<(\/?)h4>/g, '<$1h5>')
    .replace(/<(\/?)h3>/g, '<$1h4>');
}

/**
 * What to show after a submit. Title and message as `endingToShow` gives them (the API's, else the definition's);
 * the body and the button only from the API's answer, where the variables are filled in: a definition's own `body`
 * and `button` still hold `{variables}` and are never rendered. `fromApi` must have been through `safeEnding`
 * (the site's submit route does that).
 */
export function endingView(def: FormDefinition, state: FormState, fromApi?: ApiEnding | null): EndingView {
  const e = endingToShow(def, state, fromApi);
  const body = typeof fromApi?.body_html === 'string' ? fromApi.body_html.trim() : '';
  const page = endingPage(fromApi?.page);
  return {
    title: e.title ?? 'Thank you',
    message: e.message ?? '',
    body_html: body || null,
    button: endingButton(fromApi?.button),
    ...(e.redirect_url && { redirect_url: e.redirect_url }),
    ...(page && { page }),
  };
}

// =============================================================================
// The site's submit route (server)
// =============================================================================

export interface FormsApi {
  // The client types the body as its two submission shapes; this module builds one of them.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  submit(key: string, body: any, visitor?: FormVisitor): Promise<{ received: boolean; ending?: ApiEnding | null }>;
}

/** The visitor behind a submission the site server sends on: their address and browser (the client's VisitorOptions). */
export interface FormVisitor {
  visitorIp?: string;
  visitorUserAgent?: string;
}

/**
 * The visitor from a platform-controlled address (never a client-set IP header). The API uses them (on requests with
 * a key) for its per-visitor rate limit, Turnstile and the stored entry; without them every visitor looks like the
 * site server. Pass `connection` from the framework (`getRequestIP` / `getClientAddress`) and the site's env.
 */
export function formVisitor(
  get: (name: string) => string | null | undefined,
  opts: { connection?: string | null; env?: VisitorIpEnv } = {}
): FormVisitor {
  const out: FormVisitor = {};
  const ip = visitorIp({
    connection: opts.connection,
    xForwardedFor: get('x-forwarded-for'),
    cfConnectingIp: get('cf-connecting-ip'),
    env: opts.env,
  });
  if (ip) out.visitorIp = ip;
  const ua = get('user-agent')?.trim();
  if (ua) out.visitorUserAgent = ua.slice(0, 500);
  return out;
}

export type SubmitResult =
  | { status: 200; body: { ok: true; ending: ApiEnding | null } }
  | { status: number; body: { ok: false; code: string; message: string; errors?: Record<string, string> } };

const MESSAGES: Record<string, string> = {
  VALIDATION_ERROR: 'Please check the highlighted fields.',
  TURNSTILE_FAILED: 'The spam check did not pass. Please complete it again and resend.',
  FORM_CLOSED: 'This form is closed and no longer accepts responses.',
  RATE_LIMITED: 'Too many messages from your network in a short time. Please wait a few minutes and try again.',
  NOT_FOUND: 'This form is not available.',
  BAD_REQUEST: 'The form could not be read. Please reload the page and try again.',
  UNAVAILABLE: 'We could not send your response just now. Please try again in a few minutes.',
};

const fail = (status: number, code: string, errors?: Record<string, string>): SubmitResult => ({
  status,
  body: { ok: false, code, message: MESSAGES[code] ?? MESSAGES.UNAVAILABLE!, ...(errors && { errors }) },
});

const str = (v: unknown, max: number) => (typeof v === 'string' ? v.slice(0, max) : undefined);

/** Map an API error (LoomworkError: status, code, body) to the site's answer. */
export function mapSubmitError(e: unknown): SubmitResult {
  const err = e as { status?: number; code?: string; body?: { code?: string; details?: { errors?: Record<string, string[] | string> } } };
  const status = typeof err?.status === 'number' ? err.status : 0;
  const code = err?.code ?? err?.body?.code;
  if (status === 422 || code === 'VALIDATION_ERROR') {
    const raw = err.body?.details?.errors ?? {};
    const errors = Object.fromEntries(Object.entries(raw).map(([k, v]) => [k, Array.isArray(v) ? String(v[0] ?? 'Invalid value') : String(v)]));
    return fail(422, 'VALIDATION_ERROR', errors);
  }
  if (status === 403 && code === 'TURNSTILE_FAILED') return fail(403, 'TURNSTILE_FAILED');
  if (status === 409 || code === 'FORM_CLOSED') return fail(409, 'FORM_CLOSED');
  if (status === 429) return fail(429, 'RATE_LIMITED');
  if (status === 404) return fail(404, 'NOT_FOUND');
  return fail(502, 'UNAVAILABLE');
}

export interface SubmitOptions {
  /**
   * Sanitizes an ending's rich text (spec 080) before it leaves the server: pass `sanitizeEndingHtml` from
   * sanitize.ts (not imported here, because the browser imports this module). Without it the body is dropped and
   * the ending shows its plain message.
   */
  endingHtml?: (dirty: string) => string;
  /** Rewrites an ending's (checked) button: a demo site passes `demoButton` from demo.ts. */
  endingButton?: (button: EndingButton) => EndingButton;
}

/**
 * Forward a browser submission to the CMS. Builder forms send `{ answers, hidden, ... }`; the built-in
 * contact form (`legacy: true`) sends the spec 052 body. The honeypot (`website`) is passed through untouched:
 * the API accepts a filled one with 202 and drops it, so bots learn nothing. The ending in the answer has been
 * through `safeEnding`.
 */
export async function submitForm(api: FormsApi, key: string, raw: unknown, visitor?: FormVisitor, opts: SubmitOptions = {}): Promise<SubmitResult> {
  if (!FORM_KEY.test(key)) return fail(404, 'NOT_FOUND');
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return fail(400, 'BAD_REQUEST');
  const b = raw as Record<string, unknown>;
  const answers = b.answers;
  if (!answers || typeof answers !== 'object' || Array.isArray(answers)) return fail(400, 'BAD_REQUEST');
  if (JSON.stringify(answers).length > 100_000) return fail(400, 'BAD_REQUEST');
  const common = {
    ...(str(b.page_url, 2000) && { page_url: str(b.page_url, 2000) }),
    ...(str(b.turnstile_token, 4096) && { turnstile_token: str(b.turnstile_token, 4096) }),
    website: str(b.website, 500) ?? '',
  };
  let body: Record<string, unknown>;
  if (b.legacy === true) {
    const a = answers as Record<string, unknown>;
    const fields: Record<string, string> = {};
    for (const [k, v] of Object.entries(a)) {
      if (['name', 'email', 'message'].includes(k) || typeof v !== 'string' || !v) continue;
      if (Object.keys(fields).length < 20) fields[k.slice(0, 40)] = v.slice(0, 1000);
    }
    body = {
      ...(str(a.name, 200) && { name: str(a.name, 200) }),
      email: str(a.email, 320) ?? '',
      message: str(a.message, 5000) ?? '',
      ...(Object.keys(fields).length && { fields }),
      ...common,
    };
  } else {
    const hidden: Record<string, string> = {};
    if (b.hidden && typeof b.hidden === 'object' && !Array.isArray(b.hidden)) {
      for (const [k, v] of Object.entries(b.hidden as Record<string, unknown>)) if (typeof v === 'string') hidden[k.slice(0, 40)] = v.slice(0, 500);
    }
    body = {
      answers,
      ...(Object.keys(hidden).length && { hidden }),
      ...(str(b.started_token, 4096) && { started_token: str(b.started_token, 4096) }),
      ...common,
    };
  }
  try {
    const receipt = await (visitor && Object.keys(visitor).length ? api.submit(key, body, visitor) : api.submit(key, body));
    return { status: 200, body: { ok: true, ending: safeEnding(receipt?.ending, opts.endingHtml, opts.endingButton) } };
  } catch (e) {
    return mapSubmitError(e);
  }
}

/** A published form from the API (client.forms.get) as the page receives it. */
export function toFormPayload(form: {
  key: string;
  name: string;
  definition: unknown;
  settings?: { turnstile?: boolean; closed?: boolean; closed_message?: string | null };
  started_token?: string;
}, opts: { files?: FormFilesMode } = {}): FormPayload {
  const def = form.definition as FormDefinition;
  return {
    key: form.key,
    name: form.name,
    definition: { ...def, fields: (def?.fields ?? []).filter((f) => !f.admin_only) },
    settings: { turnstile: form.settings?.turnstile ?? false, closed: form.settings?.closed ?? false, closed_message: form.settings?.closed_message ?? null },
    ...(form.started_token && { started_token: form.started_token }),
    ...(opts.files && opts.files !== 'off' && { files: opts.files }),
  };
}

// =============================================================================
// Controls (shared by the Vue and Svelte renderers)
// =============================================================================

export type Control =
  | 'input'
  | 'textarea'
  | 'radios'
  | 'checkboxes'
  | 'select'
  | 'checkbox'
  | 'parts'
  | 'output'
  | 'file'
  | 'statement'
  | 'heading';

/** Which native control renders a field. */
export function controlFor(f: Field): Control {
  switch (f.type) {
    case 'long_text':
      return 'textarea';
    case 'single_choice':
    case 'yes_no':
    case 'rating':
    case 'nps':
    case 'scale':
      return 'radios';
    case 'multi_choice':
      return 'checkboxes';
    case 'dropdown':
      return 'select';
    case 'consent':
      return 'checkbox';
    case 'name':
    case 'address':
      return 'parts';
    case 'calculation':
      return 'output';
    case 'file':
      return 'file';
    case 'statement':
      return 'statement';
    case 'heading':
    case 'section':
      return 'heading';
    default:
      return 'input';
  }
}

/** The `type` attribute of an <input>. */
export function inputType(f: Field): string {
  return { email: 'email', phone: 'tel', url: 'url', number: 'number', date: 'date', time: 'time' }[f.type as string] ?? 'text';
}

export function autocompleteFor(f: Field, part?: string): string | undefined {
  if (part) {
    return {
      prefix: 'honorific-prefix', first: 'given-name', middle: 'additional-name', last: 'family-name', suffix: 'honorific-suffix',
      line1: 'address-line1', line2: 'address-line2', city: 'address-level2', region: 'address-level1', postal_code: 'postal-code', country: 'country-name',
    }[part];
  }
  if (f.type === 'email') return 'email';
  if (f.type === 'phone') return 'tel';
  if (f.type === 'url') return 'url';
  if (f.type === 'short_text' && /^(full_)?name$/.test(f.key)) return 'name';
  if (f.type === 'short_text' && /company|organi[sz]ation/.test(f.key)) return 'organization';
  return undefined;
}

export const PART_LABELS: Record<string, string> = {
  prefix: 'Title', first: 'First name', middle: 'Middle name', last: 'Last name', suffix: 'Suffix',
  line1: 'Address', line2: 'Address line 2 (optional)', city: 'City', region: 'State, province or region', postal_code: 'Postal code', country: 'Country',
};

/** The sub-fields of a name or address field. */
export function partsFor(f: Field): string[] {
  if (f.type === 'name') return f.parts?.length ? f.parts : ['first', 'last'];
  if (f.type === 'address') return f.parts?.length ? f.parts : ['line1', 'line2', 'city', 'region', 'postal_code', 'country'];
  return [];
}

/** Radio and select choices for every choice-like field, as strings (yes/no and scales included). */
export function choicesFor(f: Field): Array<{ value: string; label: string }> {
  switch (f.type) {
    case 'yes_no':
      return [{ value: 'true', label: 'Yes' }, { value: 'false', label: 'No' }];
    case 'rating':
      return range(1, f.max ?? 5).map((n) => ({ value: String(n), label: `${n} of ${f.max ?? 5}` }));
    case 'nps':
      return range(0, 10).map((n) => ({ value: String(n), label: String(n) }));
    case 'scale':
      return range(f.min ?? 1, f.max ?? 10).map((n) => ({ value: String(n), label: String(n) }));
    default:
      return (f.options ?? []).map((o) => ({ value: o.value, label: o.label }));
  }
}

const range = (a: number, b: number) => (b >= a && b - a <= 100 ? Array.from({ length: b - a + 1 }, (_, i) => a + i) : []);

/** A radio or select value back to the answer's type. */
export function fromChoice(f: Field, value: string): unknown {
  if (f.type === 'yes_no') return value === 'true';
  if (f.type === 'rating' || f.type === 'nps' || f.type === 'scale') return Number(value);
  return value;
}

/** The answer as the control's string value, for `checked` and `selected`. */
export function choiceValue(v: unknown): string {
  return v === undefined || v === null ? '' : String(v);
}

/** ids for a field's control, help and error, so errors are linked with aria-describedby. */
export function fieldIds(formKey: string, f: Field) {
  const id = `lwf-${formKey}-${f.key}`;
  return { id, help: `${id}-help`, error: `${id}-error` };
}

export function describedBy(formKey: string, f: Field, error?: string): string | undefined {
  const ids = fieldIds(formKey, f);
  const out = [f.help ? ids.help : '', error ? ids.error : ''].filter(Boolean).join(' ');
  return out || undefined;
}

// =============================================================================
// Browser → the site's own routes (the CMS key stays on the server)
// =============================================================================

export const submitPath = (key: string) => `/api/forms/${encodeURIComponent(key)}/submit`;
export const uploadPath = (key: string, field: string) => `/api/forms/${encodeURIComponent(key)}/files?field=${encodeURIComponent(field)}`;

export type UploadOutcome = { ok: true; file: FormUpload } | { ok: false; message: string; aborted?: boolean };

/**
 * Upload one file to the site's own route (never to the CMS), reporting progress. `XMLHttpRequest`, because its
 * `upload.onprogress` is the only upload progress every current browser has. `abort()` on the returned handle
 * stops it. What the route answers is checked for shape only: the API decides whether the file is there.
 */
export function uploadFormFile(key: string, field: string, file: Blob & { name?: string }, onProgress?: (percent: number) => void): { done: Promise<UploadOutcome>; abort: () => void } {
  const xhr = new XMLHttpRequest();
  const done = new Promise<UploadOutcome>((resolve) => {
    const failed = (status: number, body: unknown): UploadOutcome => {
      const message = (body as { message?: unknown } | null)?.message;
      if (typeof message === 'string' && message) return { ok: false, message: message.slice(0, 500) };
      return { ok: false, message: status === 413 ? FILE_TOO_LARGE : status === 429 ? FILE_RATE_LIMITED : FILE_UPLOAD_FAILED };
    };
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable && e.total > 0) onProgress?.(Math.min(100, Math.round((e.loaded / e.total) * 100)));
    };
    xhr.onload = () => {
      let body: unknown = null;
      try {
        body = JSON.parse(xhr.responseText);
      } catch {
        body = null;
      }
      const got = (body as { ok?: unknown; file?: unknown } | null) ?? {};
      resolve(xhr.status === 200 && got.ok === true && isFormUpload(got.file) ? { ok: true, file: got.file } : failed(xhr.status, body));
    };
    xhr.onerror = () => resolve({ ok: false, message: 'The file could not be uploaded. Please check your connection and try again.' });
    xhr.onabort = () => resolve({ ok: false, message: '', aborted: true });
    const body = new FormData();
    body.append('file', file, file.name || 'file');
    xhr.open('POST', uploadPath(key, field));
    xhr.setRequestHeader('Accept', 'application/json');
    xhr.send(body);
  });
  return { done, abort: () => xhr.abort() };
}
export const eventsPath = (key: string) => `/api/forms/${encodeURIComponent(key)}/events`;

export async function postSubmission(key: string, body: SiteSubmission, doFetch: typeof fetch = fetch): Promise<SubmitResult['body']> {
  try {
    const res = await doFetch(submitPath(key), { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    const json = (await res.json().catch(() => null)) as SubmitResult['body'] | null;
    return json && typeof json.ok === 'boolean' ? json : { ok: false, code: 'UNAVAILABLE', message: MESSAGES.UNAVAILABLE! };
  } catch {
    return { ok: false, code: 'UNAVAILABLE', message: 'You seem to be offline. Please check your connection and try again.' };
  }
}

/** `view` and `start` funnel events (spec 053). Fire and forget. */
export function sendFormEvent(key: string, type: 'view' | 'start', doFetch: typeof fetch = fetch): void {
  doFetch(eventsPath(key), { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ type }), keepalive: true }).catch(() => {});
}

/** The site's events route: forward a valid event, never fail the page. */
export async function forwardFormEvent(api: { event(key: string, type: 'view' | 'start'): Promise<void> }, key: string, raw: unknown): Promise<{ status: number }> {
  const type = (raw as { type?: unknown } | null)?.type;
  if (!FORM_KEY.test(key) || (type !== 'view' && type !== 'start')) return { status: 400 };
  try {
    await api.event(key, type);
  } catch {
    /* counters are best effort */
  }
  return { status: 202 };
}
