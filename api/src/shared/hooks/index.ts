/**
 * Process hooks (spec 067). `initCodeHooks()` is called once at startup by the API and by the job worker.
 */
import { loadHookModules, NO_HOOKS, type DeclaredHook, type LoadedHooks } from './module-host.js';
import { setHookSource } from './runner.js';

let loaded: LoadedHooks = NO_HOOKS;

/** Loads the modules named in HOOKS_ENABLED. Throws when one cannot be loaded: startup must stop. */
export async function initCodeHooks(env: Record<string, string | undefined> = process.env): Promise<DeclaredHook[]> {
  await loaded.stop();
  loaded = await loadHookModules(env);
  setHookSource('modules', loaded.hooks.length ? (event, _organizationId, environmentId) => loaded.for(event, environmentId) : null);
  return loaded.hooks;
}

export async function stopCodeHooks(): Promise<void> {
  await loaded.stop();
  loaded = NO_HOOKS;
  setHookSource('modules', null);
}

/** The code hooks that apply to an environment (what Settings → Hooks lists) */
export function codeHooksFor(environmentId: string | null): DeclaredHook[] {
  return loaded.hooks.filter((h) => h.environments === null || (environmentId !== null && h.environments.includes(environmentId)));
}

/** One code hook by name, runnable, if it applies to the environment and takes the event */
export function codeHookNamed(name: string, event: Parameters<LoadedHooks['for']>[0], environmentId: string | null) {
  return loaded.for(event, environmentId).find((h) => h.name === name) ?? null;
}

export * from './events.js';
export * from './types.js';
export { HookRefusedError, runBefore, runAfter, callGate, setHookSource } from './runner.js';
export { runWithHookRequest, runWithHookActor, currentHookActor } from './context.js';
export { checkedInput, applyPatch, parseGateResult, cleanHookMessage } from './results.js';
export { DEFAULT_HOOK_TIMEOUT_MS, MAX_HOOK_TIMEOUT_MS, type DeclaredHook } from './module-host.js';
