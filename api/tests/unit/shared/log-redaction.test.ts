import { describe, it, expect } from 'vitest';
import { Writable } from 'node:stream';
import { hasPathToken, redactUrl } from '../../../src/shared/logging/redact.js';
import { buildApp } from '../../../src/app.js';

describe('redactUrl', () => {
  it('hides auth_token values and keeps the rest', () => {
    expect(redactUrl('/v2/posts/?auth_token=cms_read_abc&page=2')).toBe('/v2/posts/?auth_token=%5Bredacted%5D&page=2');
    expect(redactUrl('/v2/posts/?page=2')).toBe('/v2/posts/?page=2');
    expect(redactUrl('/health')).toBe('/health');
  });

  it('hides a draft\'s resume token: it opens a respondent\'s saved answers', () => {
    const token = 'Zk3vQ9y1c0mPq7d2LxW8uTn5rBhJ4sAaEeIiOoUu-_x';
    expect(redactUrl(`/v2/forms/contact/drafts/${token}/`)).toBe('/v2/forms/contact/drafts/[redacted]/');
    expect(redactUrl(`/v2/forms/contact/drafts/${token}/?auth_token=cms_read_abc`)).toBe('/v2/forms/contact/drafts/[redacted]/?auth_token=%5Bredacted%5D');
    expect(redactUrl(`/v2/forms/contact/drafts/${token}`)).not.toContain(token);
    expect(hasPathToken(`/v2/forms/contact/drafts/${token}/`)).toBe(true);
    // Saving a draft has no token in its address
    expect(redactUrl('/v2/forms/contact/drafts/')).toBe('/v2/forms/contact/drafts/');
    expect(hasPathToken('/v2/forms/contact/drafts/')).toBe(false);
    expect(hasPathToken('/v2/forms/contact/submissions/')).toBe(false);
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
    await app.inject({ method: 'GET', url: '/v2/forms/contact/drafts/Zk3vQ9y1c0mPq7d2LxW8uTn5rBhJ4sAaEeIiOoUu-_x/' });
    await app.close();

    const log = lines.join('');
    expect(log).toContain('/v2/posts/');
    expect(log).not.toContain('cms_read_0123456789abcdef0123456789abcdef');
    expect(log).toContain('/v2/forms/contact/drafts/[redacted]/');
    expect(log).not.toContain('Zk3vQ9y1c0mPq7d2LxW8uTn5rBhJ4sAaEeIiOoUu-_x');
  });
});
