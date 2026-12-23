import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { LoomworkError } from '@loomwork-cms/client';

/** Default cap on a tool result, in characters of JSON (roughly 15k tokens). */
export const DEFAULT_MAX_RESULT_CHARS = 60_000;
/** Largest page size a list tool accepts. */
export const MAX_PAGE_SIZE = 50;

/** A tool error the agent can act on (bad input, a guard, a missing key). */
export class ToolInputError extends Error {}

const json = (v: unknown) => JSON.stringify(v, null, 2);

/**
 * Serialise a result, keeping it under `maxChars`. When a `data` array is too big, items are dropped from
 * the end and a `truncated` note tells the agent how to get the rest; anything else is cut with a note.
 */
export function capResult(value: unknown, maxChars: number): string {
  const full = json(value);
  if (full.length <= maxChars) return full;

  if (value && typeof value === 'object' && Array.isArray((value as { data?: unknown }).data)) {
    const v = value as { data: unknown[] } & Record<string, unknown>;
    let lo = 0;
    let hi = v.data.length;
    const render = (n: number) =>
      json({
        ...v,
        data: v.data.slice(0, n),
        truncated: {
          shown: n,
          on_this_page: v.data.length,
          hint: 'The result was too large. Ask for a smaller page_size, a later page, or one item with get_content.',
        },
      });
    while (lo < hi) {
      const mid = Math.ceil((lo + hi) / 2);
      if (render(mid).length <= maxChars) lo = mid;
      else hi = mid - 1;
    }
    const out = render(lo);
    if (out.length <= maxChars) return out;
  }

  const note = `\n…[truncated: ${full.length} characters, limit ${maxChars}. Narrow the request (fewer items, lower levels).]`;
  return full.slice(0, Math.max(0, maxChars - note.length)) + note;
}

export function ok(value: unknown, maxChars = DEFAULT_MAX_RESULT_CHARS): CallToolResult {
  return { content: [{ type: 'text', text: capResult(value, maxChars) }] };
}

export function fail(err: unknown, maxChars = DEFAULT_MAX_RESULT_CHARS): CallToolResult {
  let text: string;
  if (err instanceof LoomworkError) {
    const details = (err.body as { details?: unknown } | null)?.details;
    text = `Loomwork API error ${err.status}${err.code ? ` ${err.code}` : ''}: ${err.message}`;
    if (details !== undefined) text += `\nDetails: ${JSON.stringify(details)}`;
    if (err.status === 401) text += '\nThe API key was rejected. Check LOOMWORK_READ_TOKEN / LOOMWORK_WRITE_TOKEN.';
    if (err.status === 403) text += '\nThis needs a write key, or a key with more access.';
  } else if (err instanceof ToolInputError) {
    text = err.message;
  } else {
    text = `Unexpected error: ${err instanceof Error ? err.message : String(err)}`;
  }
  if (text.length > maxChars) {
    const note = `\n…[truncated: ${text.length} characters, limit ${maxChars}. The first problems are above; fix those and try again.]`;
    text = text.slice(0, Math.max(0, maxChars - note.length)) + note;
  }
  return { isError: true, content: [{ type: 'text', text }] };
}

/** Run a tool body and turn its value or error into an MCP result. */
export async function run(fn: () => Promise<unknown>, maxChars?: number): Promise<CallToolResult> {
  try {
    const value = await fn();
    return ok(value, maxChars);
  } catch (err) {
    return fail(err, maxChars);
  }
}
