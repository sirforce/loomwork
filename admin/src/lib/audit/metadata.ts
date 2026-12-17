/**
 * Audit metadata (spec 056): field names, counts and ids, never values of
 * content, passwords, tokens or API keys. Applied to every entry written.
 */
const SECRET_KEY = /pass(word)?|secret|token|api[_-]?key|^key$|authorization|cookie|credential|signature|hash/i;
const SECRET_VALUE = /\bcms_(read|write)_[0-9a-f]{8,}|\bBearer\s+\S+/i;
const MAX_STRING = 200;
const MAX_ITEMS = 100;
const MAX_DEPTH = 4;

function clean(value: unknown, depth: number): unknown {
  if (value === null || typeof value === 'number' || typeof value === 'boolean') return value;
  if (typeof value === 'string') {
    if (SECRET_VALUE.test(value)) return '[redacted]';
    return value.length > MAX_STRING ? `${value.slice(0, MAX_STRING - 1)}…` : value;
  }
  if (value instanceof Date) return value.toISOString();
  if (depth >= MAX_DEPTH) return undefined;
  if (Array.isArray(value)) return value.slice(0, MAX_ITEMS).map((v) => clean(v, depth + 1));
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [key, v] of Object.entries(value as Record<string, unknown>).slice(0, MAX_ITEMS)) {
      if (SECRET_KEY.test(key)) continue;
      const cleaned = clean(v, depth + 1);
      if (cleaned !== undefined) out[key] = cleaned;
    }
    return out;
  }
  return undefined;
}

export function sanitizeAuditMetadata(metadata: Record<string, unknown> | undefined | null): Record<string, unknown> {
  if (!metadata) return {};
  return (clean(metadata, 0) as Record<string, unknown>) ?? {};
}
