/**
 * Credentials for the local showcase, read at runtime from the gitignored `.showcase/local-stack.env` of the
 * checkout that runs the stack. Never logged. `scrub()` removes them (and API keys) from any text we write.
 */
import { execSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));

function showcaseDir(): string | null {
  const candidates = [process.env.SHOWCASE_DIR, resolve(HERE, '../../../.showcase')];
  try {
    const common = execSync('git rev-parse --path-format=absolute --git-common-dir', { cwd: HERE, stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
    candidates.push(resolve(common, '..', '.showcase'));
  } catch {
    /* not a git checkout */
  }
  return candidates.find((c) => c && existsSync(resolve(c, 'local-stack.env'))) ?? null;
}

function parse(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const raw of text.split(/\r?\n/)) {
    const m = /^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)=(.*)$/.exec(raw.trim());
    if (m) out[m[1]!] = m[2]!.replace(/^(['"])(.*)\1$/, '$2');
  }
  return out;
}

let cache: Record<string, string> | null = null;
function stackEnv(): Record<string, string> {
  if (cache) return cache;
  const dir = showcaseDir();
  cache = dir ? parse(readFileSync(resolve(dir, 'local-stack.env'), 'utf8')) : {};
  return cache;
}

export const ADMIN_EMAIL = process.env.E2E_ADMIN_EMAIL ?? 'admin@loomwork.local';
export const VISITOR_EMAIL = process.env.E2E_VISITOR_EMAIL ?? 'demo@loomwork.link';

export function adminPassword(): string | undefined {
  return process.env.E2E_ADMIN_PASSWORD ?? stackEnv().LOOMWORK_ADMIN_PASSWORD;
}
export function visitorPassword(): string | undefined {
  return process.env.E2E_VISITOR_PASSWORD ?? stackEnv().SHOWCASE_VISITOR_PASSWORD;
}

const KEY_RE = /cms_(read|write)_[0-9a-f]{32}/g;

/** Remove passwords, secrets and API keys from text before it is written anywhere. */
export function scrub(text: unknown): string {
  let s = String(text ?? '').replace(KEY_RE, (_m, kind) => `cms_${kind}_[redacted]`);
  for (const v of Object.values(stackEnv())) if (v && v.length >= 8) s = s.split(v).join('[redacted]');
  for (const v of [process.env.E2E_ADMIN_PASSWORD, process.env.E2E_VISITOR_PASSWORD]) if (v && v.length >= 4) s = s.split(v).join('[redacted]');
  return s;
}
