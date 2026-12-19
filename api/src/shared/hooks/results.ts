import { z } from 'zod';
import type { GateResult } from './types.js';

export const MAX_HOOK_MESSAGE = 500;
export const MAX_HOOK_RESULT_BYTES = 64 * 1024;

const gateResult = z
  .object({
    allow: z.boolean(),
    message: z.string().max(MAX_HOOK_MESSAGE).optional(),
    patch: z.record(z.string(), z.unknown()).optional(),
  })
  .strict();

/** Control characters out, whitespace runs to one space: a message is shown to people as plain text */
export function cleanHookMessage(message: string | undefined): string | undefined {
  if (message === undefined) return undefined;
   
  const text = message.replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, ' ').replace(/[ \t]+/g, ' ').trim();
  return text.length ? text.slice(0, MAX_HOOK_MESSAGE) : undefined;
}

/**
 * A gate's answer, checked strictly: an unknown key, a wrong type or a message that is too long is not an
 * answer (the gate's failure mode decides). `patch` is accepted only from sources that may send one.
 */
export function parseGateResult(value: unknown, options: { patch: boolean }): GateResult {
  const parsed = gateResult.safeParse(value);
  if (!parsed.success) {
    // A fixed text: what the gate sent is someone else's document, and none of it is repeated
    throw new Error('The answer is not { allow, message? }');
  }
  if (parsed.data.patch !== undefined && !options.patch) throw new Error('The answer is not { allow, message? }: "patch" is only for HTTP gates');
  const message = cleanHookMessage(parsed.data.message);
  return { allow: parsed.data.allow, ...(message && { message }), ...(parsed.data.patch && { patch: parsed.data.patch }) };
}

/** A plain JSON object (what a payload's `input` must be) */
export function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value) && Object.getPrototypeOf(value) === Object.prototype;
}

/** True when two JSON values are the same */
export function sameJson(a: unknown, b: unknown): boolean {
  return canonical(a) === canonical(b);
}
function canonical(value: unknown): string {
  return JSON.stringify(value, (_key, v: unknown) => (isPlainObject(v) ? Object.fromEntries(Object.entries(v).sort(([x], [y]) => (x < y ? -1 : 1))) : v)) ?? 'undefined';
}

/**
 * The check every changed `input` passes: parsed by the same schema the route used, and identity or state
 * unchanged. Returns the parsed input; throws with the reason.
 */
export function checkedInput<T extends Record<string, unknown>>(original: T, candidate: unknown, parse: (value: unknown) => T, protectedKeys: readonly string[]): T {
  if (!isPlainObject(candidate)) throw new Error('The result is not an object');
  const parsed = parse(candidate);
  for (const key of protectedKeys) {
    if (!sameJson(original[key], parsed[key])) throw new Error(`A hook cannot change "${key}"`);
  }
  return parsed;
}

/** Merge an HTTP gate's `patch` into an input: top level, and one level deeper for `fields` and `answers`. */
export function applyPatch(input: Record<string, unknown>, patch: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = { ...input };
  for (const [key, value] of Object.entries(patch)) {
    if ((key === 'fields' || key === 'answers') && isPlainObject(value) && isPlainObject(input[key])) out[key] = { ...input[key], ...value };
    else out[key] = value;
  }
  return out;
}
