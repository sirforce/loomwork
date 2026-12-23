/**
 * CMS forms without JavaScript (progressive enhancement). Every form is rendered with `method="post"` and an
 * `action` on this site's own form route, so a submit that happens before the script has loaded (slow connection,
 * script error, JavaScript off) still posts, never puts what the visitor typed in a URL, and is handled here:
 *
 *  - the route reads the urlencoded body, rebuilds the form state (`_lw_state`: the step, earlier steps' answers,
 *    hidden values and the started token), validates the step with the same engine as the browser, and either
 *    moves to the next step, or submits through `handleSubmit` exactly as the script does;
 *  - it then answers 303 (post/redirect/get) to the form's page (`/forms/<key>` unless the page says otherwise),
 *    with the result in a short-lived, signed, HttpOnly cookie scoped to that page: the errors and the values
 *    (re-rendered with an error summary), the next step, or the ending (title, message, and since spec 080 its
 *    sanitized rich text and button; rich text too long for one cookie is compressed, and rich text that still
 *    does not fit is left out, so the ending shows its plain message). Nothing personal goes in a URL;
 *  - cross-site posts are refused (Sec-Fetch-Site / Origin), so another site can't submit in a visitor's name.
 *
 * A form with a file field, on a site that uploads files (spec 081), posts multipart: the handler uploads the file
 * of the step first (through the same `UploadFile` as the site's upload route), keeps the upload the API answered
 * as the field's answer, and carries it across steps in `_lw_files`, a field of its own that is signed: `_lw_state`
 * is written by the browser, so a file answer is never taken from it.
 *
 * Multi-step forms step through on the server, one step per request; Back needs JavaScript (the browser's own Back
 * works). Framework-neutral and free of Node APIs (Web Crypto only).
 */
import type { FormEnding } from '@loomwork-cms/client';
import type { Answers, Field, FormDefinition, Hidden } from '@loomwork-cms/forms';
import type { EndingPage } from './form-result';
import { fileParts, isMultipart, mapUploadError, nativeBodyMax, parseMultipart, readBytesWithLimit, textParts, type UploadFile } from './form-upload';
import {
  alertMessage,
  endingView,
  fileProblem,
  goNext,
  handleSubmit,
  initialState,
  isFormUpload,
  layoutSteps,
  loadForm,
  shownOnStep,
  submission,
  toFormUpload,
  withServerErrors,
  type EndingButton,
  type FormState,
  type FormUpload,
  type FormsClient,
  type SiteForm,
} from './forms';

/** What the form page shows after a submit without JavaScript (also the state the script starts from). */
export interface FormFlash {
  /** Steps visited, the current one last. */
  history?: string[];
  answers?: Answers;
  hidden?: Hidden;
  errors?: Record<string, string>;
  /** The error summary (or another message, such as "This form is closed"). */
  message?: string;
  /**
   * The ending. `body_html` (spec 080) is HTML that `handleNativeSubmit` sanitized before signing it; `formHtml`
   * passes it through the shared allowlist once more where it is put on the page. `page` (step 2): without
   * JavaScript the ending is shown in place, followed by a link to that page.
   */
  ending?: { title?: string; message?: string; body_html?: string; button?: EndingButton; page?: EndingPage };
  /** The uploads among the answers, signed for the form's `_lw_files` field (`signFiles`). */
  files?: string;
}

/** The state the form markup carries for a submit without JavaScript (`_lw_state`). */
export interface NativeState {
  history?: string[];
  answers?: Answers;
  hidden?: Hidden;
  started_token?: string | null;
}

export const STATE_FIELD = '_lw_state';
/** Turnstile can't run without JavaScript: said instead of "the spam check did not pass". */
export const NEEDS_SCRIPT = 'The spam check on this form needs JavaScript. Your answers are kept: please turn JavaScript on (or wait for the page to finish loading) and send again.';
export const RETURN_FIELD = '_lw_return';
/** Carries the uploads made so far across the steps of a form posted without JavaScript: signed, never trusted bare. */
export const FILES_FIELD = '_lw_files';
/** How long the result of a submit is kept for the page (seconds). */
export const FLASH_MAX_AGE = 600;
const CHUNK = 3800;
const MAX_CHUNKS = 4;

export const flashCookieName = (key: string) => `lw_form_${key}`;
export const defaultReturnPath = (key: string) => `/forms/${key}`;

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

/**
 * The value of `_lw_files`: the uploads of a form's file fields, `<base64url JSON of { field: upload }>.<signature>`,
 * signed with the flash secret and bound to the form's key, so the browser can carry it but not write it.
 */
export async function signFiles(secret: string, key: string, files: Record<string, FormUpload>): Promise<string> {
  const payload = b64url(enc.encode(JSON.stringify(files)));
  return `${payload}.${await hmac(secret, `files:${key}.${payload}`)}`;
}

/** The uploads in a `_lw_files` value that this site signed for this form; none when absent, tampered with or another form's. */
export async function readFiles(secret: string, key: string, raw: string | null | undefined, fields?: Iterable<string>): Promise<Record<string, FormUpload>> {
  const out: Record<string, FormUpload> = {};
  if (typeof raw !== 'string' || !raw || raw.length > 20_000) return out;
  const dot = raw.lastIndexOf('.');
  if (dot < 1) return out;
  const payload = raw.slice(0, dot);
  if ((await hmac(secret, `files:${key}.${payload}`)) !== raw.slice(dot + 1)) return out;
  try {
    const v: unknown = JSON.parse(new TextDecoder().decode(fromB64url(payload)));
    const allowed = fields ? new Set(fields) : null;
    if (isRecord(v)) for (const [k, u] of Object.entries(v)) if (isFormUpload(u) && (!allowed || allowed.has(k))) out[k] = toFormUpload(u);
  } catch {
    /* unreadable: no uploads */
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
// Reading a native submit
// =============================================================================

/** A same-site path to come back to (the page the form is on); anything else falls back to /forms/<key>. */
export function safeReturnPath(raw: unknown, key: string): string {
  if (typeof raw !== 'string' || raw.length > 300) return defaultReturnPath(key);
  // Refuse backslash / control / protocol-relative open redirects (`/\` → `//` in browsers)
  if (/[\u0000-\u001F\u007F\\]/.test(raw) || /%(0[0-9a-f]|1[0-9a-f]|7f|5c)/i.test(raw)) return defaultReturnPath(key);
  if (!/^\/(?!\/)[A-Za-z0-9\-._~/%]*$/.test(raw)) return defaultReturnPath(key);
  return raw;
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

const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const NOT_ANSWERED = new Set(['hidden', 'calculation', 'heading', 'section', 'statement', 'file']);

/** A field's value from a urlencoded body, as the script would read it from the same controls. */
export function readNativeValue(f: Field, body: URLSearchParams): unknown {
  const s = (v: string | null) => (v === null ? undefined : v.slice(0, 20_000));
  switch (f.type) {
    case 'multi_choice':
      return body.getAll(f.key).map((v) => v.slice(0, 500));
    case 'consent':
      return body.get(f.key) === 'true';
    case 'name':
    case 'address': {
      const out: Record<string, string> = {};
      for (const [k, v] of body) if (k.startsWith(`${f.key}.`)) out[k.slice(f.key.length + 1)] = v.slice(0, 1000);
      return out;
    }
    case 'single_choice':
    case 'yes_no':
    case 'rating':
    case 'nps':
    case 'scale':
      return s(body.get(f.key));
    default:
      return s(body.get(f.key)) ?? '';
  }
}

/**
 * The form state after a native submit: earlier answers from `_lw_state`, this step's from the controls. A file
 * field's answer is never read from either (the browser writes both): only from `files`, the uploads this site
 * made and signed (`readFiles`).
 */
export function nativeState(form: SiteForm, body: URLSearchParams, files: Record<string, FormUpload> = {}): { state: FormState; started_token: string | null } {
  const def: FormDefinition = form.definition;
  const carried = parseState(body.get(STATE_FIELD));
  const hidden: Hidden = {};
  if (isRecord(carried.hidden)) for (const [k, v] of Object.entries(carried.hidden)) if (typeof v === 'string') hidden[k] = v.slice(0, 500);
  const base = initialState(def, hidden, form.files);
  const steps = layoutSteps(def);
  const ids = new Set(steps.map((s) => s.id));
  const history = Array.isArray(carried.history) ? carried.history.filter((h): h is string => typeof h === 'string' && ids.has(h)).slice(0, 50) : [];
  const known = new Set(def.fields.filter((f) => f.type !== 'file').map((f) => f.key));
  const fileFields = new Set(def.fields.filter((f) => f.type === 'file' && !f.admin_only).map((f) => f.key));
  const answers: Answers = { ...base.answers };
  if (isRecord(carried.answers)) for (const [k, v] of Object.entries(carried.answers)) if (known.has(k)) answers[k] = v;
  if (form.files === 'upload') for (const [k, u] of Object.entries(files)) if (fileFields.has(k) && isFormUpload(u)) answers[k] = u;
  const state: FormState = { ...base, history: history.length ? history : base.history, answers };
  const step = steps.find((s) => s.id === state.history[state.history.length - 1]);
  for (const k of step?.fields ?? []) {
    const f = def.fields.find((x) => x.key === k);
    if (f && !NOT_ANSWERED.has(f.type) && !f.admin_only) state.answers[k] = readNativeValue(f, body);
  }
  const token = typeof carried.started_token === 'string' ? carried.started_token.slice(0, 2000) : null;
  return { state, started_token: token };
}

/** The value of `_lw_state` for a rendered form. Uploads are left out: they travel signed, in `_lw_files`. */
export function nativeStateValue(form: SiteForm, flash: FormFlash | null | undefined): string {
  const fileFields = new Set(form.definition.fields.filter((f) => f.type === 'file').map((f) => f.key));
  const answers = Object.fromEntries(Object.entries(flash?.answers ?? {}).filter(([k]) => !fileFields.has(k)));
  const s: NativeState = {
    ...(flash?.history?.length && { history: flash.history }),
    ...(Object.keys(answers).length && { answers }),
    ...(flash?.hidden && Object.keys(flash.hidden).length && { hidden: flash.hidden }),
    ...(form.started_token && { started_token: form.started_token }),
  };
  return JSON.stringify(s);
}

// =============================================================================
// The route
// =============================================================================

export interface NativeResult {
  status: number;
  /** For 303: where to go. */
  location?: string;
  cookies: string[];
  /** For errors before anything could be read (403, 404, 413). */
  text?: string;
}

export interface NativeOptions {
  /** Signs the result cookie (the site's read key works: it never leaves the server). */
  secret: string;
  /** Request headers (same-origin check, page URL, https). */
  get: (name: string) => string | null | undefined;
  /** The request URL (scheme and host when there is no Origin header). */
  url?: string;
  /** A built-in form for keys the CMS has no published form for (the contact form has one already). */
  fallback?: (key: string) => SiteForm | null;
  /**
   * Sanitizes an ending's rich text (spec 080): pass `sanitizeEndingHtml` from html.ts. Without it the body is
   * dropped and the ending shows its plain message.
   */
  endingHtml?: (dirty: string) => string;
  /** Rewrites an ending's button: a demo site passes `demoButton` from demo.ts. */
  endingButton?: (button: EndingButton) => EndingButton;
  /** Spec 081: passes a file on to the forms API (the site's `UploadFile`). Without it no file is taken. */
  upload?: UploadFile;
  /** The file parts of a multipart post, by field key (`handleNativeMultipart` fills this in). */
  files?: Map<string, File>;
  /** The form, when the caller has loaded it already. */
  form?: SiteForm;
}

/** Is this a form post (the no-JavaScript path) rather than the script's JSON? */
export function isNativePost(contentType: string | null | undefined): boolean {
  return /^(application\/x-www-form-urlencoded|multipart\/form-data)/i.test(contentType ?? '');
}

/**
 * A form submitted without JavaScript: validate this step with the engine, go to the next step or submit through
 * `handleSubmit` (the same body, headers and error mapping as the script), and redirect back with the result.
 */
export async function handleNativeSubmit(client: FormsClient, key: string, body: URLSearchParams, o: NativeOptions): Promise<NativeResult> {
  if (!isSameOrigin(o.get)) return { status: 403, cookies: [], text: 'Cross-site form posts are not accepted.' };
  const form = o.form ?? (await loadForm(client, key).catch(() => null)) ?? o.fallback?.(key) ?? null;
  if (!form) return { status: 404, cookies: [], text: 'This form is not available.' };
  const mode = form.files ?? 'off';
  const fileFields = form.definition.fields.filter((f) => f.type === 'file' && !f.admin_only);
  const back = safeReturnPath(body.get(RETURN_FIELD), key);
  // the scheme the browser used: its Origin, else the proxy's header, else the request URL
  const origin = o.get('origin');
  const proto = ((origin && /^https?:/i.test(origin) ? origin.split(':')[0] : '') || o.get('x-forwarded-proto')?.split(',')[0]?.trim() || (o.url ? new URL(o.url).protocol.replace(':', '') : 'http')).toLowerCase();
  const host = o.get('x-forwarded-host')?.split(',')[0]?.trim() || o.get('host') || (o.url ? new URL(o.url).host : '');
  const secure = proto === 'https';
  const p = `lw-${key}`;

  const done = async (flash: FormFlash, anchor: string): Promise<NativeResult> => {
    // the uploads among the answers go on in a field of their own, signed (the browser cannot write it)
    const uploads: Record<string, FormUpload> = {};
    if (mode === 'upload') for (const f of fileFields) if (isFormUpload(flash.answers?.[f.key])) uploads[f.key] = toFormUpload(flash.answers![f.key] as FormUpload);
    const carried = Object.keys(uploads).length ? { ...flash, files: await signFiles(o.secret, key, uploads) } : flash;
    return {
      status: 303,
      location: `${back}#${p}-${anchor}`,
      cookies: flashCookies(key, back.split('#')[0]!, await signFlash(o.secret, key, carried), secure),
    };
  };
  const keep = (s: FormState, message: string, errors = s.errors): FormFlash => ({
    history: s.history,
    answers: s.answers,
    ...(Object.keys(s.hidden).length && { hidden: s.hidden }),
    ...(Object.keys(errors).length && { errors }),
    ...(message && { message }),
  });

  if (form.settings.closed) return done({ message: form.settings.closed_message || 'This form is closed and no longer accepts responses.' }, 'alert');
  const carriedFiles = mode === 'upload' ? await readFiles(o.secret, key, body.get(FILES_FIELD), fileFields.map((f) => f.key)) : {};
  const { state: read, started_token } = nativeState(form, body, carriedFiles);
  // the files of this step are uploaded first: one per file field shown on it, every other file part is dropped
  const refused: Record<string, string> = {};
  if (mode === 'upload' && o.upload && o.files?.size) {
    const shown = new Set(shownOnStep(read));
    for (const f of fileFields) {
      const file = shown.has(f.key) ? o.files.get(f.key) : undefined;
      if (!file) continue;
      const problem = fileProblem(f, file);
      if (problem) refused[f.key] = problem;
      else {
        try {
          const made = await o.upload(key, f.key, file, file.name.slice(0, 255));
          if (isFormUpload(made)) read.answers[f.key] = toFormUpload(made);
          else refused[f.key] = String(mapUploadError(null).body.message);
        } catch (e) {
          refused[f.key] = String(mapUploadError(e).body.message);
        }
      }
    }
  }
  const stepped = goNext(read);
  // a refused file keeps the respondent on the step, with the reason at the field
  // (a step that moved on or finished has no errors of its own, so its errors are the step's validation errors)
  const { state, done: complete } = Object.keys(refused).length ? { state: { ...read, errors: { ...stepped.state.errors, ...refused } }, done: false } : stepped;
  if (!complete) {
    const invalid = Object.keys(state.errors).length > 0;
    return done(keep(state, invalid ? alertMessage(state.def, state.errors, 'Please correct the highlighted answers.', mode) : ''), invalid ? 'alert' : 'form');
  }
  const result = await handleSubmit(
    client,
    key,
    submission(state, {
      page_url: host ? `${proto}://${host}${back}` : undefined,
      started_token: started_token ?? form.started_token,
      turnstile_token: body.get('cf-turnstile-response') ?? undefined,
      website: body.get('website') ?? '',
      legacy: form.legacy,
    }),
    { endingHtml: o.endingHtml, endingButton: o.endingButton }
  );
  const b = result.body as { ok?: boolean; message?: string; errors?: Record<string, string>; ending?: Partial<FormEnding> | null };
  if (result.status === 200 && b.ok) {
    // `b.ending` has been through `safeEnding` in handleSubmit: what is signed here is rendered as it is later
    const ending = endingView(state, b.ending);
    if (ending.redirect_url && /^https?:\/\//i.test(ending.redirect_url)) {
      return { status: 303, location: ending.redirect_url, cookies: flashCookies(key, back, [], secure) };
    }
    return done({ ending: { title: ending.title, message: ending.message, ...(ending.body_html && { body_html: ending.body_html }), ...(ending.button && { button: ending.button }), ...(ending.page && { page: ending.page }) } }, 'ending');
  }
  if (result.status === 422 && b.errors && Object.keys(b.errors).length) {
    const shown = withServerErrors(state, b.errors);
    return done(keep(shown, alertMessage(shown.def, shown.errors, b.message ?? 'Please correct the highlighted answers.', mode)), 'alert');
  }
  const noToken = result.status === 403 && !body.get('cf-turnstile-response');
  return done(keep(state, noToken ? NEEDS_SCRIPT : b.message ?? 'Your message could not be sent. Please try again.', {}), 'alert');
}

/** What a multipart post that is too large is answered with: back on the form's page, with the reason. */
export const NATIVE_TOO_LARGE = 'That was too much to send in one go. A file can be up to 10 MB. Please try again with a smaller file.';

/**
 * A form posted as multipart (a form with a file field, without JavaScript). The same-origin check comes first;
 * then the body is read with a hard cap that depends on the form (10 MB for each of its file fields, plus the
 * answers; without uploads only the answers), refused on its declared length before a byte is read where there is
 * one, and parsed. Text parts become the answers; of the file parts, `handleNativeSubmit` takes one per file field
 * of the step and drops the rest.
 */
export async function handleNativeMultipart(client: FormsClient, key: string, req: Request, o: NativeOptions): Promise<NativeResult> {
  if (!isSameOrigin(o.get)) return { status: 403, cookies: [], text: 'Cross-site form posts are not accepted.' };
  const contentType = req.headers.get('content-type');
  if (!isMultipart(contentType)) return { status: 400, cookies: [], text: 'The form could not be read.' };
  const form = o.form ?? (await loadForm(client, key).catch(() => null)) ?? o.fallback?.(key) ?? null;
  if (!form) return { status: 404, cookies: [], text: 'This form is not available.' };
  const mode = form.files ?? 'off';
  const read = await readBytesWithLimit(req, nativeBodyMax(form.definition, mode));
  if ('tooLarge' in read) {
    // nothing of the body was kept, so neither the answers nor the page it came from are known
    const back = defaultReturnPath(key);
    const secure = (o.get('x-forwarded-proto')?.split(',')[0]?.trim() || (o.url ? new URL(o.url).protocol.replace(':', '') : 'http')).toLowerCase() === 'https';
    return { status: 303, location: `${back}#lw-${key}-alert`, cookies: flashCookies(key, back, await signFlash(o.secret, key, { message: NATIVE_TOO_LARGE }), secure) };
  }
  const parts = 'bytes' in read ? await parseMultipart(read.bytes, contentType!) : null;
  if (!parts) return { status: 400, cookies: [], text: 'The form could not be read.' };
  return handleNativeSubmit(client, key, textParts(parts), { ...o, form, ...(mode === 'upload' && { files: fileParts(parts) }) });
}

/** Response headers for a native result (several Set-Cookie values). */
export function nativeHeaders(r: NativeResult): Headers {
  const h = new Headers({ 'cache-control': 'no-store' });
  if (r.location) h.set('location', r.location);
  if (r.text) h.set('content-type', 'text/plain; charset=utf-8');
  for (const c of r.cookies) h.append('set-cookie', c);
  return h;
}
