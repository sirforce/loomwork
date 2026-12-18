import { describe, it, expect } from 'vitest';
import { redactSecrets } from '../../../src/lib/forms/redact-secrets';

describe('redactSecrets', () => {
  it('redacts webhook secrets and token query params', () => {
    const out = redactSecrets({
      pipeline: [{ type: 'webhook', url: 'https://hooks.example/x?token=abc', secret: 's3cret' }],
      notify_to: 'ops@example.com',
    });
    expect(out).toEqual({
      pipeline: [{ type: 'webhook', url: 'https://hooks.example/x?token=%5Bredacted%5D', secret: '[redacted]' }],
      notify_to: 'ops@example.com',
    });
  });
});
