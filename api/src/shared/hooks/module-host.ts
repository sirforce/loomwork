/**
 * Code modules (spec 067): files in HOOKS_DIR that are named in HOOKS_ENABLED, each run in its own worker thread.
 *
 * The thread starts with an empty environment (no DATABASE_URL, no key, no secret) and a memory limit, and gets
 * copies of what it is given. A call that passes its timeout ends the thread; it starts again for the next call.
 * That contains mistakes (a loop, a leak, a stray write to the API's objects). It is not a sandbox against a
 * hostile module: a module is code the operator installed, and it can still use the network and read files.
 */
import { Worker } from 'node:worker_threads';
import { existsSync, statSync } from 'node:fs';
import { basename, extname, isAbsolute, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { HOOK_KINDS, isHookEvent, kindsFor, type HookEvent, type HookKind } from './events.js';
import { HookTimeoutError, type HookContext, type HookPayload, type RunnableHook } from './types.js';

export const DEFAULT_HOOK_TIMEOUT_MS = 2000;
export const MAX_HOOK_TIMEOUT_MS = 10_000;
const LOAD_TIMEOUT_MS = 10_000;
const NAME = /^[a-z0-9][a-z0-9._-]{0,63}$/i;

/** Runs inside the worker. Plain JavaScript, so it is the same in development, in tests and in the built API. */
const HOST = `
const { parentPort, workerData } = require('node:worker_threads');
let hooks = null;
const text = (e) => String((e && e.message) || e).slice(0, 500);
(async () => {
  try {
    const mod = await import(workerData.url);
    const list = Array.isArray(mod.hooks) ? mod.hooks : mod.default && Array.isArray(mod.default.hooks) ? mod.default.hooks : null;
    if (!list) throw new Error('it does not export "hooks" (an array)');
    hooks = list;
    parentPort.postMessage({ type: 'ready', hooks: list.map((h) => (h && typeof h === 'object' ? {
      name: h.name, event: h.event, events: h.events, kind: h.kind, priority: h.priority, timeout_ms: h.timeout_ms, environments: h.environments, handle: typeof h.handle === 'function',
    } : null)) });
  } catch (e) {
    parentPort.postMessage({ type: 'failed', message: text(e) });
  }
})();
parentPort.on('message', async (m) => {
  try {
    const result = await hooks[m.index].handle(m.payload, m.context);
    parentPort.postMessage({ type: 'result', id: m.id, ok: true, result: result === undefined ? null : result });
  } catch (e) {
    try { parentPort.postMessage({ type: 'result', id: m.id, ok: false, message: text(e) }); } catch { /* the port is gone */ }
  }
});
`;

export interface DeclaredHook {
  name: string;
  events: HookEvent[];
  kind: HookKind;
  priority: number;
  timeoutMs: number;
  /** Environment ids (Admin UI) it applies to; null: every environment */
  environments: string[] | null;
  file: string;
  /** Its position in the module's `hooks` array */
  index: number;
}

interface Pending {
  resolve(value: unknown): void;
  reject(error: Error): void;
  timer: NodeJS.Timeout;
}

/** One module in one worker thread */
class ModuleWorker {
  private worker: Worker | null = null;
  private ready: Promise<unknown[]> | null = null;
  private pending = new Map<number, Pending>();
  private next = 1;

  constructor(private readonly path: string) {}

  /** Starts the thread (again, if it was ended) and returns what the module declares */
  start(): Promise<unknown[]> {
    if (this.ready) return this.ready;
    const worker = new Worker(HOST, {
      eval: true,
      workerData: { url: pathToFileURL(this.path).href },
      // Nothing of the API's environment: no database address, no keys, no secrets
      env: {},
      resourceLimits: { maxOldGenerationSizeMb: 128, maxYoungGenerationSizeMb: 32 },
    });
    worker.unref();
    this.worker = worker;
    this.ready = new Promise<unknown[]>((resolveReady, rejectReady) => {
      const timer = setTimeout(() => rejectReady(new Error('it did not finish loading in 10 seconds')), LOAD_TIMEOUT_MS);
      timer.unref();
      worker.on('message', (m: { type: string; hooks?: unknown[]; message?: string; id?: number; ok?: boolean; result?: unknown }) => {
        if (m.type === 'ready') {
          clearTimeout(timer);
          resolveReady(m.hooks ?? []);
        } else if (m.type === 'failed') {
          clearTimeout(timer);
          rejectReady(new Error(m.message ?? 'it could not be loaded'));
        } else if (m.type === 'result' && m.id !== undefined) {
          const call = this.pending.get(m.id);
          if (!call) return;
          this.pending.delete(m.id);
          clearTimeout(call.timer);
          if (m.ok) call.resolve(m.result);
          else call.reject(new Error(m.message ?? 'The hook threw'));
        }
      });
      const gone = (error: Error) => {
        clearTimeout(timer);
        rejectReady(error);
        if (this.worker === worker) this.reset(error);
      };
      worker.on('error', (error) => gone(error instanceof Error ? error : new Error('The hook\'s thread failed')));
      worker.on('exit', () => gone(new Error('The hook\'s thread ended')));
    });
    // A failed start is tried again on the next call, not remembered
    this.ready.catch(() => {
      if (this.worker === worker) this.reset(new Error('The hook could not be loaded'));
    });
    return this.ready;
  }

  /** Forget the thread; whatever was waiting on it fails */
  private reset(error: Error): void {
    const worker = this.worker;
    this.worker = null;
    this.ready = null;
    for (const call of this.pending.values()) {
      clearTimeout(call.timer);
      call.reject(error);
    }
    this.pending.clear();
    void worker?.terminate();
  }

  async call(index: number, payload: HookPayload, context: HookContext, timeoutMs: number): Promise<unknown> {
    await this.start();
    const worker = this.worker;
    if (!worker) throw new Error('The hook\'s thread is not running');
    const id = this.next++;
    return new Promise<unknown>((resolveCall, rejectCall) => {
      const timer = setTimeout(() => {
        // The only way to stop code that does not yield is to end its thread. Others waiting on it fail too.
        this.pending.delete(id);
        rejectCall(new HookTimeoutError(timeoutMs));
        this.reset(new Error('The hook\'s thread was restarted because another call did not answer in time'));
      }, timeoutMs);
      timer.unref();
      this.pending.set(id, { resolve: resolveCall, reject: rejectCall, timer });
      try {
        worker.postMessage({ id, index, payload, context });
      } catch (error) {
        this.pending.delete(id);
        clearTimeout(timer);
        rejectCall(error instanceof Error ? error : new Error('The hook could not be called'));
      }
    });
  }

  async stop(): Promise<void> {
    const worker = this.worker;
    this.reset(new Error('The hooks were stopped'));
    await worker?.terminate();
  }
}

export interface LoadedHooks {
  hooks: DeclaredHook[];
  /** The runnable hooks of an event for an environment */
  for(event: HookEvent, environmentId: string | null): RunnableHook[];
  stop(): Promise<void>;
}

export const NO_HOOKS: LoadedHooks = { hooks: [], for: () => [], stop: () => Promise.resolve() };

/** What Node can load here: `.ts` only when this Node strips types itself */
export function loadableExtensions(features: { typescript?: unknown } = process.features as { typescript?: unknown }): string[] {
  return features.typescript ? ['.js', '.mjs', '.ts', '.mts'] : ['.js', '.mjs'];
}

function declared(raw: unknown, file: string, index: number, defaultTimeout: number): DeclaredHook {
  const at = `${file}, hooks[${index}]`;
  if (!raw || typeof raw !== 'object') throw new Error(`${at}: is not an object`);
  const h = raw as Record<string, unknown>;
  if (typeof h.name !== 'string' || !NAME.test(h.name)) throw new Error(`${at}: "name" must be 1 to 64 letters, digits, dots, dashes or underscores`);
  const at2 = `${file}, hook "${h.name}"`;
  if (h.handle !== true) throw new Error(`${at2}: "handle" must be a function`);
  if (typeof h.kind !== 'string' || !(HOOK_KINDS as readonly string[]).includes(h.kind)) throw new Error(`${at2}: "kind" must be one of ${HOOK_KINDS.join(', ')}`);
  const kind = h.kind as HookKind;
  const names = h.events !== undefined ? h.events : h.event !== undefined ? [h.event] : [];
  if (!Array.isArray(names) || names.length === 0) throw new Error(`${at2}: give "event" or "events"`);
  const events: HookEvent[] = [];
  for (const name of names as unknown[]) {
    if (!isHookEvent(name)) throw new Error(`${at2}: "${String(name)}" is not an event`);
    if (!kindsFor(name).includes(kind)) throw new Error(`${at2}: ${name} does not take a ${kind} hook (it takes: ${kindsFor(name).join(', ')})`);
    if (!events.includes(name)) events.push(name);
  }
  const whole = (value: unknown, what: string, min: number, max: number, fallback: number): number => {
    if (value === undefined) return fallback;
    if (typeof value !== 'number' || !Number.isInteger(value) || value < min || value > max) throw new Error(`${at2}: "${what}" must be a whole number from ${min} to ${max}`);
    return value;
  };
  let environments: string[] | null = null;
  if (h.environments !== undefined) {
    if (!Array.isArray(h.environments) || h.environments.length === 0 || h.environments.some((e) => typeof e !== 'string' || !e || e.length > 64)) {
      throw new Error(`${at2}: "environments" must list environment ids`);
    }
    environments = h.environments as string[];
  }
  return {
    name: h.name,
    events,
    kind,
    priority: whole(h.priority, 'priority', -100_000, 100_000, 100),
    timeoutMs: whole(h.timeout_ms, 'timeout_ms', 1, MAX_HOOK_TIMEOUT_MS, defaultTimeout),
    environments,
    file,
    index,
  };
}

/** The default timeout from HOOKS_TIMEOUT_MS: 2000 unless set, never above 10000 */
export function defaultHookTimeout(env: Record<string, string | undefined> = process.env): number {
  const raw = env.HOOKS_TIMEOUT_MS;
  if (raw === undefined || raw === '') return DEFAULT_HOOK_TIMEOUT_MS;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < 1 || value > MAX_HOOK_TIMEOUT_MS) throw new Error(`HOOKS_TIMEOUT_MS must be a whole number of milliseconds from 1 to ${MAX_HOOK_TIMEOUT_MS}`);
  return value;
}

/**
 * Loads the modules named in HOOKS_ENABLED from HOOKS_DIR. A file that is not named is never read. A named file
 * that cannot be loaded, or declares something that is not valid, throws: the caller stops startup, because a
 * gate that silently did not load is a control that silently stopped working.
 */
export async function loadHookModules(env: Record<string, string | undefined> = process.env): Promise<LoadedHooks> {
  const enabled = (env.HOOKS_ENABLED ?? '').split(',').map((s) => s.trim()).filter(Boolean);
  if (enabled.length === 0) return NO_HOOKS;
  const dir = env.HOOKS_DIR?.trim();
  if (!dir) throw new Error('HOOKS_ENABLED names hook modules, but HOOKS_DIR is not set');
  const root = resolve(dir);
  if (!existsSync(root) || !statSync(root).isDirectory()) throw new Error(`HOOKS_DIR (${root}) is not a folder`);
  const timeout = defaultHookTimeout(env);
  const extensions = loadableExtensions();

  const workers: ModuleWorker[] = [];
  const hooks: DeclaredHook[] = [];
  const runners = new Map<string, ModuleWorker>();
  const stop = async () => {
    await Promise.all(workers.map((w) => w.stop()));
  };
  try {
    for (const name of new Set(enabled)) {
      // A file name, in the folder itself: never a path
      if (isAbsolute(name) || name !== basename(name) || name.includes('/') || name.includes(sep) || name.startsWith('.')) throw new Error(`HOOKS_ENABLED: "${name}" must be a file name in HOOKS_DIR, not a path`);
      const ext = extname(name);
      if (!['.js', '.mjs', '.ts', '.mts'].includes(ext)) throw new Error(`HOOKS_ENABLED: "${name}" must end in .js, .mjs or .ts`);
      if (!extensions.includes(ext)) throw new Error(`HOOKS_ENABLED: "${name}" is TypeScript, and this Node (${process.version}) cannot load TypeScript by itself. Use Node 22.18 or later, or a .js file`);
      const path = resolve(root, name);
      if (!existsSync(path) || !statSync(path).isFile()) throw new Error(`HOOKS_ENABLED: "${name}" is not a file in HOOKS_DIR (${root})`);
      const worker = new ModuleWorker(path);
      workers.push(worker);
      let raw: unknown[];
      try {
        raw = await worker.start();
      } catch (error) {
        throw new Error(`Hook module ${name} could not be loaded: ${error instanceof Error ? error.message : 'error'}`);
      }
      raw.forEach((entry, index) => {
        const hook = declared(entry, name, index, timeout);
        const taken = hooks.find((h) => h.name === hook.name);
        if (taken) throw new Error(`${name}: the name "${hook.name}" is already used in ${taken.file}`);
        hooks.push(hook);
        runners.set(hook.name, worker);
      });
    }
  } catch (error) {
    await stop();
    throw error;
  }

  return {
    hooks,
    for(event, environmentId) {
      return hooks
        .filter((h) => h.events.includes(event) && (h.environments === null || (environmentId !== null && h.environments.includes(environmentId))))
        .map((h) => ({
          name: h.name,
          kind: h.kind,
          source: 'module' as const,
          priority: h.priority,
          timeoutMs: h.timeoutMs,
          // A code gate that cannot answer refuses: it has no setting to say otherwise
          failMode: 'closed' as const,
          call: (payload: HookPayload, context: HookContext) => runners.get(h.name)!.call(h.index, payload, context, h.timeoutMs),
        }));
    },
    stop,
  };
}
