import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { createLoomworkMcpServer } from '../src/server.js';
import type { LoomworkMcpOptions } from '../src/context.js';
import type { AuditEvent } from '../src/http.js';

export const READ = `cms_read_${'a'.repeat(32)}`;
export const WRITE = `cms_write_${'b'.repeat(32)}`;
export const API = 'http://cms.test';

export interface Recorded {
  method: string;
  path: string;
  query: Record<string, string>;
  headers: Headers;
  body: unknown;
  form?: FormData;
}

type Reply = unknown | Response | ((r: Recorded) => unknown | Response);

/**
 * A fake Loomwork API. Routes are "METHOD /path" (path without the query string), the reply is JSON, a Response,
 * or a function of the request. Unknown routes answer 404 NOT_FOUND.
 */
export function mockApi(routes: Record<string, Reply>) {
  const calls: Recorded[] = [];
  const fetch = async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const url = new URL(String(input));
    const method = (init.method ?? 'GET').toUpperCase();
    const rec: Recorded = {
      method,
      path: url.pathname,
      query: Object.fromEntries(url.searchParams),
      headers: new Headers(init.headers),
      body: undefined,
    };
    if (init.body instanceof FormData) rec.form = init.body;
    else if (typeof init.body === 'string') rec.body = JSON.parse(init.body);
    calls.push(rec);
    const route = routes[`${method} ${url.pathname}`];
    if (route === undefined) {
      return new Response(JSON.stringify({ code: 'NOT_FOUND', message: `No route ${method} ${url.pathname}` }), { status: 404 });
    }
    const out = typeof route === 'function' ? (route as (r: Recorded) => unknown)(rec) : route;
    if (out instanceof Response) return out.clone(); // a route may answer many times
    return new Response(JSON.stringify(out), { status: 200, headers: { 'Content-Type': 'application/json' } });
  };
  return { fetch: fetch as typeof globalThis.fetch, calls };
}

export const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

export async function connect(routes: Record<string, Reply>, opts: Partial<LoomworkMcpOptions> = {}) {
  const api = mockApi(routes);
  const audit: AuditEvent[] = [];
  const server = createLoomworkMcpServer({
    apiUrl: API,
    readToken: READ,
    fetch: api.fetch,
    audit: (e) => audit.push(e),
    ...opts,
  });
  const [a, b] = InMemoryTransport.createLinkedPair();
  await server.connect(a);
  const client = new Client({ name: 'test', version: '1.0.0' });
  await client.connect(b);

  async function call(name: string, args: Record<string, unknown> = {}) {
    const res = await client.callTool({ name, arguments: args });
    const text = (res.content as Array<{ type: string; text: string }>)[0]?.text ?? '';
    let data: unknown;
    try {
      data = JSON.parse(text);
    } catch {
      data = undefined;
    }
    return { isError: Boolean(res.isError), text, data: data as any };
  }

  return { client, call, calls: api.calls, audit };
}

export const pageType = (slug: string, fields: unknown[], extra: Record<string, unknown> = {}) => ({
  id: `pt_${slug}`,
  slug,
  name: slug,
  schema: { fields, ...extra },
  page_count: 3,
  created_at: '2026-12-01T00:00:00.000Z',
});

export const collection = (key: string, fields: unknown[]) => ({
  id: `col_${key}`,
  key,
  name: key,
  schema: { fields },
  item_count: 2,
  created_at: '2026-12-01T00:00:00.000Z',
});

export const MODEL = {
  'GET /v2/admin/components/': { data: [] as unknown[] },
  'GET /v2/admin/page-types/': {
    data: [
      pageType('service', [
        { key: 'title', type: 'short_text', required: true },
        { key: 'body', type: 'wysiwyg' },
      ]),
    ],
  },
  'GET /v2/admin/collections/': { data: [collection('team', [{ key: 'name', type: 'short_text', required: true }])] },
};

export const meta = (count: number, next: number | null = null) => ({ count, previous_page: null, next_page: next });
