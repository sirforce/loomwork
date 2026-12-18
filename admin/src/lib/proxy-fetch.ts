/**
 * Browser calls to the Admin proxies (/api/cms, /api/commerce, /api/forms).
 *
 * The active tenant and environment live in the server-side session, which every tab of the browser shares. A tab
 * keeps showing the environment it loaded, so after another tab switches, the proxies would act on an environment
 * this tab doesn't show. Every request therefore names the environment the page shows (X-Loomwork-Environment);
 * the proxies refuse a mismatch, and a write that names none, with 409 ENVIRONMENT_CHANGED (see
 * lib/proxy-environment). The dashboard layout sets the displayed environment; this module only reads it.
 */

export const ENVIRONMENT_HEADER = 'X-Loomwork-Environment';
export const ENVIRONMENT_CHANGED = 'ENVIRONMENT_CHANGED';
/** Dispatched on window when a proxy refused a request because the session's environment changed */
export const ENVIRONMENT_CHANGED_EVENT = 'loomwork:environment-changed';

export interface EnvironmentChangedDetail {
  /** The server's explanation, ready to show */
  message: string;
  /** The session's environment now, when the server could name it */
  active: { tenant: { id: string; name: string }; environment: { id: string; name: string } } | null;
}

let displayed: string | null = null;

/** The environment this tab shows; null while none is loaded (requests then carry no header: reads only). */
export function setDisplayedEnvironment(environmentId: string | null): void {
  displayed = environmentId;
  // Whatever was waiting to learn the environment can go on (with it, or without when the session has none)
  const done = settle;
  loading = null;
  settle = null;
  done?.();
}

/**
 * The layout is about to ask the server which environment this tab shows. Until it answers, requests wait
 * (see proxyFetch): one sent now would name no environment, and a write that names none is refused as if another
 * tab had switched. That is what a person saw who acted on a page in the first moment after it loaded.
 */
let loading: Promise<void> | null = null;
let settle: (() => void) | null = null;
export function environmentLoading(): void {
  if (loading) return;
  loading = new Promise<void>((resolve) => {
    settle = resolve;
  });
}

/** How long a request waits for the environment before going out as it is. */
const ENVIRONMENT_WAIT_MS = 5000;

export function getDisplayedEnvironment(): string | null {
  return displayed;
}

/** The request options with the displayed environment added; unchanged while no environment is displayed. */
export function withEnvironment(init: RequestInit | undefined): RequestInit | undefined {
  if (!displayed) return init;
  const source = init?.headers;
  let headers: HeadersInit;
  if (!source || (typeof source === 'object' && !Array.isArray(source) && !(source instanceof Headers))) {
    // Plain objects stay plain objects (keeping their casing); a caller's own value never wins
    const plain = { ...((source as Record<string, string>) ?? {}) };
    for (const key of Object.keys(plain)) if (key.toLowerCase() === ENVIRONMENT_HEADER.toLowerCase()) delete plain[key];
    headers = { ...plain, [ENVIRONMENT_HEADER]: displayed };
  } else {
    const copy = new Headers(source);
    copy.set(ENVIRONMENT_HEADER, displayed);
    headers = copy;
  }
  return { ...init, headers };
}

/**
 * fetch() for the proxies: names the displayed environment, and announces a 409 ENVIRONMENT_CHANGED on window
 * (ENVIRONMENT_CHANGED_EVENT) so the layout can tell the person. Returns the response either way; callers handle
 * the error as they handle any other.
 */
export async function proxyFetch(input: string, init?: RequestInit): Promise<Response> {
  if (loading && !displayed) {
    await Promise.race([loading, new Promise<void>((resolve) => setTimeout(resolve, ENVIRONMENT_WAIT_MS))]);
  }
  const options = withEnvironment(init);
  const res = options === undefined ? await fetch(input) : await fetch(input, options);
  if (res.status === 409 && typeof window !== 'undefined') {
    const body = (await res.clone().json().catch(() => null)) as { code?: unknown; error?: unknown; active?: unknown } | null;
    if (body?.code === ENVIRONMENT_CHANGED) {
      const detail: EnvironmentChangedDetail = {
        message: typeof body.error === 'string' ? body.error : 'The environment changed in another tab. Reload to continue.',
        active: (body.active as EnvironmentChangedDetail['active']) ?? null,
      };
      window.dispatchEvent(new CustomEvent<EnvironmentChangedDetail>(ENVIRONMENT_CHANGED_EVENT, { detail }));
    }
  }
  return res;
}
