import { createRequire } from 'node:module';
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Node closes idle keep-alive connections after 5 s; a proxy in front (Railway, a load balancer, a tunnel) that
 * reuses one just as it closes gets an incomplete response. Proxies retry GETs but not POSTs, so form submissions
 * failed with "invalid or incomplete HTTP response". The image preloads scripts/keep-alive.cjs to outlast them.
 */
const root = join(__dirname, '../..');

describe('keep-alive', () => {
  it('servers keep idle connections longer than the proxy in front', async () => {
    createRequire(import.meta.url)(join(root, 'scripts/keep-alive.cjs'));
    const server = createServer();
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
    expect(server.keepAliveTimeout).toBeGreaterThanOrEqual(65_000);
    expect(server.headersTimeout).toBeGreaterThan(server.keepAliveTimeout);
    await new Promise((done) => server.close(done));
  });

  it('the Docker image preloads it', () => {
    const runtime = readFileSync(join(root, 'Dockerfile'), 'utf8').split(/^FROM /m).pop()!;
    expect(runtime).toMatch(/COPY \S*scripts\/keep-alive\.cjs \.\/keep-alive\.cjs/);
    expect(runtime).toMatch(/NODE_OPTIONS="?--require=\/app\/keep-alive\.cjs/);
  });
});
