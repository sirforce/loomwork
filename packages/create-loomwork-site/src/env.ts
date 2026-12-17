/** Write a starter's `.env` from its `.env.example`, with local demo-stack defaults. */
import { randomBytes } from 'node:crypto';
import { DEMO_STACK, type Sample } from './frameworks.js';

/** Parse KEY=value lines (comments and blanks ignored; no quoting rules needed for these files). */
export function parseEnv(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const line of text.split(/\r?\n/)) {
    const m = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/.exec(line);
    if (m) out[m[1]!] = m[2]!.trim().replace(/^(['"])(.*)\1$/, '$2');
  }
  return out;
}

const SECRETS = new Set(['LOOMWORK_PREVIEW_SECRET', 'LOOMWORK_WEBHOOK_SECRET']);
const isPlaceholder = (v: string) => v === '' || /change-me/i.test(v) || /x{8,}/.test(v);

export interface EnvOptions {
  sample: Sample;
  /** Values from the demo stack's .env.demo (API URL and keys), when known. */
  demo?: Record<string, string>;
  /** Random secret generator (tests pass a fixed one). */
  secret?: () => string;
}

/**
 * Keep the example's layout and comments; fill in what we know: demo-stack keys (when given), fresh random
 * secrets for preview links and webhooks, and the sample set and Admin UI URL for the demo stack.
 */
export function buildEnv(example: string, options: EnvOptions): string {
  const secret = options.secret ?? (() => randomBytes(24).toString('hex'));
  const demo = options.demo ?? {};
  const fromDemo = ['LOOMWORK_API_URL', 'LOOMWORK_READ_TOKEN', 'LOOMWORK_PREVIEW_TOKEN', 'LOOMWORK_ADMIN_URL'];
  const seen = new Set<string>();
  const lines = example.split(/\r?\n/).map((line) => {
    const m = /^(\s*)([A-Za-z_][A-Za-z0-9_]*)=(.*)$/.exec(line);
    if (!m) return line;
    const [, indent, key, value] = m as unknown as [string, string, string, string];
    seen.add(key);
    if (fromDemo.includes(key) && demo[key]) return `${indent}${key}=${demo[key]}`;
    if (SECRETS.has(key) && isPlaceholder(value)) return `${indent}${key}=${secret()}`;
    return line;
  });
  while (lines.length && lines[lines.length - 1] === '') lines.pop();
  const extra: string[] = [];
  if (!seen.has('LOOMWORK_ADMIN_URL')) extra.push(`LOOMWORK_ADMIN_URL=${demo.LOOMWORK_ADMIN_URL || DEMO_STACK.adminUrl}`);
  if (!seen.has('LOOMWORK_SAMPLE_SET')) extra.push(`LOOMWORK_SAMPLE_SET=${options.sample}`);
  const header = [
    `# Written by create-loomwork-site for the local demo stack ("pnpm demo ${options.sample}" in a Loomwork checkout).`,
    '# Keep this file out of version control. For production, set these as environment variables instead.',
  ];
  const keysMissing = !demo.LOOMWORK_READ_TOKEN;
  if (keysMissing) {
    header.push(
      '# Keys: copy LOOMWORK_READ_TOKEN and LOOMWORK_PREVIEW_TOKEN from the checkout\'s .env.demo after',
      '# "pnpm demo", or create them in the Admin UI (Settings → API keys).'
    );
  }
  return [...header, '', ...lines, '', '# Demo stack', ...extra, ''].join('\n');
}
