import type { LoomworkMcpOptions } from './context.js';
import type { AuditEvent } from './http.js';

const KEY = /^cms_(read|write)_[a-f0-9]{32}$/;

/** Options from LOOMWORK_API_URL, LOOMWORK_READ_TOKEN, LOOMWORK_WRITE_TOKEN and LOOMWORK_MCP_MAX_RESULT_CHARS. */
export function optionsFromEnv(
  env: Record<string, string | undefined> = process.env,
  log: (line: string) => void = (l) => process.stderr.write(`${l}\n`)
): LoomworkMcpOptions {
  const apiUrl = env.LOOMWORK_API_URL?.trim();
  const readToken = env.LOOMWORK_READ_TOKEN?.trim() || undefined;
  const writeToken = env.LOOMWORK_WRITE_TOKEN?.trim() || undefined;
  if (!apiUrl) throw new Error('Set LOOMWORK_API_URL to your Loomwork API, e.g. http://localhost:3800');
  if (!readToken && !writeToken) throw new Error('Set LOOMWORK_READ_TOKEN (cms_read_…) and optionally LOOMWORK_WRITE_TOKEN (cms_write_…)');
  if (readToken && !KEY.test(readToken)) throw new Error('LOOMWORK_READ_TOKEN does not look like a Loomwork key (cms_read_ + 32 hex)');
  if (writeToken && !writeToken.startsWith('cms_write_')) throw new Error('LOOMWORK_WRITE_TOKEN must be a write key (cms_write_ + 32 hex)');
  if (writeToken && !KEY.test(writeToken)) throw new Error('LOOMWORK_WRITE_TOKEN does not look like a Loomwork key (cms_write_ + 32 hex)');
  const max = Number(env.LOOMWORK_MCP_MAX_RESULT_CHARS);
  return {
    apiUrl,
    readToken,
    writeToken,
    ...(Number.isFinite(max) && max > 1000 && { maxResultChars: max }),
    // Writes are logged to stderr (stdout carries the protocol)
    audit: (e: AuditEvent) => log(JSON.stringify({ audit: e })),
  };
}
