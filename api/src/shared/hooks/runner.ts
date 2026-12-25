/**
 * Runs the hooks around an action (spec 067).
 *
 * `runBefore`: every transform by priority then name, then every gate by priority then name. A refusal throws
 * `422 HOOK_REFUSED` and the caller writes nothing. `runAfter`: announces, never throws.
 */
import { randomUUID } from 'node:crypto';
import { prisma } from '../database/client.js';
import { ApiError } from '../errors/api-error.js';
import { recordAuditEvent } from '../audit/index.js';
import { SYSTEM_ACTOR, type Actor } from '../actor/index.js';
import { HOOK_CONTRACT_VERSION, hookStage, kindsFor, type HookEvent } from './events.js';
import { applyPatch, parseGateResult } from './results.js';
import { currentHookActor } from './context.js';
import { HookTimeoutError, type HookContext, type HookPayload, type RunnableHook } from './types.js';

type Log = { error: (...args: unknown[]) => void; warn?: (...args: unknown[]) => void };

/** Where hooks come from: the loaded code modules, the environment's HTTP gates */
export type HookSource = (event: HookEvent, organizationId: string, environmentId: string | null) => Promise<RunnableHook[]> | RunnableHook[];
const sources = new Map<string, HookSource>();
export function setHookSource(name: string, source: HookSource | null): void {
  if (source) sources.set(name, source);
  else sources.delete(name);
}

/** False when no code module is loaded and no gate source is registered: nothing can run */
export function hasHookSources(): boolean {
  return sources.size > 0;
}

export class HookRefusedError extends ApiError {
  /**
   * `unavailable`: nobody said no. The hook could not be asked, did not answer in time, or answered with
   * something that cannot be used, and it is one whose silence refuses. Asking again later may go otherwise.
   */
  constructor(hook: string, event: HookEvent, message?: string, more: { unavailable?: boolean } = {}) {
    super({ status: 422, code: 'HOOK_REFUSED', message: message ?? `This was refused by a hook (${hook}).`, details: { hook, event, ...(more.unavailable && { unavailable: true }) } });
    this.name = 'HookRefusedError';
  }
}

const byOrder = (a: RunnableHook, b: RunnableHook) => a.priority - b.priority || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0);

function hookActor(actor: Actor): HookContext['actor'] {
  if (actor.type === 'admin_user') return { type: 'admin_user', id: actor.id, role: actor.role };
  return { type: actor.type, id: actor.id };
}

async function collect(event: HookEvent, organizationId: string): Promise<{ hooks: RunnableHook[]; environment: HookContext['environment'] } | null> {
  if (sources.size === 0) return null;
  // One read gives the environment's ids, which decide which code hooks apply
  const org = await prisma.organization.findUnique({ where: { id: organizationId }, select: { externalId: true, slug: true, name: true, tenantExternalId: true } });
  if (!org) return null;
  const found = (await Promise.all([...sources.values()].map((source) => Promise.resolve(source(event, organizationId, org.externalId))))).flat();
  const allowed = kindsFor(event);
  const hooks = found.filter((h) => allowed.includes(h.kind));
  if (hooks.length === 0) return null;
  return { hooks, environment: { id: org.externalId, slug: org.slug, name: org.name, tenant_id: org.tenantExternalId } };
}

/** The hook's own timeout is the rule; this is the backstop for a hook that does not keep it */
async function timed<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => reject(new HookTimeoutError(timeoutMs)), timeoutMs + 500);
        timer.unref?.();
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

const reason = (error: unknown) => (error instanceof HookTimeoutError ? 'timeout' : 'error');
const errorText = (error: unknown) => (error instanceof Error ? error.message : 'error').slice(0, 200);

function audit(organizationId: string, action: string, outcome: 'success' | 'failure' | 'denied', hook: RunnableHook, context: HookContext, metadata: Record<string, unknown>): void {
  recordAuditEvent({
    organizationId,
    actorType: 'system',
    actorLabel: `hook:${hook.name}`.slice(0, 100),
    action,
    outcome,
    resourceType: 'hook',
    resourceId: hook.id ?? null,
    resourceName: hook.name,
    // Who and what, never the payload
    metadata: { event: context.event, kind: hook.kind, source: hook.source, call: context.id, actor_type: context.actor.type, ...(context.actor.id && { actor_id: context.actor.id }), ...metadata },
  });
}

export interface BeforeArgs<I extends Record<string, unknown>> {
  event: HookEvent;
  organizationId: string;
  target: Record<string, unknown>;
  /** What a transform or a patch may change. Leave out for actions with nothing to change. */
  input?: I;
  /** Checks a changed input exactly as the original was checked; throws with the reason. Needed with `input`. */
  check?: (candidate: unknown) => I;
  /** Read-only context added to the payload beside `target` and `input` (for example `current`: what is stored now) */
  extra?: Record<string, unknown> | undefined;
  /** Shown to hooks in place of `input` (an input without personal data), per hook */
  inputFor?: (hook: RunnableHook, current: I) => Record<string, unknown>;
  actor?: Actor | undefined;
  log?: Log;
  /**
   * For events where a hook exists to take something away (a visitor's access): a transform that fails, or a
   * transform or patch whose result is not accepted, refuses, where otherwise the payload would be left as it
   * was. Leaving it would hand back everything the hook was there to remove.
   */
  strict?: boolean;
  /** For events that happen on every read: a gate that allows is not written to the audit log (refusals and failures are) */
  quiet?: boolean;
}

/**
 * Runs the transforms and gates of a `before_` event. Returns the input to use (changed or not). Throws
 * `HookRefusedError` when a gate refuses, or fails while set to fail closed.
 */
export async function runBefore<I extends Record<string, unknown>>(args: BeforeArgs<I>): Promise<I | undefined> {
  if (hookStage(args.event) !== 'before') throw new Error(`${args.event} is not a before event`);
  const found = await collect(args.event, args.organizationId);
  if (!found) return args.input;
  const log = args.log ?? console;
  const context: HookContext = {
    contract: HOOK_CONTRACT_VERSION,
    event: args.event,
    id: randomUUID(),
    environment: found.environment,
    actor: hookActor(args.actor ?? currentHookActor() ?? SYSTEM_ACTOR),
  };
  let input = args.input;
  const payloadFor = (hook: RunnableHook): HookPayload =>
    structuredClone({ ...args.extra, target: args.target, ...(input !== undefined && { input: args.inputFor ? args.inputFor(hook, input) : input }) });
  const accept = (candidate: unknown): I => {
    if (!args.check || input === undefined) throw new Error('This event has nothing a hook can change');
    return args.check(candidate);
  };

  for (const hook of found.hooks.filter((h) => h.kind === 'transform').sort(byOrder)) {
    const started = Date.now();
    try {
      input = accept(await timed(hook.call(payloadFor(hook), { ...context }), hook.timeoutMs));
    } catch (error) {
      // A broken transform does not block work: the payload stays as it was
      log.error({ hook: hook.name, event: args.event, err: errorText(error) }, 'A transform hook failed; the payload is unchanged');
      audit(args.organizationId, 'hooks.transform.failed', args.strict ? 'denied' : 'failure', hook, context, { reason: reason(error), duration_ms: Date.now() - started, ...(args.strict && { led_to: 'refused' }) });
      if (args.strict) throw new HookRefusedError(hook.name, args.event, `"${hook.name}" could not be asked, so this was not allowed.`, { unavailable: true });
    }
  }

  for (const hook of found.hooks.filter((h) => h.kind === 'gate').sort(byOrder)) {
    const started = Date.now();
    let result;
    try {
      result = parseGateResult(await timed(hook.call(payloadFor(hook), { ...context }), hook.timeoutMs), { patch: hook.source === 'gate' });
    } catch (error) {
      const refused = hook.failMode === 'closed';
      log.error({ hook: hook.name, event: args.event, err: errorText(error), fail_mode: hook.failMode }, 'A gate hook failed');
      audit(args.organizationId, 'hooks.gate.failed', refused ? 'denied' : 'failure', hook, context, { reason: reason(error), fail_mode: hook.failMode, led_to: refused ? 'refused' : 'allowed', duration_ms: Date.now() - started });
      if (refused) {
        throw new HookRefusedError(hook.name, args.event, error instanceof HookTimeoutError ? `"${hook.name}" did not answer in time, so this was not allowed. Try again, or ask an administrator.` : `"${hook.name}" could not be asked, so this was not allowed. Try again, or ask an administrator.`, { unavailable: true });
      }
      continue;
    }
    if (!result.allow) {
      audit(args.organizationId, 'hooks.gate.refused', 'denied', hook, context, { duration_ms: Date.now() - started, ...(result.message && { message: result.message.slice(0, 200) }) });
      throw new HookRefusedError(hook.name, args.event, result.message);
    }
    let patched = false;
    if (result.patch && input !== undefined) {
      try {
        // A patch is given to the hook's own view of the input, and checked like a transform's result
        input = accept(applyPatch(input, result.patch));
        patched = true;
      } catch (error) {
        log.error({ hook: hook.name, event: args.event, err: errorText(error) }, 'A gate\'s patch was not accepted; the payload is unchanged');
        if (args.strict) {
          audit(args.organizationId, 'hooks.gate.failed', 'denied', hook, context, { reason: 'patch', led_to: 'refused', duration_ms: Date.now() - started });
          throw new HookRefusedError(hook.name, args.event, `"${hook.name}" answered with something that cannot be used, so this was not allowed.`, { unavailable: true });
        }
      }
    }
    if (!args.quiet) audit(args.organizationId, 'hooks.gate.allowed', 'success', hook, context, { duration_ms: Date.now() - started, ...(result.patch && { patch: patched ? 'applied' : 'dropped' }) });
  }
  return input;
}

export interface AfterArgs {
  event: HookEvent;
  organizationId: string;
  target: Record<string, unknown>;
  input?: Record<string, unknown>;
  extra?: Record<string, unknown> | undefined;
  actor?: Actor | undefined;
  log?: Log;
}

/** Tells the `announce` hooks of an `after_` event. Never throws and never waits for them longer than their timeout. */
export async function runAfter(args: AfterArgs): Promise<void> {
  const log = args.log ?? console;
  try {
    const found = await collect(args.event, args.organizationId);
    if (!found) return;
    const context: HookContext = {
      contract: HOOK_CONTRACT_VERSION,
      event: args.event,
      id: randomUUID(),
      environment: found.environment,
      actor: hookActor(args.actor ?? currentHookActor() ?? SYSTEM_ACTOR),
    };
    await Promise.all(
      found.hooks.sort(byOrder).map(async (hook) => {
        try {
          await timed(hook.call(structuredClone({ ...args.extra, target: args.target, ...(args.input && { input: args.input }) }), { ...context }), hook.timeoutMs);
        } catch (error) {
          log.error({ hook: hook.name, event: args.event, err: errorText(error) }, 'An announce hook failed');
        }
      })
    );
  } catch (error) {
    log.error({ event: args.event, err: errorText(error) }, 'Hooks could not be announced');
  }
}

/** Call one hook by name outside an action (a form pipeline's `hook` step, a gate's Test button). */
export async function callGate(hook: RunnableHook, payload: HookPayload, context: HookContext): Promise<{ ok: true; allow: boolean; message?: string; patch?: Record<string, unknown>; duration_ms: number } | { ok: false; reason: 'timeout' | 'error'; error: string; duration_ms: number }> {
  const started = Date.now();
  try {
    const result = parseGateResult(await timed(hook.call(structuredClone(payload), { ...context }), hook.timeoutMs), { patch: hook.source === 'gate' });
    return { ok: true, allow: result.allow, ...(result.message && { message: result.message }), ...(result.patch && { patch: result.patch }), duration_ms: Date.now() - started };
  } catch (error) {
    return { ok: false, reason: reason(error), error: errorText(error), duration_ms: Date.now() - started };
  }
}
