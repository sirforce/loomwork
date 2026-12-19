/**
 * What people below Admin are shown of a form's credentials: a webhook step's signing secret, header and body
 * values that hold credentials, and credential-looking query parameters in a webhook address. Each is replaced by
 * `[redacted]`; the rest of the step is shown exactly as it is, variables included, so the same person can save
 * the form and get back what was stored (the API keeps the hidden values: `kept-secrets.ts`).
 *
 * The list of names that mean "credential" is the shared one in `@loomwork-cms/forms`.
 */
import { isSecretName, maskJsonSecrets, maskUrlSecrets } from '@loomwork-cms/forms';

export const REDACTED = '[redacted]';
const SECRET_KEYS = new Set(['secret', 'token', 'password', 'api_key', 'apiKey', 'authorization']);
const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

function redactValue(key: string, value: unknown): unknown {
  // Spec 066, a webhook step's own parts. Names and paths are not credentials: what a step captures is left alone.
  if (key === 'capture') return value;
  if (key === 'headers' && isObj(value)) {
    return Object.fromEntries(Object.entries(value).map(([name, v]) => [name, isSecretName(name) && typeof v === 'string' && v !== '' ? REDACTED : v]));
  }
  if (key === 'body' && (isObj(value) || Array.isArray(value))) return maskJsonSecrets(value, REDACTED);
  if (SECRET_KEYS.has(key) || /secret|password|token|api[_-]?key/i.test(key)) {
    if (value === undefined || value === null || value === '') return value;
    return REDACTED;
  }
  // The address as text: only the value of a credential parameter changes, never a variable or the encoding
  if ((key === 'url' || key.endsWith('_url') || key.endsWith('Url')) && typeof value === 'string') return maskUrlSecrets(value, REDACTED);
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
