import type { IncomingMessage, ServerResponse } from 'node:http';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import type { LoomworkMcpOptions } from './context.js';
import { createLoomworkMcpServer } from './server.js';

/**
 * Handle one Streamable HTTP request statelessly: a fresh server and transport per request, so each request
 * carries its own credentials (the caller's bearer key) and nothing is shared between callers.
 * `body` is the already-parsed JSON body, when the host framework parsed it.
 */
export async function handleStreamableHttp(
  req: IncomingMessage,
  res: ServerResponse,
  options: LoomworkMcpOptions,
  body?: unknown
): Promise<void> {
  const server = createLoomworkMcpServer(options);
  const transport = new StreamableHTTPServerTransport({ enableJsonResponse: true }) // no sessionIdGenerator: stateless;
  res.on('close', () => {
    void transport.close();
    void server.close();
  });
  await server.connect(transport);
  await transport.handleRequest(req, res, body);
}
