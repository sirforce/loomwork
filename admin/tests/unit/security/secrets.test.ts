import { describe, it, expect } from 'vitest';
import { assertProductionSecrets, isKnownInsecureSecret } from '../../../src/lib/secrets';

describe('assertProductionSecrets', () => {
  it('knows the compose defaults', () => {
    expect(isKnownInsecureSecret('BETTER_AUTH_SECRET', 'loomwork-local-insecure-better-auth-secret')).toBe(true);
    expect(isKnownInsecureSecret('BETTER_AUTH_SECRET', 'a-real-random-secret-value-here')).toBe(false);
  });

  it('throws in production without the allow flag', () => {
    expect(() =>
      assertProductionSecrets({
        BETTER_AUTH_SECRET: 'loomwork-local-insecure-better-auth-secret',
        KEY_ENCRYPTION_SECRET: 'ok',
        PROVISIONING_SECRET: 'ok',
      })
    ).toThrow(/Refusing to start/);
  });

  it('warns when ALLOW_INSECURE_DEFAULT_SECRETS=true', () => {
    const result = assertProductionSecrets({
      ALLOW_INSECURE_DEFAULT_SECRETS: 'true',
      BETTER_AUTH_SECRET: 'loomwork-local-insecure-better-auth-secret',
      KEY_ENCRYPTION_SECRET: 'loomwork-local-insecure-key-encryption-secret',
      PROVISIONING_SECRET: 'loomwork-local-insecure-provisioning-secret',
    });
    expect(result.insecure).toEqual(
      expect.arrayContaining(['BETTER_AUTH_SECRET', 'KEY_ENCRYPTION_SECRET', 'PROVISIONING_SECRET'])
    );
    expect(result.warnings.length).toBeGreaterThan(0);
  });

  it('passes with real secrets', () => {
    expect(
      assertProductionSecrets({
        BETTER_AUTH_SECRET: 'real-better-auth-secret-value-32chars',
        KEY_ENCRYPTION_SECRET: 'real-key-encryption-secret-value',
        PROVISIONING_SECRET: 'real-provisioning-secret-value',
      })
    ).toEqual({ insecure: [], warnings: [] });
  });
});
