/**
 * What the stdio server prints instead of starting: usage, the version, or a complaint about an argument it does
 * not know. The server itself takes no arguments (an MCP client starts it and talks to it over stdin and stdout),
 * so a person who runs it by hand to see what it is would otherwise get silence.
 */
export const USAGE = `Usage: loomwork-mcp

An MCP server for the Loomwork headless CMS. An MCP client (Claude Code, Cursor, …) starts it and talks to it
over stdin and stdout; run by hand it waits for a client.

Settings (environment variables)
  LOOMWORK_API_URL               The API's base URL, e.g. http://localhost:3800 (no /v2). Required.
  LOOMWORK_READ_TOKEN            An environment read key (cms_read_…). Required unless a write key is set.
  LOOMWORK_WRITE_TOKEN           A write key (cms_write_…). Turns on the write tools.
                                 Use a development environment key, never production.
  LOOMWORK_MCP_MAX_RESULT_CHARS  Cap on each tool result in characters (default 60000).

Add it to Claude Code
  claude mcp add loomwork \\
    -e LOOMWORK_API_URL=http://localhost:3800 \\
    -e LOOMWORK_READ_TOKEN=cms_read_... \\
    -- npx -y @loomwork-cms/mcp

Options
  --help, -h      Show this help
  --version, -v   Show the version

Docs: https://www.loomwork.link/docs/build-with-ai/`;

/** The text to print and exit with, or null to start the server. */
export function usageFor(argv: string[], version: string): string | null {
  if (argv.length === 0) return null;
  if (argv.includes('--help') || argv.includes('-h')) return USAGE;
  if (argv.includes('--version') || argv.includes('-v')) return version;
  return `Unknown argument "${argv[0]}". loomwork-mcp takes no arguments; see --help.`;
}
