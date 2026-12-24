import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { createContext, type LoomworkMcpOptions } from './context.js';
import { GUIDE_PAGES } from './generated/guide.js';
import { registerPrompts } from './prompts.js';
import { registerResources } from './resources.js';
import { registerReadTools } from './tools/read.js';
import { registerWriteTools } from './tools/write.js';

export const SERVER_NAME = 'loomwork';
declare const __LOOMWORK_MCP_VERSION__: string | undefined;
/** From package.json when built; the fallback is for running from source */
export const SERVER_VERSION = typeof __LOOMWORK_MCP_VERSION__ === 'string' ? __LOOMWORK_MCP_VERSION__ : '0.2.0';

const INSTRUCTIONS = [
  'Loomwork is a headless CMS. This server reads and (with a write key) drafts content in ONE Loomwork environment.',
  'Start with describe_content_model. Read with list_content, get_content and search_content.',
  'Writes create drafts; publish and edits to published content need the user to agree first (confirm: true).',
  'With a write key you can also build the content model (create_page_type, create_collection, create_component and their update tools); a model change that touches content first answers what it would do and needs confirm: true. Run content_report before asking the user to publish.',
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
