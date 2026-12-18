/**
 * Strip webhook secrets and credential-like URL query params from form settings
 * returned to roles below Admin (Viewers and Editors still need the rest of the pipeline).
 */
const SECRET_KEYS = new Set(['secret', 'token', 'password', 'api_key', 'apiKey', 'authorization']);

function redactUrl(url: unknown): unknown {
  if (typeof url !== 'string' || !url) return url;
  try {
    const parsed = new URL(url);
    let changed = false;
    for (const key of [...parsed.searchParams.keys()]) {
      if (/secret|token|key|password|auth/i.test(key)) {
        parsed.searchParams.set(key, '[redacted]');
        changed = true;
      }
    }
    return changed ? parsed.toString() : url;
  } catch {
    return url;
  }
}

function redactValue(key: string, value: unknown): unknown {
  if (SECRET_KEYS.has(key) || /secret|password|token|api[_-]?key/i.test(key)) {
    if (value === undefined || value === null || value === '') return value;
    return typeof value === 'string' ? '[redacted]' : '[redacted]';
  }
  if ((key === 'url' || key.endsWith('_url') || key.endsWith('Url')) && typeof value === 'string') {
    return redactUrl(value);
  }
  return redactSecrets(value);
}

/** Deep-redact secrets in form JSON (settings, pipeline steps, exports). */
export function redactSecrets<T>(value: T): T {
  if (Array.isArray(value)) {
    return value.map((item) => redactSecrets(item)) as T;
  }
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
      out[key] = redactValue(key, child);
    }
    return out as T;
  }
  return value;
}

/** Whether this forms proxy path is an export that must never carry secrets for non-admins. */
export function isFormsExportPath(path: readonly string[]): boolean {
  return path.some((segment) => /^export(\.(csv|json))?$/.test(segment));
}
