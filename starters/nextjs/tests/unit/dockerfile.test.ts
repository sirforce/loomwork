import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// The runtime runs as `node`; Next.js writes regenerated pages and optimised images under .next/cache. Without a
// writable cache directory every regeneration logs EACCES and nothing is cached.
describe('Dockerfile runtime', () => {
  const file = readFileSync(join(__dirname, '../../Dockerfile'), 'utf8');
  const runtime = file.slice(file.lastIndexOf('FROM '));

  it('gives the node user a writable .next/cache before switching to it', () => {
    expect(runtime).toMatch(/mkdir -p (\S+\/)?starters\/nextjs\/\.next\/cache/);
    expect(runtime).toMatch(/chown -R node:node (\S+\/)?starters\/nextjs\/\.next/);
    expect(runtime.indexOf('chown')).toBeLessThan(runtime.indexOf('USER node'));
  });

  it('keeps idle connections open longer than the proxy in front (Next reads KEEP_ALIVE_TIMEOUT)', () => {
    const ms = Number(runtime.match(/KEEP_ALIVE_TIMEOUT=(\d+)/)?.[1]);
    expect(ms).toBeGreaterThanOrEqual(65_000);
  });
});
