#!/usr/bin/env node
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { optionsFromEnv } from './env.js';
import { createLoomworkMcpServer } from './server.js';
import { usageFor } from './usage.js';

declare const __LOOMWORK_MCP_VERSION__: string;

async function main() {
  const text = usageFor(process.argv.slice(2), __LOOMWORK_MCP_VERSION__);
  if (text !== null) {
    const unknown = text.startsWith('Unknown argument');
    (unknown ? process.stderr : process.stdout).write(`${text}\n`);
    process.exit(unknown ? 2 : 0);
  }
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
