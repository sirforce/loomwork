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
const KEYS = new Set(['LOOMWORK_READ_TOKEN', 'LOOMWORK_PREVIEW_TOKEN']);
const MEDIA = new Set(['LOOMWORK_MEDIA_ORIGINS', 'LOOMWORK_MEDIA_ORIGIN']);
const isPlaceholder = (v: string) => v === '' || /change-me/i.test(v) || /x{8,}/.test(v);
/** A real API key: `cms_read_` or `cms_write_` and 32 hex characters. Anything else in an example is a placeholder. */
const isKey = (v: string) => /^cms_(?:read|write)_[0-9a-f]{32}$/.test(v);
const KEY_HINT = '# Empty until you add a key: copy it from .env.demo ("pnpm demo" in a Loomwork checkout), or create one in the Admin UI (Settings → API Keys).';

export interface EnvOptions {
  sample: Sample;
  /** Values from the demo stack's .env.demo (API URL and keys), when known. */
  demo?: Record<string, string>;
  /** Random secret generator (tests pass a fixed one). */
  secret?: () => string;
}

/**
 * Keep the example's layout and comments; fill in what we know: demo-stack addresses and keys (keys only when a
 * running demo stack gave them), and fresh random secrets for preview links and webhooks. Only variables the
 * starter's own `.env.example` names are written, since those are the ones the starter reads; a key we don't have
 * is left empty, never a made-up value.
 */
export function buildEnv(example: string, options: EnvOptions): string {
  const secret = options.secret ?? (() => randomBytes(24).toString('hex'));
  const demo = options.demo ?? {};
  const adminOrigin = (demo.LOOMWORK_ADMIN_ORIGIN || demo.LOOMWORK_ADMIN_URL || DEMO_STACK.adminUrl).replace(/\/+$/, '');
  const mediaOrigin = demo.LOOMWORK_MEDIA_ORIGIN || demo.LOOMWORK_MEDIA_ORIGINS || DEMO_STACK.mediaOrigin;
  const lines: string[] = [];
  for (const line of example.split(/\r?\n/)) {
    // The Admin UI origin is commented out in some examples: it is known for the demo stack, so set it
    const commented = /^(\s*)#\s*(LOOMWORK_ADMIN_ORIGIN)=.*$/.exec(line);
    const m = commented ?? /^(\s*)([A-Za-z_][A-Za-z0-9_]*)=(.*)$/.exec(line);
    if (!m) {
      lines.push(line);
      continue;
    }
    const [, indent, key, value = ''] = m as unknown as [string, string, string, string | undefined];
    if (key === 'LOOMWORK_API_URL' && demo[key]) lines.push(`${indent}${key}=${demo[key]}`);
    else if (key === 'LOOMWORK_ADMIN_ORIGIN') lines.push(`${indent}${key}=${adminOrigin}`);
    else if (KEYS.has(key)) {
      const known = demo[key] || (isKey(value.trim()) ? value.trim() : '');
      if (!known && lines[lines.length - 1] !== KEY_HINT) lines.push(KEY_HINT);
      lines.push(`${indent}${key}=${known}`);
    } else if (MEDIA.has(key) && (value.trim() === '' || value.trim() === DEMO_STACK.mediaOrigin)) lines.push(`${indent}${key}=${mediaOrigin}`);
    else if (SECRETS.has(key) && isPlaceholder(value)) lines.push(`${indent}${key}=${secret()}`);
    else lines.push(line);
  }
  while (lines.length && lines[lines.length - 1] === '') lines.pop();
  const header = [
    `# Written by create-loomwork-site for the local demo stack ("pnpm demo ${options.sample}" in a Loomwork checkout):`,
    `# API ${demo.LOOMWORK_API_URL || DEMO_STACK.apiUrl}, Admin UI ${demo.LOOMWORK_ADMIN_URL || adminOrigin}, media ${mediaOrigin}.`,
    '# Using another Loomwork? Change LOOMWORK_API_URL, the keys and the media and Admin UI origins below.',
    '# Keep this file out of version control. For production, set these as environment variables instead.',
  ];
  return [...header, '', ...lines, ''].join('\n');
}
