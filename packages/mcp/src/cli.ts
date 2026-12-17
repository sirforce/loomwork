#!/usr/bin/env node
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { optionsFromEnv } from './env.js';
import { createLoomworkMcpServer } from './server.js';

async function main() {
  const options = optionsFromEnv();
  const server = createLoomworkMcpServer(options);
  await server.connect(new StdioServerTransport());
  process.stderr.write(
    `loomwork-mcp: connected to ${options.apiUrl} (${options.writeToken ? 'read and write tools' : 'read-only tools'})\n`
  );
}

main().catch((err) => {
  process.stderr.write(`loomwork-mcp: ${err instanceof Error ? err.message : String(err)}\n`);
  process.exit(1);
});
