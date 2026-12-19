/**
 * Secrets a person could not see are kept when they save (spec 066).
 *
 * The Admin UI shows people below Admin `[redacted]` in place of a webhook step's signing secret, of header
 * values and body values that hold credentials, and of credential-looking query parameters in a webhook address.
 * When such a person saves the form, those placeholders come back. They mean "leave it as it is": each is
 * replaced by the stored value of the same step. (Before this, saving wrote "[redacted]" over the real value.)
 *
 * Two rules keep that from becoming a way to take a credential:
 * - **A credential stays with its address.** A placeholder is honoured only while the step's address is what is
 *   stored (apart from the hidden values themselves). Change the address and every hidden credential of the step
 *   has to be entered again, by someone who knows it. Otherwise a person who cannot read a secret could have it
 *   sent to a server of their own.
 * - **A placeholder with nothing behind it is refused**, so the literal text never becomes a secret.
 */
import { isSecretName, maskUrlSecrets } from '@loomwork-cms/forms';

export const REDACTED = '[redacted]';

type Step = { id?: unknown; config?: Record<string, unknown> };
const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const stepsOf = (settings: unknown): Step[] => {
  const steps = isObj(settings) && isObj(settings.pipeline) ? settings.pipeline.steps : undefined;
  return Array.isArray(steps) ? steps.filter(isObj) : [];
};
const real = (v: unknown): v is string | number => (typeof v === 'string' && v !== '' && v !== REDACTED) || typeof v === 'number';
const decoded = (s: string) => {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
};

/** The query parameters of an address as written: name, value, and the text of the pair. */
function pairsOf(url: string): Array<{ name: string; value: string; raw: string }> {
  const q = url.indexOf('?');
  if (q === -1) return [];
  const hash = url.indexOf('#', q);
  return url
    .slice(q + 1, hash === -1 ? undefined : hash)
    .split('&')
    .filter((p) => p.includes('='))
    .map((raw) => ({ name: decoded(raw.slice(0, raw.indexOf('='))), value: decoded(raw.slice(raw.indexOf('=') + 1)), raw }));
}

const hiddenIn = (url: string) => pairsOf(url).filter((p) => p.value === REDACTED);
/** An address with its credential values blanked: what has to stay the same for hidden credentials to be kept. */
const pinned = (url: unknown) => (typeof url === 'string' ? maskUrlSecrets(url.trim(), '') : '');

/** Put the stored value of each hidden query parameter back, pair by pair, leaving the rest of the text alone. */
function keepUrl(next: string, stored: string): string {
  const before = new Map(pairsOf(stored).map((p) => [p.name, p.raw]));
  const q = next.indexOf('?');
  const hash = next.indexOf('#', q);
  const query = next.slice(q + 1, hash === -1 ? undefined : hash);
  const kept = query
    .split('&')
    .map((raw) => {
      const eq = raw.indexOf('=');
      if (eq === -1 || decoded(raw.slice(eq + 1)) !== REDACTED) return raw;
      return before.get(decoded(raw.slice(0, eq))) ?? raw;
    })
    .join('&');
  return `${next.slice(0, q + 1)}${kept}${hash === -1 ? '' : next.slice(hash)}`;
}

/** Placeholders among the values of a JSON body, restored from the same place in the stored body. Returns how many had nothing behind them. */
function keepBody(next: unknown, stored: unknown, path: string, missing: string[]): unknown {
  if (next === REDACTED) {
    if (real(stored)) return stored;
    missing.push(path || 'body');
    return next;
  }
  if (Array.isArray(next)) return next.map((v, i) => keepBody(v, Array.isArray(stored) ? stored[i] : undefined, `${path}[${i}]`, missing));
  if (isObj(next)) return Object.fromEntries(Object.entries(next).map(([k, v]) => [k, keepBody(v, isObj(stored) ? stored[k] : undefined, path ? `${path}.${k}` : k, missing)]));
  return next;
}
const hasPlaceholder = (v: unknown): boolean => v === REDACTED || (Array.isArray(v) ? v.some(hasPlaceholder) : isObj(v) ? Object.values(v).some(hasPlaceholder) : false);

/** The settings to store: placeholders replaced by what is stored for the same step. Errors for those that cannot be. */
export function keepHiddenSecrets<T>(next: T, stored: unknown): { settings: T; errors: string[] } {
  const errors: string[] = [];
  const before = new Map(stepsOf(stored).map((s) => [String(s.id), s.config ?? {}]));
  for (const step of stepsOf(next)) {
    const c = step.config;
    if (!isObj(c)) continue;
    const id = String(step.id);
    const was = before.get(id) ?? {};
    const url = typeof c.url === 'string' ? c.url : '';
    const wasUrl = typeof was.url === 'string' ? was.url : '';
    const hiddenParams = hiddenIn(url);
    const hiddenHeaders = isObj(c.headers) ? Object.entries(c.headers).filter(([, v]) => v === REDACTED).map(([k]) => k) : [];
    const any = c.secret === REDACTED || hiddenHeaders.length > 0 || hiddenParams.length > 0 || hasPlaceholder(c.body);
    if (!any) continue;

    // A credential stays with its address
    if (pinned(url) !== pinned(was.url)) {
      errors.push(`${id}: this step has credentials that are hidden from you, and they are kept only while its address stays as it is. To change the address, an Admin has to enter the credentials again.`);
      continue;
    }
    if (c.secret === REDACTED) {
      if (real(was.secret)) c.secret = was.secret;
      else errors.push(`${id}: the signing secret was hidden from you and has no stored value to keep. An Admin has to enter it.`);
    }
    const storedHeaders = isObj(was.headers) ? was.headers : {};
    for (const name of hiddenHeaders) {
      if (real(storedHeaders[name])) (c.headers as Record<string, unknown>)[name] = storedHeaders[name];
      else errors.push(`${id}: the header ${name} was hidden from you and has no stored value to keep. An Admin has to enter it.`);
    }
    if (hiddenParams.length) {
      const have = new Map(pairsOf(wasUrl).map((p) => [p.name, p.value]));
      const lost = hiddenParams.filter((p) => !real(have.get(p.name)) || !isSecretName(p.name));
      for (const p of lost) errors.push(`${id}: the "${p.name}" part of the address was hidden from you and has no stored value to keep. An Admin has to enter it.`);
      if (!lost.length) c.url = keepUrl(url, wasUrl);
    }
    if (hasPlaceholder(c.body)) {
      const missing: string[] = [];
      c.body = keepBody(c.body, was.body, '', missing);
      for (const m of missing) errors.push(`${id}: the body value "${m}" was hidden from you and has no stored value to keep. An Admin has to enter it.`);
    }
  }
  return { settings: next, errors };
}
