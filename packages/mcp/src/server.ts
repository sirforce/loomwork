import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { createContext, type LoomworkMcpOptions } from './context.js';
import { GUIDE_PAGES } from './generated/guide.js';
import { registerPrompts } from './prompts.js';
import { registerResources } from './resources.js';
import { registerReadTools } from './tools/read.js';
import { registerWriteTools } from './tools/write.js';

export const SERVER_NAME = 'loomwork';
export const SERVER_VERSION = '0.1.0';

const INSTRUCTIONS = [
  'Loomwork is a headless CMS. This server reads and (with a write key) drafts content in ONE Loomwork environment.',
  'Start with describe_content_model. Read with list_content, get_content and search_content.',
  'Writes create drafts; publish and edits to published content need the user to agree first (confirm: true).',
  'Never put API keys, form submissions or other personal data into code, commits or logs.',
  'The developer guide is available as loomwork://guide/{page} resources.',
].join(' ');

/** A Loomwork MCP server. Write tools are registered only when a write key is configured. */
export function createLoomworkMcpServer(options: LoomworkMcpOptions): McpServer {
  const ctx = createContext(options);
  const server = new McpServer(
    { name: SERVER_NAME, version: SERVER_VERSION, title: 'Loomwork' },
    { instructions: INSTRUCTIONS, capabilities: { tools: {}, resources: {}, prompts: {} } }
  );
  registerReadTools(server, ctx);
  if (ctx.hasWrite) registerWriteTools(server, ctx);
  registerResources(server, ctx, options.guide ?? GUIDE_PAGES);
  registerPrompts(server, ctx);
  return server;
}
