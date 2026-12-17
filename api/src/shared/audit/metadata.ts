/**
 * Audit metadata (spec 056): field names, version numbers and counts, never
 * values. Everything a route or job adds goes through sanitizeMetadata.
 */
const SECRET_KEY = /pass(word)?|secret|token|api[_-]?key|authorization|cookie|credential|signature|hash/i;
const SECRET_VALUE = /\bcms_(read|write)_[0-9a-f]{8,}|\bBearer\s+\S+/i;
const MAX_STRING = 200;
const MAX_KEYS = 100;
const MAX_DEPTH = 4;

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value) && !Buffer.isBuffer(value);
}

function clean(value: unknown, depth: number): unknown {
  if (value === null || typeof value === 'number' || typeof value === 'boolean') return value;
  if (typeof value === 'string') {
    if (SECRET_VALUE.test(value)) return '[redacted]';
    return value.length > MAX_STRING ? `${value.slice(0, MAX_STRING - 1)}…` : value;
  }
  if (value instanceof Date) return value.toISOString();
  if (depth >= MAX_DEPTH) return undefined;
  if (Array.isArray(value)) return value.slice(0, MAX_KEYS).map((v) => clean(v, depth + 1));
  if (isPlainObject(value)) {
    const out: Record<string, unknown> = {};
    for (const [key, v] of Object.entries(value).slice(0, MAX_KEYS)) {
      if (SECRET_KEY.test(key)) continue;
      const cleaned = clean(v, depth + 1);
      if (cleaned !== undefined) out[key] = cleaned;
    }
    return out;
  }
  return undefined;
}

export function sanitizeMetadata(metadata: Record<string, unknown> | undefined | null): Record<string, unknown> {
  if (!metadata) return {};
  return (clean(metadata, 0) as Record<string, unknown>) ?? {};
}

/**
 * Describe a request body by its field names (one level of nesting, as
 * `parent.child`) and the length of its arrays. Values are never kept.
 */
export function describeBody(body: unknown): Record<string, unknown> {
  if (!isPlainObject(body)) return {};
  const fields: string[] = [];
  const counts: Record<string, number> = {};
  for (const [key, value] of Object.entries(body)) {
    fields.push(key);
    if (Array.isArray(value)) counts[key] = value.length;
    else if (isPlainObject(value)) for (const child of Object.keys(value)) fields.push(`${key}.${child}`);
  }
  if (fields.length === 0) return {};
  const out: Record<string, unknown> = { fields: fields.sort().slice(0, MAX_KEYS) };
  if (Object.keys(counts).length) out.counts = counts;
  return out;
}
