/**
 * The Loomwork hook contract, version 1: what a code module or an HTTP gate is sent, what it may answer, and how
 * an HTTP gate checks that a request really came from Loomwork.
 *
 * Event names are `<area>:<resource>:<stage>_<action>`.
 */
export const HOOK_CONTRACT_VERSION = 1;

type ContentResource = 'page' | 'post' | 'collection_item';
type ContentAction = 'create' | 'update' | 'publish' | 'unpublish' | 'delete';
type Stage = 'before' | 'after';

export type HookEvent =
  | `content:${ContentResource}:${Stage}_${ContentAction}`
  | `forms:submission:${Stage}_create`
  | `forms:review:${Stage}_decide`
  | 'forms:step:before_run'
  | 'notes:note:after_create'
  | 'notes:note:after_resolve'
  | 'content:access:before_read';

export type HookKind = 'announce' | 'transform' | 'gate';

const RESOURCES: ContentResource[] = ['page', 'post', 'collection_item'];
const ACTIONS: ContentAction[] = ['create', 'update', 'publish', 'unpublish', 'delete'];
const STAGES: Stage[] = ['before', 'after'];

export const HOOK_EVENTS: readonly HookEvent[] = [
  ...RESOURCES.flatMap((resource) => ACTIONS.flatMap((action) => STAGES.map((stage): HookEvent => `content:${resource}:${stage}_${action}`))),
  'forms:submission:before_create',
  'forms:submission:after_create',
  'forms:review:before_decide',
  'forms:review:after_decide',
  'forms:step:before_run',
  'notes:note:after_create',
  'notes:note:after_resolve',
  'content:access:before_read',
];

/** What every hook is told about where and by whom */
export interface HookContext {
  contract: number;
  event: HookEvent;
  /** Unique per call */
  id: string;
  environment: { id: string | null; slug: string; name: string; tenant_id: string | null };
  actor: { type: 'admin_user' | 'api_key' | 'system' | 'visitor'; id?: string; role?: string };
}

export interface HookPayload<Input = Record<string, unknown>> {
  target: Record<string, unknown>;
  input?: Input;
}

/** A gate's answer. `patch` is for HTTP gates only. */
export interface GateResult {
  allow: boolean;
  /** Shown to the person, as plain text. At most 500 characters. */
  message?: string;
  patch?: Record<string, unknown>;
}

/** One entry of a code module's `hooks` export */
export interface HookDefinition<Input = Record<string, unknown>> {
  /** Unique in the installation */
  name: string;
  event?: HookEvent;
  events?: HookEvent[];
  kind: HookKind;
  /** Lower runs first. Default 100. */
  priority?: number;
  /** Default 2000, at most 10000 */
  timeout_ms?: number;
  /** Environment ids it applies to. Default: every environment. */
  environments?: string[];
  handle(payload: HookPayload<Input>, context: HookContext): unknown;
}

/** The body an HTTP gate receives */
export interface HookRequestBody {
  contract: number;
  id: string;
  event: HookEvent;
  environment: HookContext['environment'];
  actor: HookContext['actor'];
  payload: HookPayload;
}

export interface VerifyHookOptions {
  /** How far the timestamp may be from now, in seconds. Default 300. */
  toleranceSeconds?: number;
  /** For tests: the current time in milliseconds */
  now?: number;
}

type HeaderBag = Headers | Record<string, string | string[] | undefined>;
function header(headers: HeaderBag, name: string): string | undefined {
  if (typeof (headers as Headers).get === 'function') return (headers as Headers).get(name) ?? undefined;
  const bag = headers as Record<string, string | string[] | undefined>;
  const value = bag[name] ?? bag[name.toLowerCase()];
  return Array.isArray(value) ? value[0] : value;
}

function hex(bytes: ArrayBuffer): string {
  return [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * Checks that an HTTP gate request (or a webhook delivery: the signature is the same) came from Loomwork and is
 * recent. Give it the **raw** body, exactly as received, the request's headers and the gate's secret.
 *
 * Returns false for a wrong signature, a missing header, or a timestamp more than five minutes from now, which
 * is what stops a captured request from being sent again later.
 */
export async function verifyHookSignature(rawBody: string, headers: HeaderBag, secret: string, options: VerifyHookOptions = {}): Promise<boolean> {
  const signature = header(headers, 'X-Loomwork-Signature');
  const stamp = header(headers, 'X-Loomwork-Timestamp');
  if (!signature || !stamp || !secret || !/^\d{1,12}$/.test(stamp)) return false;
  const timestamp = Number(stamp);
  const now = Math.floor((options.now ?? Date.now()) / 1000);
  if (Math.abs(now - timestamp) > (options.toleranceSeconds ?? 300)) return false;
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const expected = `sha256=${hex(await crypto.subtle.sign('HMAC', key, encoder.encode(`${timestamp}.${rawBody}`)))}`;
  // Compare without stopping at the first difference
  if (expected.length !== signature.length) return false;
  let diff = 0;
  for (let i = 0; i < expected.length; i++) diff |= expected.charCodeAt(i) ^ signature.charCodeAt(i);
  return diff === 0;
}
