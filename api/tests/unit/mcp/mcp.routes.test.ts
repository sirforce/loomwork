import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import Fastify, { type FastifyInstance } from 'fastify';
import { hashToken } from '../../../src/shared/auth/token.js';
import { apiAuth } from '../../../src/shared/middleware/api-auth.js';

vi.mock('../../../src/shared/database/client.js', () => ({
  prisma: { apiToken: { findUnique: vi.fn(), update: vi.fn() } },
}));

import { prisma } from '../../../src/shared/database/client.js';
import { mcpRoutes } from '../../../src/modules/mcp/mcp.routes.js';
import { setupErrorHandler } from '../../../src/shared/errors/index.js';

const READ = `cms_read_${'1'.repeat(32)}`;
const WRITE = `cms_write_${'2'.repeat(32)}`;
const UNKNOWN = `cms_read_${'3'.repeat(32)}`;
const org = { id: 'org_1', name: 'Demo' };

const HEADERS = { 'content-type': 'application/json', accept: 'application/json, text/event-stream', 'mcp-protocol-version': '2025-06-18' };
const rpc = (method: string, params: unknown = {}) => JSON.stringify({ jsonrpc: '2.0', id: 1, method, params });

describe('MCP over Streamable HTTP at /mcp', () => {
  let app: FastifyInstance;
  const seen: Array<{ auth?: string; actor?: string }> = [];

  async function build(enabled: boolean) {
    app = Fastify();
    setupErrorHandler(app);
    // A stand-in content-model route, to check that tools call the API in-process with the caller's key
    app.get('/v2/admin/collections/', { preHandler: apiAuth() }, async (request) => {
      seen.push({ auth: request.headers.authorization, actor: request.headers['x-loomwork-actor'] as string });
      return { data: [{ id: 'c1', key: 'team', name: 'Team', schema: { fields: [] }, item_count: 0, created_at: '' }] };
    });
    await app.register(mcpRoutes, { enabled });
    await app.ready();
  }

  beforeEach(() => {
    vi.clearAllMocks();
    seen.length = 0;
    vi.mocked(prisma.apiToken.findUnique).mockImplementation((async (args: { where: { token: string } }) => {
      const type = args.where.token === hashToken(READ) ? 'READ' : args.where.token === hashToken(WRITE) ? 'WRITE' : null;
      return type ? { id: `tok_${type}`, type, expiresAt: null, organization: org } : null;
    }) as never);
    vi.mocked(prisma.apiToken.update).mockResolvedValue({} as never);
  });

  afterEach(async () => {
    await app?.close();
  });

  it('is not mounted unless enabled', async () => {
    await build(false);
    const res = await app.inject({ method: 'POST', url: '/mcp', headers: { ...HEADERS, authorization: `Bearer ${READ}` }, payload: rpc('tools/list') });
    expect(res.statusCode).toBe(404);
  });

  it('rejects a missing key', async () => {
    await build(true);
    const res = await app.inject({ method: 'POST', url: '/mcp', headers: HEADERS, payload: rpc('tools/list') });
    expect(res.statusCode).toBe(401);
  });

  it('rejects a malformed or unknown key', async () => {
    await build(true);
    const bad = await app.inject({ method: 'POST', url: '/mcp', headers: { ...HEADERS, authorization: 'Bearer nope' }, payload: rpc('tools/list') });
    expect(bad.statusCode).toBe(401);
    const unknown = await app.inject({ method: 'POST', url: '/mcp', headers: { ...HEADERS, authorization: `Bearer ${UNKNOWN}` }, payload: rpc('tools/list') });
    expect(unknown.statusCode).toBe(401);
  });

  it('gives a read key the read tools only', async () => {
    await build(true);
    const res = await app.inject({ method: 'POST', url: '/mcp', headers: { ...HEADERS, authorization: `Bearer ${READ}` }, payload: rpc('tools/list') });
    expect(res.statusCode).toBe(200);
    const names = (res.json().result.tools as Array<{ name: string }>).map((t) => t.name);
    expect(names).toContain('describe_content_model');
    expect(names).not.toContain('publish');
    expect(names).not.toContain('create_draft');
  });

  it('gives a write key the write tools', async () => {
    await build(true);
    const res = await app.inject({ method: 'POST', url: '/mcp', headers: { ...HEADERS, authorization: `Bearer ${WRITE}` }, payload: rpc('tools/list') });
    const names = (res.json().result.tools as Array<{ name: string }>).map((t) => t.name);
    expect(names).toEqual(expect.arrayContaining(['publish', 'create_draft', 'create_page_type', 'export_content']));
  });

  it('runs tools against the API in-process with the caller key and the mcp actor', async () => {
    await build(true);
    const res = await app.inject({
      method: 'POST',
      url: '/mcp',
      headers: { ...HEADERS, authorization: `Bearer ${READ}` },
      payload: rpc('tools/call', { name: 'describe_content_model', arguments: { include: 'collections' } }),
    });
    expect(res.statusCode).toBe(200);
    const result = res.json().result;
    expect(result.isError).toBeFalsy();
    expect(JSON.parse(result.content[0].text).collections[0].key).toBe('team');
    expect(seen).toEqual([{ auth: `Bearer ${READ}`, actor: 'mcp' }]);
  });
});
