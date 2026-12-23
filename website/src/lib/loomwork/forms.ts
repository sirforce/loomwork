/**
 * CMS forms on the site (spec 053): the step-by-step state machine both renderers use, the built-in contact form
 * for CMS versions without the form builder, and the server side of the submit proxy, which calls the forms API
 * with the server-held key so keys never reach the browser. Framework-neutral and free of Node APIs: the
 * browser imports the state machine, the server the handlers.
 */
import {
  cleanAnswers,
  endingFor,
  isDisplay,
  nextStep,
  pathFor,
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
import type { FormAnswersSubmission, FormEnding, FormEndingButton, FormReceipt, FormSubmission } from '@loomwork-cms/client';
import { endingPage, type EndingPage } from './form-result';
import { safeUrl } from './urls';
import { visitorForwardHeaders, type VisitorIpOptions } from './visitor-ip';

export type { FormDefinition, Field, Answers, Hidden, Step, Ending };

export const FORM_KEY = /^[a-z0-9-]{1,40}$/;
export const CONTACT_FORM = 'contact';

export interface PublicFormSettings {
  turnstile?: boolean;
  closed?: boolean;
  closed_message?: string | null;
}

/** What a page needs to render a form; `legacy` means the built-in contact form, posted with the spec 052 body. */
export interface SiteForm {
  key: string;
  name: string;
  definition: FormDefinition;
  settings: PublicFormSettings;
  started_token: string | null;
  legacy: boolean;
  /** LOOMWORK_DEMO_FILES=true: file fields show a file picker for demonstration; the chosen file is never sent. */
  demo_files?: boolean;
}

/** The built-in contact form, used when the CMS has no published `contact` form (or predates the builder). */
export const FALLBACK_CONTACT: FormDefinition = {
  version: 1,
  layout: 'single',
  fields: [
    { key: 'name', type: 'short_text', label: 'Your name', validation: { max_length: 200 } },
    { key: 'email', type: 'email', label: 'Email', required: true },
    { key: 'message', type: 'long_text', label: 'Message', required: true, validation: { max_length: 5000 } },
  ],
  endings: [{ id: 'sent', title: 'Thank you', message: 'Your message has been sent. We will reply by email.' }],
};

export function fallbackForm(key = CONTACT_FORM): SiteForm {
  return { key, name: 'Contact', definition: FALLBACK_CONTACT, settings: { turnstile: true }, started_token: null, legacy: true };
}

// =============================================================================
// State machine (browser and tests)
// =============================================================================

export interface FormState {
  def: FormDefinition;
  /** Steps visited, the current one last (Back pops it). */
  history: string[];
  answers: Answers;
  hidden: Hidden;
  errors: Record<string, string>;
  /** The form shows file pickers for demonstration (`SiteForm.demo_files`): the wording of a blocked file field. */
  demoFiles?: boolean;
}

/** Values for `hidden` fields with `source: "query"` (and their defaults), from the page's query string. */
export function hiddenFromQuery(def: FormDefinition, search: string | URLSearchParams): Hidden {
  const params = typeof search === 'string' ? new URLSearchParams(search) : search;
  const out: Hidden = {};
  for (const f of def.fields) {
    if (f.type !== 'hidden') continue;
    const v = f.source === 'query' ? params.get(f.key) : null;
    if (v !== null && v !== '') out[f.key] = v.slice(0, 500);
    else if (f.default !== undefined && f.default !== null) out[f.key] = String(f.default);
  }
  return out;
}

/** Field defaults as initial answers. */
function defaults(def: FormDefinition): Answers {
  const out: Answers = {};
  for (const f of def.fields) if (f.default !== undefined && f.type !== 'hidden' && !isDisplay(f)) out[f.key] = f.default;
  return out;
}

export function initialState(def: FormDefinition, hidden: Hidden = {}, demoFiles = false): FormState {
  const answers = defaults(def);
  const first = pathFor(def, answers, hidden).steps[0] ?? stepsFor(def)[0]?.id ?? 'all';
  return { def, history: [first], answers, hidden, errors: {}, ...(demoFiles && { demoFiles: true }) };
}

export const currentStep = (s: FormState): string => s.history[s.history.length - 1]!;

export function stepById(def: FormDefinition, id: string): Step | undefined {
  return stepsFor(def).find((x) => x.id === id);
}

/**
 * The fields each step displays: the engine's steps, plus calculation fields (read-only, so the engine leaves them
 * out of generated steps) placed after the field before them in the definition. One page shows every field.
 */
export function layoutSteps(def: FormDefinition): Step[] {
  const steps = stepsFor(def).map((s) => ({ ...s, fields: [...s.fields] }));
  const placed = new Set(steps.flatMap((s) => s.fields));
  let prev: string | null = null;
  for (const f of def.fields) {
    if (f.type === 'calculation' && !f.admin_only && !placed.has(f.key)) {
      const step = (prev && steps.find((s) => s.fields.includes(prev!))) ?? steps[steps.length - 1];
      if (step) {
        const at = prev ? step.fields.indexOf(prev) + 1 : step.fields.length;
        step.fields.splice(at, 0, f.key);
        placed.add(f.key);
      }
    }
    if (placed.has(f.key)) prev = f.key;
  }
  return steps;
}

/** Keys of the fields shown on the current step (show_if applied). */
export function shownOnStep(s: FormState, stepId = currentStep(s)): string[] {
  const step = layoutSteps(s.def).find((x) => x.id === stepId);
  if (!step) return [];
  const visible = new Set(visibleFields(s.def, s.answers, s.hidden).map((f) => f.key));
  return step.fields.filter((k) => visible.has(k));
}

/** Is the current step the last before submitting? */
export function isLastStep(s: FormState): boolean {
  return nextStep(s.def, currentStep(s), s.answers, s.hidden).type === 'end';
}

/** "Step 2 of 4" along the path this respondent is taking. */
export function progress(s: FormState): { current: number; total: number } {
  const path = pathFor(s.def, s.answers, s.hidden).steps;
  const at = path.indexOf(currentStep(s));
  const current = at >= 0 ? at + 1 : s.history.length;
  return { current, total: Math.max(path.length, current) };
}

/** The note where a file upload would go: the site has no upload path. */
export const FILE_NOTE = 'File uploads are not available on this site.';
/** The note, and the error, of a required file field: nobody can answer it here, so the form cannot be sent. */
export const FILE_BLOCKED = 'This form asks for a file, and this site cannot take files. It cannot be sent from here.';
/**
 * Demonstration mode (`LOOMWORK_DEMO_FILES=true`, `SiteForm.demo_files`): a file field shows a real file picker,
 * and the chosen file stays in the browser. The input has no `name` and no `data-lw-input`, so neither a form post
 * nor the script ever sends anything about it; nothing is submitted for the field.
 */
export const FILE_DEMO_NOTE = 'Demonstration only: the file you choose is not uploaded or kept.';
/** A required file field in demonstration mode: the API needs a real upload, so the form still cannot be sent. */
export const FILE_DEMO_BLOCKED = 'This form requires a file, and this site only demonstrates the file picker. It cannot be sent from here. (The owner of the form can make the field optional.)';

const NO_CONTROL = new Set(['hidden', 'calculation', 'heading', 'section', 'statement', 'file']);

/** Does the page render a control for this field, which an error can be shown at and focus can move to? */
export function hasControl(f: Field | undefined): boolean {
  return !!f && !f.admin_only && !NO_CONTROL.has(f.type);
}

/** Errors as this site shows them: one on a file field means the form cannot be sent here, and says so. */
function siteErrors(def: FormDefinition, errors: Record<string, string>, demoFiles = false): Record<string, string> {
  const files = new Set(def.fields.filter((f) => f.type === 'file').map((f) => f.key));
  const blocked = demoFiles ? FILE_DEMO_BLOCKED : FILE_BLOCKED;
  return Object.fromEntries(Object.entries(errors).map(([k, m]) => [k, files.has(k) ? blocked : m]));
}

const sentence = (s: string) => (/[.!?…]$/.test(s.trim()) ? s.trim() : `${s.trim()}.`);

/**
 * What the form's alert says about these errors. Errors on fields with a control are shown at the field, so they
 * only get `lead` ("Please correct the highlighted answers."). Errors on fields without one (a file field, a hidden
 * or calculated field, a key the form does not have) can be shown nowhere else, so they are always put in words
 * here. With no errors at all, `lead` alone.
 */
export function alertMessage(def: FormDefinition, errors: Record<string, string>, lead = ''): string {
  const byKey = new Map(def.fields.map((f) => [f.key, f]));
  const keys = Object.keys(errors);
  if (!keys.length) return lead;
  const out: string[] = [];
  if (lead && keys.some((k) => hasControl(byKey.get(k)))) out.push(lead);
  const file = keys.find((k) => byKey.get(k)?.type === 'file');
  if (file) out.push(errors[file]!);
  for (const k of keys) {
    const f = byKey.get(k);
    if (!hasControl(f) && f?.type !== 'file') out.push(sentence(`${f?.label ?? k}: ${errors[k]}`));
  }
  return out.join(' ');
}

export function setAnswer(s: FormState, key: string, value: unknown): FormState {
  const errors = { ...s.errors };
  delete errors[key];
  return { ...s, answers: { ...s.answers, [key]: value }, errors };
}

/** Next: validate the step; on success follow jump rules (`next`), or report that the form is ready to submit. */
export function goNext(s: FormState): { state: FormState; done: boolean } {
  const step = currentStep(s);
  // a required file field has no control to answer it with: it blocks, with a message that says why
  const errors = siteErrors(s.def, validateStep(s.def, step, s.answers, s.hidden), s.demoFiles);
  if (Object.keys(errors).length) return { state: { ...s, errors }, done: false };
  const next = nextStep(s.def, step, s.answers, s.hidden);
  if (next.type === 'end' || s.history.includes(next.id)) return { state: { ...s, errors: {} }, done: true };
  return { state: { ...s, history: [...s.history, next.id], errors: {} }, done: false };
}

export function goBack(s: FormState): FormState {
  return s.history.length > 1 ? { ...s, history: s.history.slice(0, -1), errors: {} } : s;
}

/** Calculated values (read-only `calculation` fields) for the current answers. */
export function calculations(s: FormState): Record<string, unknown> {
  const clean = cleanAnswers(s.def, s.answers, s.hidden);
  const out: Record<string, unknown> = {};
  for (const f of s.def.fields) if (f.type === 'calculation' && clean[f.key] !== undefined) out[f.key] = clean[f.key];
  return out;
}

/**
 * Show errors the server returned: go back to the first step on the path with an error (the history is cut
 * there, so Next works again from that point).
 */
export function withServerErrors(s: FormState, fromServer: Record<string, string>): FormState {
  const errors = siteErrors(s.def, fromServer, s.demoFiles);
  const path = pathFor(s.def, s.answers, s.hidden).steps;
  const stepWithError = path.find((id) => stepById(s.def, id)?.fields.some((k) => errors[k]));
  if (!stepWithError) return { ...s, errors };
  const at = s.history.indexOf(stepWithError);
  const history = at >= 0 ? s.history.slice(0, at + 1) : [...s.history, stepWithError];
  return { ...s, history, errors };
}

/** The ending to show: the API's, else the engine's choice (legacy forms get their own). */
export function endingToShow(s: FormState, fromApi?: Partial<FormEnding> | null): Ending {
  if (fromApi && (fromApi.title || fromApi.message)) {
    // title, message and redirect only: the rendered body, button and page are read by `endingView`
    const { redirect_url, body_html: _body, button: _button, page: _page, ...rest } = fromApi;
    return { ...rest, id: fromApi.id ?? 'api', ...(redirect_url && { redirect_url }) };
  }
  return endingFor(s.def, s.answers, s.hidden);
}

// =============================================================================
// Endings with content (spec 080): rich text and a button, rendered by the API
// =============================================================================

/** An ending's button, as the API answers it. */
export type EndingButton = FormEndingButton;

/**
 * What a site shows in place of the form. `body_html` comes from the API's answer (`FormEnding.body_html`, absent
 * from an API older than spec 080), never from the definition's raw `body`.
 */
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

/** A link in an ending that leaves the site (http or https): it gets rel="noopener noreferrer". */
export const isOutbound = (url: string) => /^https?:\/\//i.test(url);

/** An ending's button when it is safe to render: a label, and an http(s) URL or a path that starts with one `/`. */
export function endingButton(raw: unknown): EndingButton | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const { label, url } = raw as { label?: unknown; url?: unknown };
  if (typeof label !== 'string' || !label.trim()) return null;
  const safe = safeUrl(url);
  if (!safe || !(isOutbound(safe) || safe.startsWith('/'))) return null;
  return { label: label.trim().slice(0, 200), url: safe };
}

/**
 * The API's ending for the browser or the flash, with the two spec 080 parts made safe: `body_html` through
 * `html` (the site's sanitizer, `sanitizeEndingHtml` of html.ts; without one the body is dropped and the plain
 * message shows) and `button` checked, then passed through `button` when given (a demo site's `demoButton`). An
 * ending without the two properties (an older API) is returned as it is.
 */
export function safeEnding<T extends object>(ending: T | null | undefined, html?: (dirty: string) => string, button?: (b: EndingButton) => EndingButton): T | null {
  if (!ending || typeof ending !== 'object') return null;
  const e = ending as T & { body_html?: unknown; button?: unknown };
  const out: Record<string, unknown> = { ...e };
  if ('body_html' in e) out.body_html = (typeof e.body_html === 'string' && html ? html(e.body_html).trim() : '') || null;
  if ('button' in e) {
    const checked = endingButton(e.button);
    out.button = checked && button ? endingButton(button(checked)) : checked;
  }
  // step 2: a page that may not be followed is answered as none, so the ending shows in place
  if ('page' in e) out.page = endingPage((e as { page?: unknown }).page);
  return out as T;
}

/**
 * What to show after a submit. Title and message as `endingToShow` gives them (the API's, else the definition's);
 * the body and the button only from the API's answer, where the variables are filled in: a definition's own `body`
 * and `button` still hold `{variables}` and are never rendered. `fromApi` must have been through `safeEnding`.
 */
export function endingView(s: FormState, fromApi?: Partial<FormEnding> | null): EndingView {
  const e = endingToShow(s, fromApi);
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

/** What the browser posts to the site's own submit route. */
export interface SiteSubmission {
  answers: Answers;
  hidden?: Hidden;
  page_url?: string;
  started_token?: string | null;
  turnstile_token?: string;
  website?: string;
  legacy?: boolean;
}

export function submission(s: FormState, extra: { page_url?: string; started_token?: string | null; turnstile_token?: string; website?: string; legacy?: boolean }): SiteSubmission {
  const answers = cleanAnswers(s.def, s.answers, s.hidden);
  for (const f of s.def.fields) if (f.type === 'calculation' || f.type === 'hidden') delete answers[f.key];
  return {
    answers,
    ...(Object.keys(s.hidden).length && { hidden: s.hidden }),
    ...(extra.page_url && { page_url: extra.page_url }),
    ...(extra.started_token && { started_token: extra.started_token }),
    ...(extra.turnstile_token && { turnstile_token: extra.turnstile_token }),
    website: extra.website ?? '',
    ...(extra.legacy && { legacy: true }),
  };
}

// =============================================================================
// Server: loading forms and proxying submissions
// =============================================================================

/** The parts of `@loomwork-cms/client` the handlers use (so tests can pass a fake). */
export interface FormsClient {
  forms: {
    getOrNull(key: string): Promise<{ key: string; name: string; definition: unknown; settings: PublicFormSettings; started_token: string } | null>;
    submit(key: string, body: FormAnswersSubmission | FormSubmission): Promise<FormReceipt>;
    event(key: string, type: 'view' | 'start'): Promise<unknown>;
  };
  /** Set by the site from LOOMWORK_DEMO_FILES=true: the forms it loads show file pickers for demonstration. */
  demoFiles?: boolean;
}

type ApiErrorLike = { status?: number; code?: string; message?: string; body?: unknown };

/**
 * A form for a page: the published CMS form, or for `contact` the built-in one when the CMS has none or can't be
 * reached. Other keys give null (a 404).
 */
export async function loadForm(client: FormsClient, key: string): Promise<SiteForm | null> {
  if (!FORM_KEY.test(key)) return null;
  try {
    const form = await client.forms.getOrNull(key);
    if (form && form.definition && Array.isArray((form.definition as FormDefinition).fields)) {
      const definition = form.definition as FormDefinition;
      return {
        key: form.key ?? key,
        name: form.name ?? key,
        definition: { ...definition, fields: definition.fields.filter((f: Field) => !f.admin_only) },
        settings: form.settings ?? {},
        started_token: form.started_token ?? null,
        legacy: false,
        ...(client.demoFiles && { demo_files: true }),
      };
    }
  } catch (e) {
    if (key !== CONTACT_FORM) throw e;
  }
  return key === CONTACT_FORM ? fallbackForm(key) : null;
}

export interface HandlerResult {
  status: number;
  body: Record<string, unknown>;
}

const MESSAGES: Record<number, string> = {
  400: 'Please check the form and try again.',
  403: 'The spam check did not pass. Please complete it again and resend.',
  404: 'This form is not available.',
  409: 'This form is closed and no longer accepts responses.',
  413: 'That is too much to send in one go. Please shorten your answers.',
  429: 'Too many submissions from your network. Please wait a few minutes and try again.',
};

/** `{ field: ["message"] }` from a 422 into `{ field: "message" }`. */
export function fieldErrors(body: unknown): Record<string, string> {
  const details = (body as { details?: { errors?: unknown }; errors?: unknown } | null)?.details?.errors ?? (body as { errors?: unknown } | null)?.errors;
  const out: Record<string, string> = {};
  if (!details || typeof details !== 'object') return out;
  for (const [k, v] of Object.entries(details as Record<string, unknown>)) {
    const msg = Array.isArray(v) ? v.find((x) => typeof x === 'string') : typeof v === 'string' ? v : null;
    if (msg) out[k] = msg;
  }
  return out;
}

/** Map an error from the forms API to a response for the browser (never echoing keys or internals). */
export function mapSubmitError(e: unknown): HandlerResult {
  const err = (e ?? {}) as ApiErrorLike;
  const status = typeof err.status === 'number' ? err.status : 0;
  const code = err.code ?? (err.body as { code?: string } | undefined)?.code;
  if (status === 422 || code === 'VALIDATION_ERROR') {
    return { status: 422, body: { ok: false, code: 'VALIDATION_ERROR', message: 'Please correct the highlighted answers.', errors: fieldErrors(err.body) } };
  }
  if (status === 403) return { status: 403, body: { ok: false, code: code ?? 'TURNSTILE_FAILED', message: MESSAGES[403] } };
  if (status === 409) {
    const message = (err.body as { message?: string } | undefined)?.message;
    return { status: 409, body: { ok: false, code: code ?? 'FORM_CLOSED', message: code === 'FORM_CLOSED' && message ? message : MESSAGES[409] } };
  }
  if (status === 429) return { status: 429, body: { ok: false, code: 'RATE_LIMITED', message: MESSAGES[429] } };
  if (status && MESSAGES[status]) return { status, body: { ok: false, code: code ?? 'ERROR', message: MESSAGES[status] } };
  return { status: 502, body: { ok: false, code: 'UNAVAILABLE', message: 'Your message could not be sent right now. Please try again in a few minutes.' } };
}

const str = (v: unknown, max: number) => (typeof v === 'string' ? v.slice(0, max) : '');

export interface SubmitOptions {
  /**
   * Sanitizes an ending's rich text (spec 080) before it leaves the server: pass `sanitizeEndingHtml` from html.ts
   * (not imported here, because the browser imports this module). Without it the body is dropped and the ending
   * shows its plain message.
   */
  endingHtml?: (dirty: string) => string;
  /** Rewrites an ending's (checked) button: a demo site passes `demoButton` from demo.ts. */
  endingButton?: (button: EndingButton) => EndingButton;
}

/**
 * The submit route: validates the request shape, then calls `client.forms.submit` with the builder body
 * `{ answers, hidden, page_url, started_token, turnstile_token, website }`, or for the built-in contact form the
 * spec 052 body `{ name, email, message, page_url, turnstile_token, website }`. The honeypot (`website`) is passed
 * through untouched: the API accepts and drops filled ones, so bots learn nothing. The ending in the answer has been
 * through `safeEnding`.
 */
export async function handleSubmit(client: FormsClient, key: string, raw: unknown, opts: SubmitOptions = {}): Promise<HandlerResult> {
  if (!FORM_KEY.test(key)) return { status: 404, body: { ok: false, code: 'NOT_FOUND', message: MESSAGES[404] } };
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { status: 400, body: { ok: false, code: 'BAD_REQUEST', message: MESSAGES[400] } };
  const b = raw as Record<string, unknown>;
  const answers = b.answers && typeof b.answers === 'object' && !Array.isArray(b.answers) ? (b.answers as Record<string, unknown>) : null;
  if (!answers) return { status: 400, body: { ok: false, code: 'BAD_REQUEST', message: MESSAGES[400] } };
  const common = {
    ...(str(b.page_url, 2000) && { page_url: str(b.page_url, 2000) }),
    ...(str(b.turnstile_token, 4096) && { turnstile_token: str(b.turnstile_token, 4096) }),
    website: str(b.website, 500),
  };
  let body: Record<string, unknown>;
  if (b.legacy === true) {
    if (key !== CONTACT_FORM) return { status: 404, body: { ok: false, code: 'NOT_FOUND', message: MESSAGES[404] } };
    body = { name: str(answers.name, 200), email: str(answers.email, 320), message: str(answers.message, 5000), ...common };
  } else {
    const hidden: Record<string, string> = {};
    if (b.hidden && typeof b.hidden === 'object') for (const [k, v] of Object.entries(b.hidden as Record<string, unknown>)) if (typeof v === 'string') hidden[k] = v.slice(0, 500);
    body = {
      answers,
      ...(Object.keys(hidden).length && { hidden }),
      ...(str(b.started_token, 2000) && { started_token: str(b.started_token, 2000) }),
      ...common,
    };
  }
  try {
    const receipt = await client.forms.submit(key, body as unknown as FormAnswersSubmission | FormSubmission);
    return { status: 200, body: { ok: true, ending: safeEnding(receipt?.ending, opts.endingHtml, opts.endingButton) } };
  } catch (e) {
    return mapSubmitError(e);
  }
}

/** The events route: `view` and `start` only; failures are ignored (counters are best-effort). */
export async function handleEvent(client: FormsClient, key: string, raw: unknown): Promise<HandlerResult> {
  const type = (raw as { type?: unknown } | null)?.type;
  if (!FORM_KEY.test(key) || (type !== 'view' && type !== 'start')) return { status: 400, body: { ok: false } };
  try {
    await client.forms.event(key, type);
  } catch {
    /* older CMS or the built-in form: nothing to count */
  }
  return { status: 202, body: { ok: true } };
}

/** The definition route: a fresh form (and started token) for pages rendered ahead of time. */
export async function handleFormDefinition(client: FormsClient, key: string): Promise<HandlerResult> {
  try {
    const form = await loadForm(client, key);
    return form ? { status: 200, body: { ok: true, form } } : { status: 404, body: { ok: false, code: 'NOT_FOUND', message: MESSAGES[404] } };
  } catch {
    return { status: 502, body: { ok: false, code: 'UNAVAILABLE', message: 'This form could not be loaded.' } };
  }
}

/**
 * Headers that let the API see the visitor (rate limits, Turnstile). Sends `X-Loomwork-Visitor-IP` from a
 * platform-controlled source (see visitor-ip.ts); keeps `X-Forwarded-For` for older API versions.
 */
export function forwardHeaders(
  get: (name: string) => string | null | undefined,
  opts: Omit<VisitorIpOptions, 'get'> = {}
): Record<string, string> {
  return visitorForwardHeaders({
    get,
    ...opts,
    env: opts.env ?? (typeof process !== 'undefined' ? (process.env as VisitorIpOptions['env']) : undefined),
  });
}
