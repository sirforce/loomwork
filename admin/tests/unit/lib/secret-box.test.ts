import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { seal, open } from '../../../src/lib/secret-box';

describe('secret-box', () => {
  const original = { ...process.env };
  beforeEach(() => {
    process.env.KEY_ENCRYPTION_SECRET = 'test-secret-that-is-long-enough-1234567890';
  });
  afterEach(() => {
    process.env = { ...original };
  });

  it('round-trips a value', () => {
    const sealed = seal('cms_write_abc123');
    expect(sealed).not.toContain('cms_write_abc123');
    expect(open(sealed)).toBe('cms_write_abc123');
  });

  it('produces a different ciphertext each time', () => {
    expect(seal('same')).not.toBe(seal('same'));
  });

  it('rejects a tampered value', () => {
    const sealed = seal('secret');
    const [v, iv, tag, data] = sealed.split('.');
    const flipped = Buffer.from(data, 'base64url');
    flipped[0] ^= 0xff;
    expect(() => open([v, iv, tag, flipped.toString('base64url')].join('.'))).toThrow();
  });

  it('cannot open a value sealed with another secret', () => {
    const sealed = seal('secret');
    process.env.KEY_ENCRYPTION_SECRET = 'a-completely-different-secret-0987654321';
    expect(() => open(sealed)).toThrow();
  });

  it('requires a secret in production', () => {
    delete process.env.KEY_ENCRYPTION_SECRET;
    vi.stubEnv('NODE_ENV', 'production');
    expect(() => seal('x')).toThrow(/KEY_ENCRYPTION_SECRET/);
    vi.unstubAllEnvs();
  });
});
