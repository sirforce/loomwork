/**
 * Every browser call to the proxies (/api/cms, /api/commerce, /api/forms) goes through proxyFetch, which names the
 * environment the page shows. Writes without it are refused, so a caller that used plain fetch would break; this
 * test finds such a caller before a person does.
 */
import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(__dirname, '../../..');
const SRC = path.join(ROOT, 'src');
const PROXY_PATH = /['"`]\/api\/(cms|commerce|forms)\b/;
/** fetch( not preceded by a word character or a dot (so proxyFetch( and window.fetch( are told apart) */
const BARE_FETCH = /(?<![\w.$])fetch\(\s*([^,)]*)/g;
/** Plain fetch is fine for the session routes, which take no environment */
const ALLOWED_TARGET = /^['"`]\/api\/session\//;

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) return files(full);
    return /\.(ts|tsx)$/.test(name) ? [full] : [];
  });
}

const callers = files(SRC).filter((file) => {
  const rel = path.relative(ROOT, file);
  // The proxies themselves, and the middleware that only rewrites their URLs
  if (rel.startsWith(path.join('src', 'app', 'api'))) return false;
  if (rel === path.join('src', 'middleware.ts')) return false;
  return PROXY_PATH.test(readFileSync(file, 'utf8'));
});

describe('proxy callers', () => {
  it('finds the callers', () => {
    expect(callers.length).toBeGreaterThanOrEqual(10);
  });

  it('call the proxies only through proxyFetch', () => {
    const bare: string[] = [];
    for (const file of callers) {
      const source = readFileSync(file, 'utf8');
      for (const match of source.matchAll(BARE_FETCH)) {
        if (!ALLOWED_TARGET.test(match[1]!.trim())) bare.push(`${path.relative(ROOT, file)}: fetch(${match[1]}`);
      }
    }
    expect(bare).toEqual([]);
  });
});
