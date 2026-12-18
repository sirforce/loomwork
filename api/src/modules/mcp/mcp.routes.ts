import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { handleStreamableHttp } from '@loomwork-cms/mcp';
import { apiAuth } from '../../shared/middleware/api-auth.js';
import { extractToken } from '../../shared/auth/token.js';

/** Base URL the in-process MCP server calls; requests never leave the process (see injectFetch). */
const INTERNAL_BASE = 'http://loomwork.internal';

/**
 * A fetch that answers from this Fastify app with inject(), so the MCP tools go through the same routes,
 * validation and auth as any other API client, without a network hop. `remoteAddress` is the outer caller's
 * address: the inner requests then count against that caller's rate limit, not one bucket shared by everybody.
 */
export function injectFetch(app: FastifyInstance, remoteAddress?: string): typeof fetch {
  return (async (input: string | URL | Request, init?: RequestInit) => {
    const req = new Request(input, init);
    const url = new URL(req.url);
    const body = req.body ? Buffer.from(await req.arrayBuffer()) : undefined;
    const res = await app.inject({
      method: req.method as 'GET',
      url: url.pathname + url.search,
      headers: Object.fromEntries(req.headers),
      ...(remoteAddress && { remoteAddress }),
      ...(body && { payload: body }),
    });
    const headers = new Headers();
    for (const [k, v] of Object.entries(res.headers)) {
      if (v !== undefined) headers.set(k, Array.isArray(v) ? v.join(', ') : String(v));
    }
    const empty = res.statusCode === 204 || res.statusCode === 304;
    return new Response(empty ? null : res.rawPayload, { status: res.statusCode, headers });
  }) as typeof fetch;
}

export interface McpRoutesOptions {
  /** Defaults to MCP_ENABLED=true. */
  enabled?: boolean;
}

/**
 * Spec 054: the Loomwork MCP server over Streamable HTTP at /mcp, off unless MCP_ENABLED=true.
 * Authenticated with the API's own keys; a read key gets the read tools only, a write key gets the write tools.
 * Stateless: each request builds a server with the caller's key.
 */
export async function mcpRoutes(fastify: FastifyInstance, opts: McpRoutesOptions = {}): Promise<void> {
  const enabled = opts.enabled ?? process.env.MCP_ENABLED === 'true';
  if (!enabled) return;
  const handler = async (request: FastifyRequest, reply: FastifyReply) => {
    const queryToken = (request.query as Record<string, unknown> | undefined)?.auth_token;
    const token = extractToken(request.headers.authorization, typeof queryToken === 'string' ? queryToken : undefined)!;
    const write = request.tokenType === 'WRITE';
    reply.hijack();
    await handleStreamableHttp(
      request.raw,
      reply.raw,
      {
        apiUrl: INTERNAL_BASE,
        readToken: token,
        writeToken: write ? token : undefined,
        fetch: injectFetch(fastify, request.ip),
        audit: (event) => request.log.info({ audit: event, organization: request.organization?.id }, 'mcp write'),
      },
      request.body
    );
  };

  fastify.route({
    method: ['GET', 'POST', 'DELETE'],
    url: '/mcp',
    preHandler: apiAuth(),
    schema: { hide: true },
    handler,
  });
}
