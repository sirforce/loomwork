/**
 * Personal data masking for the read-only showcase visitor (spec 058 §2).
 * Applied on the server, so unmasked values never reach the browser.
 *
 *   names   "Ada Lovelace"      → "A••• L•••"
 *   emails  "ada@example.com"   → "a•••@e•••.com"
 *   phones  "+1 555 123 4567"   → "+• ••• ••• ••67"
 *   IPs     "203.0.113.42"      → "203.•.•.•"
 *   text                        → "[hidden in the demo]"
 */

export const HIDDEN = '[hidden in the demo]';
const DOTS = '•••';
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const EMAIL_IN_TEXT = /[^\s@<>"']+@[^\s@<>"']+\.[A-Za-z]{2,}/g;

type Json = unknown;
type Obj = Record<string, unknown>;

const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);

export function maskName<T extends string | null | undefined>(value: T): T {
  if (typeof value !== 'string') return value;
  return value
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((part) => `${Array.from(part)[0]}${DOTS}`)
    .join(' ') as T;
}

export function maskEmail<T extends string | null | undefined>(value: T): T | string {
  if (typeof value !== 'string') return value;
  const email = value.trim();
  if (!EMAIL.test(email)) return HIDDEN;
  const at = email.lastIndexOf('@');
  const local = email.slice(0, at);
  const domain = email.slice(at + 1);
  const tld = domain.slice(domain.lastIndexOf('.') + 1);
  return `${Array.from(local)[0]}${DOTS}@${Array.from(domain)[0]}${DOTS}.${tld}`;
}

export function maskPhone<T extends string | null | undefined>(value: T): T | string {
  if (typeof value !== 'string') return value;
  const total = (value.match(/\d/g) ?? []).length;
  let seen = 0;
  return value.replace(/\d/g, (d) => (++seen > total - 2 && total > 2 ? d : '•'));
}

export function maskIp<T extends string | null | undefined>(value: T): T | string {
  if (typeof value !== 'string' || !value) return value;
  if (value.includes(':') && !value.includes('.')) return `${value.split(':')[0]}:•`;
  const parts = value.split('.');
  return [parts[0], ...parts.slice(1).map(() => '•')].join('.');
}

/** Emails inside free text become masked emails; used for labels and metadata. */
function maskEmailsIn(text: string): string {
  return text.replace(EMAIL_IN_TEXT, (m) => String(maskEmail(m)));
}

/** A value of unknown meaning: emails masked, other text hidden, numbers and booleans kept. */
function maskUnknown(value: Json): Json {
  if (typeof value === 'string') return value === '' ? value : EMAIL.test(value.trim()) ? maskEmail(value) : HIDDEN;
  if (Array.isArray(value)) return value.map(maskUnknown);
  if (isObj(value)) return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, maskUnknown(v)]));
  return value;
}

/** Deep: only emails (and IP-looking values under ip keys) are masked. For metadata and timeline data. */
function maskEmailsDeep(value: Json, key = ''): Json {
  if (typeof value === 'string') {
    if (/(^|_)ip$/i.test(key)) return maskIp(value);
    return maskEmailsIn(value);
  }
  if (Array.isArray(value)) return value.map((v) => maskEmailsDeep(v, key));
  if (isObj(value)) return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, maskEmailsDeep(v, k)]));
  return value;
}

const NAME_KEY = /^(name|full_name|first_name|last_name|your_name|contact_name)$/;
const KEEP_TYPES = new Set(['single_choice', 'multi_choice', 'dropdown', 'yes_no', 'rating', 'nps', 'scale', 'consent', 'number', 'date', 'time', 'calculation']);

function maskAddress(value: Json): Json {
  if (!isObj(value)) return maskUnknown(value);
  return Object.fromEntries(
    Object.entries(value).map(([k, v]) => {
      if (k === 'country' || k === 'country_code') return [k, v];
      if (k === 'name' || k === 'full_name') return [k, maskName(v as string)];
      if (k === 'phone') return [k, maskPhone(v as string)];
      if (k === 'email') return [k, maskEmail(v as string)];
      return [k, typeof v === 'string' && v !== '' ? HIDDEN : maskUnknown(v)];
    })
  );
}

function maskByType(type: string | undefined, value: Json): Json {
  if (value === null || value === undefined) return value;
  switch (type) {
    case 'email':
      return typeof value === 'string' ? maskEmail(value) : maskUnknown(value);
    case 'phone':
      return typeof value === 'string' ? maskPhone(value) : maskUnknown(value);
    case 'name':
      if (typeof value === 'string') return maskName(value);
      if (isObj(value)) return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, typeof v === 'string' ? maskName(v) : v]));
      return maskUnknown(value);
    case 'address':
      return maskAddress(value);
    default:
      if (type && KEEP_TYPES.has(type)) return value;
      return maskUnknown(value);
  }
}

/** Builder answers keyed by field key; `types` maps keys to field types (from the form definition). */
export function maskAnswers(answers: Json, types: Record<string, string>): Json {
  if (!isObj(answers)) return answers;
  return Object.fromEntries(
    Object.entries(answers).map(([k, v]) => {
      // A text field keyed like a name ("name", "full_name") keeps its initials, like a name field
      const type = types[k] ?? (typeof v === 'string' && NAME_KEY.test(k) ? 'name' : undefined);
      return [k, maskByType(type === 'short_text' && NAME_KEY.test(k) ? 'name' : type, v)];
    })
  );
}

const text = (v: unknown) => (typeof v === 'string' && v !== '' ? HIDDEN : v);

/** A builder-form submission as returned by the inbox (formatSubmission). */
export function maskSubmission<T extends Obj>(s: T, types: Record<string, string> = {}): T {
  return {
    ...s,
    ...('name' in s && { name: maskName(s.name as string | null) }),
    ...('email' in s && { email: maskEmail(s.email as string | null) }),
    ...('message' in s && { message: text(s.message) }),
    ...('answers' in s && { answers: maskAnswers(s.answers, types) }),
    ...('fields' in s && { fields: maskUnknown(s.fields) }),
    ...('hidden' in s && { hidden: maskUnknown(s.hidden) }),
    ...('meta' in s && { meta: maskEmailsDeep(s.meta) }),
    ...('assignee' in s && { assignee: maskEmail(s.assignee as string | null) }),
    ...('pipeline' in s && { pipeline: maskEmailsDeep(s.pipeline) }),
    ...('notify_error' in s && { notify_error: typeof s.notify_error === 'string' ? maskEmailsIn(s.notify_error) : s.notify_error }),
  };
}

/** A spec-052 submission (GET /v2/admin/forms/submissions/). */
export function maskLegacySubmission<T extends Obj>(s: T): T {
  return maskSubmission(s);
}

/** A submission timeline event: actor emails masked, note bodies and comments hidden. */
export function maskSubmissionEvent<T extends Obj>(e: T): T {
  const data = isObj(e.data)
    ? Object.fromEntries(
        Object.entries(e.data).map(([k, v]) => [k, k === 'answers' ? maskUnknown(v) : k === 'dropped' && Array.isArray(v) ? v.map((d) => (typeof d === 'string' && EMAIL.test(d) ? maskEmail(d) : HIDDEN)) : ['body', 'comment', 'text', 'message', 'note', 'notes'].includes(k) && typeof v === 'string' && !EMAIL.test(v) ? HIDDEN : maskEmailsDeep(v, k)])
      )
    : e.data;
  return { ...e, ...(typeof e.actor === 'string' && { actor: maskEmailsIn(e.actor) }), data };
}

/** A form report: recent text answers hidden. */
export function maskReport<T extends Obj>(r: T): T {
  if (!Array.isArray(r.fields)) return r;
  return {
    ...r,
    fields: r.fields.map((f) =>
      isObj(f) && Array.isArray(f.recent) ? { ...f, recent: f.recent.map((e) => (isObj(e) ? { ...e, value: HIDDEN } : e)) } : f
    ),
  };
}

/** An order (list item or detail): customer, address and notes masked; lines and money kept. */
export function maskOrder<T extends Obj>(o: T): T {
  return {
    ...o,
    ...('email' in o && { email: maskEmail(o.email as string | null) }),
    ...('name' in o && { name: maskName(o.name as string | null) }),
    ...('notes' in o && { notes: text(o.notes) }),
    ...('shipping_address' in o && { shipping_address: o.shipping_address ? maskAddress(o.shipping_address) : o.shipping_address }),
    ...('customer' in o && { customer: maskEmailsDeep(o.customer) }),
    ...(Array.isArray(o.events) && { events: o.events.map((e) => (isObj(e) ? maskSubmissionEvent(e) : e)) }),
  };
}

/** An API audit event (serializeAuditEvent): emails and IPs masked. */
export function maskAuditEvent<T extends Obj>(a: T): T {
  return maskEmailsDeep(a) as T;
}

/**
 * Review notes and who can be mentioned (spec 071): authors, mentions, names, and any address typed into a
 * note's text.
 */
export function maskNotes<T>(value: T): T {
  return maskNoteValue(value) as T;
}

function maskNoteValue(value: unknown): unknown {
  if (Array.isArray(value)) return (value as unknown[]).map((v) => maskNoteValue(v));
  if (value === null || typeof value !== 'object') return value;
  const out: Record<string, unknown> = {};
  for (const [key, v] of Object.entries(value as Record<string, unknown>)) {
    if (key === 'email' && typeof v === 'string') out[key] = maskEmail(v);
    else if (key === 'name' && typeof v === 'string') out[key] = maskName(v);
    else if (key === 'mentions' && Array.isArray(v)) out[key] = (v as unknown[]).map((e) => (typeof e === 'string' ? maskEmail(e) : e));
    else if (key === 'body' && typeof v === 'string') out[key] = maskEmailsIn(v);
    else out[key] = maskNoteValue(v);
  }
  return out;
}

/** Versions of the content model (spec 079): who saved each. Other names are of types and fields, and stay. */
export function maskSavedBy<T>(value: T): T {
  if (Array.isArray(value)) return (value as unknown[]).map((v) => maskSavedBy(v)) as T;
  if (value === null || typeof value !== 'object') return value;
  return Object.fromEntries(Object.entries(value as Record<string, unknown>).map(([key, v]) => {
    if (key === 'definition') return [key, v];
    if (key !== 'saved_by' || v === null || typeof v !== 'object') return [key, maskSavedBy(v)];
    const name = (v as { name?: unknown }).name;
    return [key, { ...v, ...(typeof name === 'string' && { name: name.includes('@') ? maskEmail(name) : maskName(name) }) }];
  })) as T;
}

/**
 * A version of a page, post or collection item (spec 083): who saved it, and nothing else. What is in `data` is
 * content, whatever its fields are called.
 */
export function maskVersionSavedBy<T extends Record<string, unknown>>(version: T): T {
  if (version.saved_by === null || typeof version.saved_by !== 'object') return version;
  return { ...version, saved_by: maskSavedBy({ saved_by: version.saved_by }).saved_by };
}

/**
 * A schedule (spec 083, step 2): who made it, and what a hook said when it refused a run (its owner's own text,
 * which may name people or say what is not public). Nothing else.
 */
export function maskCreatedBy<T extends Record<string, unknown>>(schedule: T): T {
  let out: Record<string, unknown> = schedule;
  if (schedule.created_by !== null && typeof schedule.created_by === 'object') out = { ...out, created_by: maskSavedBy({ saved_by: schedule.created_by }).saved_by };
  const failure = schedule.failure as { reason?: unknown } | null | undefined;
  if (failure && typeof failure === 'object' && failure.reason === 'hook_refused') out = { ...out, failure: { ...failure, message: '[hidden in the demo]' } };
  return out as T;
}

const PRESENCE_PEOPLE = new Set(['who', 'by', 'from', 'saved_by']);
/**
 * Who is present on an item or on a thing of the content model (specs 076 and 079): the state, and the events of
 * its stream. People are named by their address. Their ids, and which session is the caller's, stay.
 */
export function maskPresence<T>(value: T): T {
  if (Array.isArray(value)) return (value as unknown[]).map((v) => maskPresence(v)) as T;
  if (value === null || typeof value !== 'object') return value;
  return Object.fromEntries(Object.entries(value as Record<string, unknown>).map(([key, v]) => {
    if (!PRESENCE_PEOPLE.has(key) || v === null || typeof v !== 'object') return [key, maskPresence(v)];
    const name = (v as { name?: unknown }).name;
    return [key, { ...v, ...(typeof name === 'string' && { name: name.includes('@') ? maskEmail(name) : maskName(name) }) }];
  })) as T;
}

/** A refused stale save (`STALE_DRAFT`, `STALE_MODEL`) names who saved the newer version, in its message too. */
export function maskStaleError<T extends { message: string; details?: Record<string, unknown> | undefined }>(body: T): T {
  const who = body.details?.saved_by as { name?: unknown } | null | undefined;
  if (!who || typeof who.name !== 'string') return body;
  const details = maskSavedBy(body.details!);
  const shown = (details.saved_by as { name: string }).name;
  return { ...body, message: body.message.split(who.name).join(shown), details };
}

const PEOPLE_EMAIL_KEYS = new Set(['email', 'viewer_email']);

/**
 * Workflow, bulk operation and preview link responses (spec 051): every address of a person, wherever it sits
 * (who started or acted, who an item is assigned to, who may open a link, who viewed it), and what reviewers wrote.
 */
export function maskPeople<T>(value: T): T {
  if (Array.isArray(value)) return value.map((v) => maskPeople(v)) as T;
  if (value === null || typeof value !== 'object') return value;
  const out: Record<string, unknown> = {};
  for (const [key, v] of Object.entries(value as Record<string, unknown>)) {
    if (PEOPLE_EMAIL_KEYS.has(key) && typeof v === 'string') out[key] = maskEmail(v);
    else if (key === 'allowed_emails' && Array.isArray(v)) out[key] = v.map((e) => (typeof e === 'string' ? maskEmail(e) : e));
    else if ((key === 'feedback_comment' || key === 'comment') && typeof v === 'string' && v) out[key] = HIDDEN;
    else out[key] = maskPeople(v);
  }
  return out as T;
}
