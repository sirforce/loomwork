import { describe, it, expect } from 'vitest';
import { assertProductionSecrets, isKnownInsecureSecret, KNOWN_INSECURE_SECRETS } from './secrets.js';

const safe = {
  NODE_ENV: 'production',
  JWT_SECRET: 'a-real-jwt-secret-at-least-32-chars-long!!',
  PROVISIONING_SECRET: 'a-real-provisioning-secret-hex-value',
  COMMERCE_SECRET_KEY: 'a-real-commerce-secret-at-least-32',
  FORMS_TOKEN_SECRET: 'a-real-forms-token-secret-value!!',
};

describe('production secret guard', () => {
  it('knows the zod, compose and .env.example JWT defaults', () => {
    for (const v of KNOWN_INSECURE_SECRETS.JWT_SECRET!) {
      expect(isKnownInsecureSecret('JWT_SECRET', v)).toBe(true);
    }
  });

  it('accepts strong secrets', () => {
    expect(assertProductionSecrets(safe)).toEqual({ insecure: [], warnings: [] });
  });

  it('refuses a default JWT_SECRET in production', () => {
    expect(() =>
      assertProductionSecrets({
        ...safe,
        JWT_SECRET: 'development-jwt-secret-change-in-production-32chars',
      })
    ).toThrow(/JWT_SECRET/);
  });

  it('refuses the compose provisioning and commerce defaults', () => {
    expect(() =>
      assertProductionSecrets({
        ...safe,
        PROVISIONING_SECRET: 'loomwork-local-insecure-provisioning-secret',
        COMMERCE_SECRET_KEY: 'loomwork-local-insecure-commerce-secret',
      })
    ).toThrow(/PROVISIONING_SECRET.*COMMERCE_SECRET_KEY|COMMERCE_SECRET_KEY.*PROVISIONING_SECRET/);
  });

  it('refuses a missing PROVISIONING_SECRET', () => {
    expect(() =>
      assertProductionSecrets({ ...safe, PROVISIONING_SECRET: '' })
    ).toThrow(/PROVISIONING_SECRET/);
  });

  it('refuses when forms HMAC would fall back to a default JWT or the hard-coded string', () => {
    expect(() =>
      assertProductionSecrets({
        ...safe,
        FORMS_TOKEN_SECRET: undefined,
        JWT_SECRET: 'development-jwt-secret-change-in-production-32chars',
      })
    ).toThrow(/FORMS_TOKEN_SECRET|JWT_SECRET/);
  });

  it('starts with a loud warning when ALLOW_INSECURE_DEFAULT_SECRETS=true', () => {
    const result = assertProductionSecrets({
      ...safe,
      JWT_SECRET: 'loomwork-local-insecure-jwt-secret-change-me',
      ALLOW_INSECURE_DEFAULT_SECRETS: 'true',
    });
    expect(result.insecure).toContain('JWT_SECRET');
    expect(result.warnings.some((w) => w.includes('JWT_SECRET'))).toBe(true);
  });
});
