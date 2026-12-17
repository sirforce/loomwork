/**
 * Showcase credentials, read at runtime from the gitignored `.showcase/local-stack.env` (same lookup as
 * e2e/showcase/lib/secrets.ts). Never printed: sign-in happens over HTTP before any recording starts, so no
 * login form or password ever appears in a video.
 */
import { execSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { HERE } from './config.mjs';

function showcaseDir() {
  const candidates = [process.env.SHOWCASE_DIR, resolve(HERE, '../../../../.showcase')];
  try {
    const common = execSync('git rev-parse --path-format=absolute --git-common-dir', { cwd: HERE, stdio: ['ignore', 'pipe', 'ignore'] })
      .toString()
      .trim();
    candidates.push(resolve(common, '..', '.showcase'));
  } catch {
    /* not a git checkout */
  }
  return candidates.find((c) => c && existsSync(resolve(c, 'local-stack.env'))) ?? null;
}

let cache = null;
function stackEnv() {
  if (cache) return cache;
  cache = {};
  const dir = showcaseDir();
  if (!dir) return cache;
  for (const raw of readFileSync(resolve(dir, 'local-stack.env'), 'utf8').split(/\r?\n/)) {
    const m = /^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)=(.*)$/.exec(raw.trim());
    if (m) cache[m[1]] = m[2].replace(/^(['"])(.*)\1$/, '$2');
  }
  return cache;
}

export const ADMIN_EMAIL = process.env.E2E_ADMIN_EMAIL ?? 'admin@loomwork.local';
export const VISITOR_EMAIL = process.env.E2E_VISITOR_EMAIL ?? 'demo@loomwork.link';
export const adminPassword = () => process.env.E2E_ADMIN_PASSWORD ?? stackEnv().LOOMWORK_ADMIN_PASSWORD;
export const visitorPassword = () => process.env.E2E_VISITOR_PASSWORD ?? stackEnv().SHOWCASE_VISITOR_PASSWORD;

/** Every secret value of the stack, to check that none of them is on screen. */
export function secretValues() {
  return [...Object.values(stackEnv()), process.env.E2E_ADMIN_PASSWORD, process.env.E2E_VISITOR_PASSWORD].filter((v) => v && v.length >= 8);
}

const KEY_RE = /cms_(read|write)_[0-9a-f]{32}/g;
export function scrub(text) {
  let s = String(text ?? '').replace(KEY_RE, (_m, k) => `cms_${k}_[redacted]`);
  for (const v of secretValues()) s = s.split(v).join('[redacted]');
  return s;
}
