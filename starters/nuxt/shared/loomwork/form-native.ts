/**
 * CMS forms without JavaScript (progressive enhancement). Every form is rendered with `method="post"` and an
 * `action` on this site's own submit route, so a submit that happens before the script has loaded (slow connection,
 * script error, JavaScript off) still posts, never puts what the visitor typed in a URL, and is handled here:
 *
 *  - the route reads the urlencoded body, rebuilds the form state (`_lw_state`: the step, earlier steps' answers,
 *    hidden values and the started token), validates the step with the same engine as the browser (`advance`), and
 *    either moves to the next step or submits through `submitForm` exactly as the script does;
 *  - it then answers 303 (post/redirect/get) to the page the form is on, with the result in a short-lived, signed,
 *    HttpOnly cookie scoped to that page: the errors and values (shown again with the message), the next step, or
 *    the ending (title, message, and since spec 080 its sanitized rich text and button; rich text too long for one
 *    cookie is compressed, and rich text that still does not fit is left out, so the ending shows its plain
 *    message). The page reads it into `form.native` (`withNative`). Nothing personal goes in a URL;
 *  - cross-site posts are refused (Sec-Fetch-Site / Origin), so another site can't submit in a visitor's name.
 *
 * File fields (spec 081, where the site takes files): the form posts as multipart, the file of the current step is
 * uploaded first (`NativeOptions.upload`), and its upload object is then carried like an answer: in the signed
 * flash, and from one post to the next in `_lw_files`, a value this server signed for this form. Uploads are never
 * read from `_lw_state`, which the browser writes.
 *
 * Multi-step forms step through on the server, one step per request; Back needs JavaScript (the browser's own Back
 * works). Framework-neutral and free of Node APIs (Web Crypto only).
 */
import { stepsFor, type Answers, type Field, type Hidden } from '@loomwork-cms/forms';
import type { EndingPage } from './form-result';
import {
  advance,
  alertMessage,
  choicesFor,
  controlFor,
  endingView,
  fileFields,
  fileProblem,
  fromChoice,
  initialState,
  isFormUpload,
  partsFor,
  stepFields,
  submission,
  submitForm,
  withServerErrors,
  type EndingButton,
  type FormPayload,
  type FormState,
  type FormUpload,
  type FormVisitor,
  type FormsApi,
} from './forms';
import type { UploadResult } from './form-upload';
import { sameOriginPath } from './url';

/** What the form's page shows after a submit without JavaScript (also the state the script starts from). */
export interface FormFlash {
  step?: string;
  /** Steps visited before it, for Back. */
  history?: string[];
  answers?: Answers;
  hidden?: Hidden;
  errors?: Record<string, string>;
  /** The message above the form (why it was not sent). */
  message?: string;
  /**
   * The ending. `body_html` (spec 080) is HTML that `handleNativeSubmit` sanitized before signing it; the form
   * component passes it through the shared allowlist once more where it is put on the page (`endingBodyHtml`).
   * `page` (step 2): without JavaScript the ending is shown in place, followed by a link to that page.
   */
  ending?: { title?: string; message?: string; body_html?: string; button?: EndingButton; page?: EndingPage };
}

/** What a rendered form needs for a submit without JavaScript (set by the page's server, see `withNative`). */
export interface NativeForm {
  /** The page to come back to (this page). */
  returnTo: string;
  flash?: FormFlash | null;
  /** The uploads among the flash's answers, signed for this form: the value of `_lw_files` (see `signFiles`). */
  files?: string;
}

/** The state the form markup carries for a submit without JavaScript (`_lw_state`). */
export interface NativeState {
  step?: string;
  history?: string[];
  answers?: Answers;
  hidden?: Hidden;
  started_token?: string;
}

export const STATE_FIELD = '_lw_state';
/** Uploaded files carried from one post to the next without JavaScript: `<payload>.<signature>` (see `signFiles`). */
export const FILES_FIELD = '_lw_files';
/** Turnstile can't run without JavaScript: said instead of "the spam check did not pass". */
export const NEEDS_SCRIPT = 'The spam check on this form needs JavaScript. Your answers are kept: please turn JavaScript on (or wait for the page to finish loading) and send again.';
export const RETURN_FIELD = '_lw_return';
/** How long the result of a submit is kept for the page (seconds). */
export const FLASH_MAX_AGE = 600;
const CHUNK = 3800;
const MAX_CHUNKS = 4;

export const flashCookieName = (key: string) => `lw_form_${key}`;

// =============================================================================
// Same-origin check
// =============================================================================

/**
 * Is this POST from a page of this site? Browsers send `Sec-Fetch-Site` and `Origin` on every POST; a cross-site
 * form post or fetch is refused. Requests without either (servers, scripts, tests) are not a forgery risk and pass.
 */
export function isSameOrigin(get: (name: string) => string | null | undefined): boolean {
  const site = get('sec-fetch-site');
  if (site && site !== 'same-origin' && site !== 'none') return false;
  const origin = get('origin');
  if (!origin) return true;
  if (origin === 'null') return false;
  let host: string;
  try {
    host = new URL(origin).host.toLowerCase();
  } catch {
    return false;
  }
  const hosts = [get('x-forwarded-host')?.split(',')[0], get('host')].map((h) => h?.trim().toLowerCase()).filter(Boolean);
  return hosts.includes(host);
}

// =============================================================================
// Signed cookie
// =============================================================================

const enc = new TextEncoder();
const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
let processKey: Uint8Array<ArrayBuffer> | null = null;

function b64url(bytes: Uint8Array): string {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromB64url(s: string): Uint8Array {
  const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}

async function hmac(secret: string, data: string): Promise<string> {
  // without a configured secret, a key for this process (flash values then live as long as the process)
  const raw: Uint8Array<ArrayBuffer> = secret ? enc.encode(`loomwork-form-flash:${secret}`) : (processKey ??= crypto.getRandomValues(new Uint8Array(32)));
  const key = await crypto.subtle.importKey('raw', raw, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return b64url(new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode(data))));
}

/** Marks a compressed payload (`~` is not a base64url character, so a plain payload never starts with it). */
const PACKED = 'z~';
type Streams = { CompressionStream?: new (format: 'deflate-raw') => TransformStream<Uint8Array, Uint8Array>; DecompressionStream?: new (format: 'deflate-raw') => TransformStream<Uint8Array, Uint8Array> };

async function pipe(bytes: Uint8Array, through: TransformStream<Uint8Array, Uint8Array>): Promise<Uint8Array> {
  const out = new Response(new Blob([bytes as Uint8Array<ArrayBuffer>]).stream().pipeThrough(through));
  return new Uint8Array(await out.arrayBuffer());
}

/**
 * The cookie payload for a flash: base64url JSON. An ending with rich text (up to 10,000 characters, which plain
 * would fill every chunk and crowd the request headers) is deflated first when it is too long for one cookie.
 */
async function pack(flash: FormFlash): Promise<string> {
  const json = enc.encode(JSON.stringify(flash));
  const plain = b64url(json);
  const { CompressionStream } = globalThis as Streams;
  if (!flash.ending?.body_html || plain.length <= CHUNK - 100 || !CompressionStream) return plain;
  try {
    const packed = PACKED + b64url(await pipe(json, new CompressionStream('deflate-raw')));
    return packed.length < plain.length ? packed : plain;
  } catch {
    return plain;
  }
}

async function unpack(payload: string): Promise<string> {
  if (!payload.startsWith(PACKED)) return new TextDecoder().decode(fromB64url(payload));
  const { DecompressionStream } = globalThis as Streams;
  if (!DecompressionStream) throw new Error('no DecompressionStream');
  return new TextDecoder().decode(await pipe(fromB64url(payload.slice(PACKED.length)), new DecompressionStream('deflate-raw')));
}

/** Sign a flash for one form: `<payload>.<signature>`, split into cookie-sized chunks. */
export async function signFlash(secret: string, key: string, flash: FormFlash): Promise<string[]> {
  const fits = (p: string) => p.length <= CHUNK * MAX_CHUNKS - 100;
  let payload = await pack(flash);
  // an ending's rich text that does not fit even compressed: the ending shows its plain message
  if (!fits(payload) && flash.ending?.body_html) {
    const { body_html: _dropped, ...ending } = flash.ending;
    payload = await pack({ ...flash, ending });
  }
  // far beyond any form's limits: keep the errors and the message, drop the values
  if (!fits(payload)) payload = await pack({ ...flash, answers: {} });
  const signed = `${payload}.${await hmac(secret, `${key}.${payload}`)}`;
  const out: string[] = [];
  for (let i = 0; i < signed.length; i += CHUNK) out.push(signed.slice(i, i + CHUNK));
  return out;
}

/** Read and verify a form's flash from its cookies; null when absent, tampered with or unreadable. */
export async function readFlash(secret: string, key: string, getCookie: (name: string) => string | undefined): Promise<FormFlash | null> {
  const name = flashCookieName(key);
  let signed = getCookie(name) ?? '';
  for (let i = 1; i < MAX_CHUNKS && signed; i++) signed += getCookie(`${name}_${i}`) ?? '';
  const dot = signed.lastIndexOf('.');
  if (dot < 1) return null;
  const payload = signed.slice(0, dot);
  if ((await hmac(secret, `${key}.${payload}`)) !== signed.slice(dot + 1)) return null;
  try {
    const v = JSON.parse(await unpack(payload));
    return v && typeof v === 'object' && !Array.isArray(v) ? (v as FormFlash) : null;
  } catch {
    return null;
  }
}

// =============================================================================
// Uploaded files, carried across posts (spec 081)
// =============================================================================

/**
 * The uploads of a form's file fields as a value the page can carry in a hidden input: base64url JSON of
 * `{ field: upload }` and an HMAC over it, bound to the form key (and kept apart from flash signatures).
 */
export async function signFiles(secret: string, key: string, files: Record<string, FormUpload>): Promise<string> {
  const payload = b64url(enc.encode(JSON.stringify(files)));
  return `${payload}.${await hmac(secret, `files:${key}.${payload}`)}`;
}

/** The uploads in a `_lw_files` value this server signed for this form; none when it is absent, altered or another form's. */
export async function readFiles(secret: string, key: string, token: string | null | undefined): Promise<Record<string, FormUpload>> {
  if (!token || token.length > 20_000) return {};
  const dot = token.lastIndexOf('.');
  if (dot < 1) return {};
  const payload = token.slice(0, dot);
  if ((await hmac(secret, `files:${key}.${payload}`)) !== token.slice(dot + 1)) return {};
  try {
    const v: unknown = JSON.parse(new TextDecoder().decode(fromB64url(payload)));
    if (!isRecord(v)) return {};
    const out: Record<string, FormUpload> = {};
    for (const [k, u] of Object.entries(v)) if (isFormUpload(u)) out[k] = u;
    return out;
  } catch {
    return {};
  }
}

/** The uploads among some answers: file fields of the form only, and only values shaped like an upload. */
export function uploadsIn(form: FormPayload, answers: Answers | undefined): Record<string, FormUpload> {
  const out: Record<string, FormUpload> = {};
  if (form.files !== 'upload' || !answers) return out;
  for (const f of fileFields(form.definition)) {
    const v = answers[f.key];
    if (isFormUpload(v)) out[f.key] = v;
  }
  return out;
}

/** `Set-Cookie` values for a flash (and clearing chunks a longer earlier flash left behind). */
export function flashCookies(key: string, path: string, chunks: string[], secure: boolean): string[] {
  const name = flashCookieName(key);
  const attrs = `; Path=${path}; HttpOnly; SameSite=Lax${secure ? '; Secure' : ''}`;
  const out: string[] = [];
  for (let i = 0; i < MAX_CHUNKS; i++) {
    const n = i ? `${name}_${i}` : name;
    out.push(i < chunks.length ? `${n}=${chunks[i]}; Max-Age=${FLASH_MAX_AGE}${attrs}` : `${n}=; Max-Age=0${attrs}`);
  }
  return out;
}

// =============================================================================
// The page: forms with their result
// =============================================================================

/** The page's forms with what they need without JavaScript: this page to return to, and any result to show. */
export async function withNative<T extends Record<string, FormPayload>>(forms: T, path: string, secret: string, getCookie: (name: string) => string | undefined): Promise<{ forms: T; flash: boolean }> {
  let any = false;
  const out: Record<string, FormPayload> = {};
  for (const [k, form] of Object.entries(forms)) {
    const flash = await readFlash(secret, form.key, getCookie);
    if (flash) any = true;
    // uploads a step without JavaScript left in the flash go back to the next post in `_lw_files`, signed
    const uploads = uploadsIn(form, flash?.answers);
    out[k] = { ...form, native: { returnTo: safeReturnPath(path), flash, ...(Object.keys(uploads).length && { files: await signFiles(secret, form.key, uploads) }) } };
  }
  return { forms: out as T, flash: any };
}

/** The form state a flash describes (step, values, errors), else a fresh one from the query string. */
export function flashState(form: FormPayload, query: URLSearchParams | Record<string, string> = {}): FormState {
  const base = initialState(form.definition, query, form.files);
  const flash = form.native?.flash;
  if (!flash || flash.ending) return base;
  const ids = new Set(stepsFor(form.definition).map((s) => s.id));
  return {
    ...base,
    step: flash.step && ids.has(flash.step) ? flash.step : base.step,
    history: (flash.history ?? []).filter((h) => ids.has(h)),
    answers: { ...base.answers, ...(flash.answers ?? {}) },
    hidden: flash.hidden ?? base.hidden,
    errors: flash.errors ?? {},
  };
}

/** The value of `_lw_state` for a rendered form in a given state. Uploads are not in it: they travel in `_lw_files`. */
export function nativeStateValue(form: FormPayload, state: FormState): string {
  const files = new Set(fileFields(form.definition).map((f) => f.key));
  const answers = Object.fromEntries(Object.entries(state.answers).filter(([k]) => !files.has(k)));
  const s: NativeState = {
    step: state.step,
    ...(state.history.length && { history: state.history }),
    ...(Object.keys(answers).length && { answers }),
    ...(Object.keys(state.hidden).length && { hidden: state.hidden }),
    ...(form.started_token && { started_token: form.started_token }),
  };
  return JSON.stringify(s);
}

// =============================================================================
// Reading a native submit
// =============================================================================

/** A same-site path to come back to (the page the form is on); anything else falls back to the home page. */
export function safeReturnPath(raw: unknown): string {
  return sameOriginPath(typeof raw === 'string' && raw.length <= 300 ? raw : null, '/');
}

function parseState(raw: string | null): NativeState {
  if (!raw || raw.length > 200_000) return {};
  try {
    const v = JSON.parse(raw) as NativeState;
    return v && typeof v === 'object' && !Array.isArray(v) ? v : {};
  } catch {
    return {};
  }
}


/** A field's value from a urlencoded body, as the component would hold it for the same controls. */
export function readNativeValue(formKey: string, f: Field, body: URLSearchParams): unknown {
  const s = (v: string | null) => (v === null ? undefined : v.slice(0, 20_000));
  switch (controlFor(f)) {
    case 'checkboxes': {
      const allowed = new Set(choicesFor(f).map((c) => c.value));
      return body.getAll(`${formKey}-${f.key}`).filter((v) => allowed.has(v));
    }
    case 'radios': {
      const v = body.get(`${formKey}-${f.key}`);
      return v === null ? undefined : fromChoice(f, v);
    }
    case 'checkbox':
      return body.has(f.key);
    case 'select':
      return s(body.get(f.key)) || undefined;
    case 'parts': {
      const out: Record<string, string> = {};
      for (const p of partsFor(f)) {
        const v = body.get(`${f.key}.${p}`);
        if (v !== null) out[p] = v.slice(0, 1000);
      }
      return out;
    }
    case 'input':
    case 'textarea':
      return s(body.get(f.key)) ?? '';
    default:
      return undefined;
  }
}

/**
 * The form state after a native submit: earlier answers from `_lw_state`, this step's from the controls. A file
 * field's answer is only ever an upload this server vouches for (`uploads`: the verified `_lw_files`); whatever
 * `_lw_state` says about a file field is ignored, because the browser writes it.
 */
export function nativeState(form: FormPayload, body: URLSearchParams, uploads: Record<string, FormUpload> = {}): { state: FormState; started_token?: string } {
  const def = form.definition;
  const carried = parseState(body.get(STATE_FIELD));
  const base = initialState(def, {}, form.files);
  const fileKeys = new Set(fileFields(def).map((f) => f.key));
  const steps = stepsFor(def);
  const ids = new Set(steps.map((s) => s.id));
  const hidden: Hidden = { ...base.hidden };
  if (isRecord(carried.hidden)) for (const [k, v] of Object.entries(carried.hidden)) if (typeof v === 'string') hidden[k] = v.slice(0, 500);
  const known = new Set(def.fields.map((f) => f.key));
  const answers: Answers = { ...base.answers };
  if (isRecord(carried.answers)) for (const [k, v] of Object.entries(carried.answers)) if (known.has(k) && !fileKeys.has(k)) answers[k] = v;
  if (form.files === 'upload') for (const [k, u] of Object.entries(uploads)) if (fileKeys.has(k) && isFormUpload(u)) answers[k] = u;
  const step = typeof carried.step === 'string' && ids.has(carried.step) ? carried.step : base.step;
  const history = Array.isArray(carried.history) ? carried.history.filter((h): h is string => typeof h === 'string' && ids.has(h)).slice(0, 50) : [];
  const fields = steps.find((s) => s.id === step)?.fields ?? [];
  for (const k of fields) {
    const f = def.fields.find((x) => x.key === k);
    if (!f || f.admin_only || fileKeys.has(k)) continue;
    const v = readNativeValue(form.key, f, body);
    if (v === undefined) delete answers[k];
    else answers[k] = v;
  }
  const token = typeof carried.started_token === 'string' ? carried.started_token.slice(0, 4096) : undefined;
  return { state: { ...base, step, history, answers, hidden, started: true }, ...(token && { started_token: token }) };
}

// =============================================================================
// The route
// =============================================================================

export interface NativeResult {
  status: number;
  location?: string;
  cookies: string[];
  text?: string;
}

export interface NativeOptions {
  /** Signs the result cookie (the site's read key works: it never leaves the server). */
  secret: string;
  /** Request headers (same-origin check, page URL, https). */
  get: (name: string) => string | null | undefined;
  url?: string;
  visitor?: FormVisitor;
  /** The form as the page it came from shows it (with its built-in fallback), or null. */
  loadForm: (key: string, path: string) => Promise<FormPayload | null>;
  /** The file parts of a multipart post, by part name (spec 081). One per file field of the current step is used. */
  files?: Map<string, Blob[]>;
  /** Passes one file on to the API (`uploadOne` of form-upload.ts). Without it no file is taken. */
  upload?: (field: string, file: Blob) => Promise<UploadResult>;
  /**
   * Sanitizes an ending's rich text (spec 080): pass `sanitizeEndingHtml` from sanitize.ts. Without it the body is
   * dropped and the ending shows its plain message.
   */
  endingHtml?: (dirty: string) => string;
  /** Rewrites an ending's button: a demo site passes `demoButton` from demo.ts. */
  endingButton?: (button: EndingButton) => EndingButton;
}

/** Is this a form post (the no-JavaScript path) rather than the script's JSON? */
export function isNativePost(contentType: string | null | undefined): boolean {
  return /^(application\/x-www-form-urlencoded|multipart\/form-data)/i.test(contentType ?? '');
}

/**
 * A form submitted without JavaScript: validate this step with the engine, go to the next step or submit through
 * `submitForm` (the same body, visitor and error mapping as the script), and redirect back with the result.
 */
export async function handleNativeSubmit(api: FormsApi, key: string, body: URLSearchParams, o: NativeOptions): Promise<NativeResult> {
  if (!isSameOrigin(o.get)) return { status: 403, cookies: [], text: 'Cross-site form posts are not accepted.' };
  const back = safeReturnPath(body.get(RETURN_FIELD));
  const form = await o.loadForm(key, back).catch(() => null);
  if (!form) return { status: 404, cookies: [], text: 'This form is not available.' };
  // the scheme the browser used: its Origin, else the proxy's header, else the request URL
  const origin = o.get('origin');
  const proto = ((origin && /^https?:/i.test(origin) ? origin.split(':')[0] : '') || o.get('x-forwarded-proto')?.split(',')[0]?.trim() || (o.url ? new URL(o.url).protocol.replace(':', '') : 'http')).toLowerCase();
  const host = o.get('x-forwarded-host')?.split(',')[0]?.trim() || o.get('host') || (o.url ? new URL(o.url).host : '');
  const secure = proto === 'https';
  const anchor = `lwf-${key}`;

  const done = async (flash: FormFlash, to = anchor): Promise<NativeResult> => ({
    status: 303,
    location: `${back}#${to}`,
    cookies: flashCookies(key, back, await signFlash(o.secret, key, flash), secure),
  });
  const keep = (s: FormState, message?: string, errors = s.errors): FormFlash => ({
    step: s.step,
    ...(s.history.length && { history: s.history }),
    answers: s.answers,
    ...(Object.keys(s.hidden).length && { hidden: s.hidden }),
    ...(Object.keys(errors).length && { errors }),
    ...(message && { message }),
  });

  if (form.settings.closed) return done({ message: form.settings.closed_message || 'This form is closed and no longer accepts responses.' });
  const mode = form.files ?? 'off';
  const { state: read, started_token } = nativeState(form, body, mode === 'upload' ? await readFiles(o.secret, key, body.get(FILES_FIELD)) : {});
  // files first: the one file of each file field shown on this step is uploaded, and its upload is the answer.
  // Every other file part of the post is dropped unread.
  if (mode === 'upload' && o.upload && o.files?.size) {
    const refused: Record<string, string> = {};
    for (const f of stepFields(form.definition, read)) {
      if (f.type !== 'file') continue;
      const file = o.files.get(f.key)?.find((b) => b.size > 0);
      if (!file) continue;
      const problem = fileProblem(f, file as Blob & { name?: string });
      const res = problem ? null : await o.upload(f.key, file);
      if (res?.body.ok) read.answers[f.key] = res.body.file;
      else refused[f.key] = problem ?? (res && !res.body.ok ? res.body.message : '') ?? '';
    }
    // a refused file is an error at its field; the step is shown again, and a file attached before stays attached
    if (Object.keys(refused).length) return done(keep({ ...read, errors: refused }, alertMessage(form.definition, refused, 'Please check the highlighted fields.', mode)));
  }
  const r = advance(form.definition, read);
  if (r.type === 'invalid') return done(keep(r.state, alertMessage(form.definition, r.state.errors, 'Please check the highlighted fields.', mode)));
  if (r.type === 'step') return done(keep(r.state));
  const turnstile = body.get('cf-turnstile-response');
  const res = await submitForm(
    api,
    key,
    submission(form.definition, r.state, {
      ...(host && { page_url: `${proto}://${host}${back}` }),
      ...((started_token ?? form.started_token) && { started_token: started_token ?? form.started_token }),
      ...(turnstile && { turnstile_token: turnstile }),
      website: body.get('website') ?? '',
      ...(form.legacy && { legacy: true }),
    }),
    o.visitor,
    { endingHtml: o.endingHtml, endingButton: o.endingButton }
  );
  if (res.body.ok) {
    // `res.body.ending` has been through `safeEnding` in submitForm: what is signed here is rendered as it is later
    const ending = endingView(form.definition, r.state, res.body.ending);
    if (ending.redirect_url && /^https?:\/\//i.test(ending.redirect_url)) return { status: 303, location: ending.redirect_url, cookies: flashCookies(key, back, [], secure) };
    return done({ ending: { title: ending.title, ...(ending.message && { message: ending.message }), ...(ending.body_html && { body_html: ending.body_html }), ...(ending.button && { button: ending.button }), ...(ending.page && { page: ending.page }) } });
  }
  if (res.body.errors && Object.keys(res.body.errors).length) {
    const shown = withServerErrors(form.definition, r.state, res.body.errors).state;
    return done(keep(shown, alertMessage(form.definition, shown.errors, res.body.message, mode)));
  }
  return done(keep(r.state, res.body.code === 'TURNSTILE_FAILED' && !turnstile ? NEEDS_SCRIPT : res.body.message, {}));
}

/** Response headers for a native result (several Set-Cookie values). */
export function nativeHeaders(r: NativeResult): Headers {
  const h = new Headers({ 'cache-control': 'no-store' });
  if (r.location) h.set('location', r.location);
  if (r.text) h.set('content-type', 'text/plain; charset=utf-8');
  for (const c of r.cookies) h.append('set-cookie', c);
  return h;
}
