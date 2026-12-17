import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { optionsFromEnv } from '../src/env.js';
import { capResult } from '../src/result.js';
import { handleStreamableHttp } from '../src/streamable-http.js';
import { createLoomworkMcpServer } from '../src/server.js';
import { API, MODEL, READ, WRITE, mockApi } from './helpers.js';

describe('optionsFromEnv', () => {
  const lines: string[] = [];
  const log = (l: string) => lines.push(l);

  it('reads the API URL and keys', () => {
    const o = optionsFromEnv({ LOOMWORK_API_URL: 'http://x', LOOMWORK_READ_TOKEN: READ, LOOMWORK_WRITE_TOKEN: WRITE }, log);
    expect(o).toMatchObject({ apiUrl: 'http://x', readToken: READ, writeToken: WRITE });
    o.audit!({ actor: 'mcp', tool: 'publish', method: 'PATCH', path: '/v2/posts/a/', status: 202, at: 'now' });
    expect(JSON.parse(lines[0]!).audit.actor).toBe('mcp');
  });

  it('requires a URL and a key, and checks key formats', () => {
    expect(() => optionsFromEnv({ LOOMWORK_READ_TOKEN: READ }, log)).toThrow(/LOOMWORK_API_URL/);
    expect(() => optionsFromEnv({ LOOMWORK_API_URL: 'http://x' }, log)).toThrow(/LOOMWORK_READ_TOKEN/);
    expect(() => optionsFromEnv({ LOOMWORK_API_URL: 'http://x', LOOMWORK_READ_TOKEN: 'nope' }, log)).toThrow(/cms_read_/);
    expect(() => optionsFromEnv({ LOOMWORK_API_URL: 'http://x', LOOMWORK_WRITE_TOKEN: READ }, log)).toThrow(/write key/);
  });

  it('reads the result cap', () => {
    const o = optionsFromEnv({ LOOMWORK_API_URL: 'http://x', LOOMWORK_READ_TOKEN: READ, LOOMWORK_MCP_MAX_RESULT_CHARS: '20000' }, log);
    expect(o.maxResultChars).toBe(20000);
  });
});

describe('capResult', () => {
  it('returns small values whole', () => {
    expect(JSON.parse(capResult({ a: 1 }, 100))).toEqual({ a: 1 });
  });

  it('cuts non-list values with a note', () => {
    const out = capResult({ body: 'x'.repeat(1000) }, 200);
    expect(out.length).toBeLessThanOrEqual(200);
    expect(out).toMatch(/truncated/);
  });
});

describe('createLoomworkMcpServer', () => {
  it('needs an API URL and a key', () => {
    expect(() => createLoomworkMcpServer({ apiUrl: '', readToken: READ })).toThrow(/apiUrl/);
    expect(() => createLoomworkMcpServer({ apiUrl: API })).toThrow(/read key/);
  });
});

describe('handleStreamableHttp (stateless)', () => {
  let http: Server | undefined;
  afterEach(() => new Promise<void>((r) => (http ? http.close(() => r()) : r())));

  async function serve(writeToken?: string) {
    const api = mockApi(MODEL);
    http = createServer((req, res) => {
      void handleStreamableHttp(req, res, { apiUrl: API, readToken: READ, writeToken, fetch: api.fetch });
    });
    await new Promise<void>((r) => http!.listen(0, '127.0.0.1', () => r()));
    const url = `http://127.0.0.1:${(http.address() as AddressInfo).port}/`;
    const rpc = async (id: number, method: string, params: unknown = {}) => {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', 'mcp-protocol-version': '2025-06-18' },
        body: JSON.stringify({ jsonrpc: '2.0', id, method, params }),
      });
      return { status: res.status, body: (await res.json()) as any };
    };
    return { rpc, api };
  }

  it('answers initialize, tools/list and tools/call per request', async () => {
    const { rpc, api } = await serve();
    const init = await rpc(1, 'initialize', {
      protocolVersion: '2025-06-18',
      capabilities: {},
      clientInfo: { name: 't', version: '1' },
    });
    expect(init.status).toBe(200);
    expect(init.body.result.serverInfo.name).toBe('loomwork');
    const list = await rpc(2, 'tools/list');
    expect(list.body.result.tools.map((t: { name: string }) => t.name)).not.toContain('publish');
    const call = await rpc(3, 'tools/call', { name: 'describe_content_model', arguments: { include: 'collections' } });
    expect(JSON.parse(call.body.result.content[0].text).collections[0].key).toBe('team');
    expect(api.calls[0]!.headers.get('authorization')).toBe(`Bearer ${READ}`);
  });

  it('lists write tools when the request carries a write key', async () => {
    const { rpc } = await serve(WRITE);
    const list = await rpc(1, 'tools/list');
    expect(list.body.result.tools.map((t: { name: string }) => t.name)).toContain('publish');
  });
});
