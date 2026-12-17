import { describe, it, expect } from 'vitest';
import { Writable } from 'node:stream';
import { redactUrl } from '../../../src/shared/logging/redact.js';
import { buildApp } from '../../../src/app.js';

describe('redactUrl', () => {
  it('hides auth_token values and keeps the rest', () => {
    expect(redactUrl('/v2/posts/?auth_token=cms_read_abc&page=2')).toBe('/v2/posts/?auth_token=%5Bredacted%5D&page=2');
    expect(redactUrl('/v2/posts/?page=2')).toBe('/v2/posts/?page=2');
    expect(redactUrl('/health')).toBe('/health');
  });
});

describe('request logs', () => {
  it('never contain API tokens', async () => {
    const lines: string[] = [];
    const stream = new Writable({
      write(chunk, _enc, done) {
        lines.push(chunk.toString());
        done();
      },
    });
    const app = await buildApp({ logger: { level: 'info', stream } });
    await app.ready();
    await app.inject({ method: 'GET', url: '/v2/posts/?auth_token=cms_read_0123456789abcdef0123456789abcdef' });
    await app.close();

    const log = lines.join('');
    expect(log).toContain('/v2/posts/');
    expect(log).not.toContain('cms_read_0123456789abcdef0123456789abcdef');
  });
});
