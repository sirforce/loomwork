/**
 * Reject or strip values that PostgreSQL cannot store in text/jsonb, and bound nesting so a hostile
 * payload cannot blow the stack during JSON.stringify / answerText.
 */
import { ApiError } from '../../shared/errors/api-error.js';

const MAX_DEPTH = 8;

/** True when the string has a NUL, other C0 controls (except tab/LF/CR), or a lone UTF-16 surrogate. */
export function hasBadChars(s: string): boolean {
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c === 0 || (c < 32 && c !== 9 && c !== 10 && c !== 13) || c === 0x7f) return true;
    if (c >= 0xd800 && c <= 0xdbff) {
      const next = i + 1 < s.length ? s.charCodeAt(i + 1) : -1;
      if (next < 0xdc00 || next > 0xdfff) return true;
      i++;
    } else if (c >= 0xdc00 && c <= 0xdfff) {
      return true;
    }
  }
  return false;
}

function walk(value: unknown, depth: number, path: string, errors: Record<string, string[]>): void {
  if (depth > MAX_DEPTH) {
    (errors[path || 'body'] ??= []).push('Value is nested too deeply');
    return;
  }
  if (typeof value === 'string') {
    if (hasBadChars(value)) (errors[path || 'body'] ??= []).push('Contains characters that are not allowed');
    return;
  }
  if (Array.isArray(value)) {
    value.forEach((v, i) => walk(v, depth + 1, path ? `${path}.${i}` : String(i), errors));
    return;
  }
  if (value && typeof value === 'object') {
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      walk(v, depth + 1, path ? `${path}.${k}` : k, errors);
    }
  }
}

/** Throw 422 when answers/hidden/meta strings contain NULs, lone surrogates or over-deep nesting. */
export function assertStorable(value: unknown, root = 'answers'): void {
  const errors: Record<string, string[]> = {};
  walk(value, 0, root, errors);
  if (Object.keys(errors).length) throw ApiError.validationError(errors);
}

/** http(s) URL with a length cap (page_url, resume_url, referrer when treated as URL). */
export function isHttpUrl(s: string, max = 2000): boolean {
  if (!s || s.length > max || hasBadChars(s)) return false;
  try {
    const u = new URL(s);
    return u.protocol === 'http:' || u.protocol === 'https:';
  } catch {
    return false;
  }
}

/** True when `candidate` is same-origin as `base` (scheme + host + port). */
export function sameOrigin(base: string, candidate: string): boolean {
  try {
    const a = new URL(base);
    const b = new URL(candidate);
    return a.protocol === b.protocol && a.host === b.host;
  } catch {
    return false;
  }
}
