import { LoomworkError } from '@loomwork-cms/client';

/** Every request the MCP server makes carries this actor, so the API can attribute (and audit) it. */
export const ACTOR = 'mcp';

export type Query = Record<string, string | number | boolean | undefined>;

export interface AuditEvent {
  actor: typeof ACTOR;
  tool: string;
  method: string;
  path: string;
  status: number;
  at: string;
}

export interface ApiOptions {
  baseUrl: string;
  readToken: string;
  writeToken?: string | undefined;
  fetch: typeof fetch;
  audit?: ((event: AuditEvent) => void) | undefined;
}

export interface CallOptions {
  method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
  query?: Query;
  /** JSON-serialised, or sent as is when it is FormData. */
  body?: unknown;
  /** Which key to send. Writes and admin-only routes need `write`. */
  key?: 'read' | 'write';
  /** The tool making the call (for the audit trail). */
  tool?: string;
  /** Return the response text instead of parsing JSON. */
  text?: boolean;
}

/**
 * A small HTTP layer for the admin and write routes the read-only `@loomwork-cms/client` does not cover.
 * Paths are relative to `/v2` unless they start with `//` (then relative to the API root, e.g. `//openapi.json`).
 */
export function createApi(options: ApiOptions) {
  const base = options.baseUrl.replace(/\/+$/, '');

  async function call<T = unknown>(path: string, o: CallOptions = {}): Promise<T> {
    const method = o.method ?? 'GET';
    const url = new URL(path.startsWith('//') ? `${base}${path.slice(1)}` : `${base}/v2${path}`);
    for (const [k, v] of Object.entries(o.query ?? {})) if (v !== undefined) url.searchParams.set(k, String(v));
    const token = o.key === 'write' ? options.writeToken : options.readToken;
    if (!token) throw new LoomworkError(403, 'WRITE_KEY_REQUIRED', 'This needs a write key (LOOMWORK_WRITE_TOKEN).', null);
    const headers = new Headers({ Authorization: `Bearer ${token}`, 'X-Loomwork-Actor': ACTOR, Accept: 'application/json' });
    let body: BodyInit | undefined;
    if (o.body instanceof FormData) body = o.body;
    else if (o.body !== undefined) {
      body = JSON.stringify(o.body);
      headers.set('Content-Type', 'application/json');
    }
    const res = await options.fetch(url.toString(), { method, headers, ...(body !== undefined && { body }) });
    if (method !== 'GET' && options.audit) {
      options.audit({ actor: ACTOR, tool: o.tool ?? 'unknown', method, path: url.pathname, status: res.status, at: new Date().toISOString() });
    }
    if (!res.ok) {
      const err: { message?: string; code?: string } = await res.json().catch(() => ({}));
      throw new LoomworkError(res.status, err.code, err.message ?? `Request failed (${res.status})`, err);
    }
    if (o.text) return (await res.text()) as T;
    if (res.status === 204) return undefined as T;
    const raw = await res.text();
    return (raw ? JSON.parse(raw) : undefined) as T;
  }

  return { call, hasWrite: Boolean(options.writeToken) };
}

export type Api = ReturnType<typeof createApi>;
