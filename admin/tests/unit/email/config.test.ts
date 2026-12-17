import { describe, it, expect } from 'vitest';
import { emailConfig, appUrl } from '../../../src/lib/email/config';

const env = (vars: Record<string, string>) => vars as unknown as NodeJS.ProcessEnv;

describe('emailConfig', () => {
  it('uses Resend when a key and a sender are set', () => {
    const c = emailConfig(env({ RESEND_API_KEY: 're_test', EMAIL_FROM: 'Loomwork <no-reply@example.com>' }));
    expect(c.provider).toBe('resend');
    expect(c.apiKey).toBe('re_test');
    expect(c.from).toBe('Loomwork <no-reply@example.com>');
    expect(c.apiUrl).toBe('https://api.resend.com');
  });

  it('falls back to the console without a key, and says why', () => {
    const c = emailConfig(env({ EMAIL_FROM: 'a@example.com' }));
    expect(c.provider).toBe('console');
    expect(c.problem).toMatch(/RESEND_API_KEY/);
  });

  it('falls back to the console without a sender', () => {
    const c = emailConfig(env({ RESEND_API_KEY: 're_test' }));
    expect(c.provider).toBe('console');
    expect(c.problem).toMatch(/EMAIL_FROM/);
  });

  it('a key and sender win over EMAIL_PROVIDER=console (the old placeholder in deploy templates)', () => {
    const c = emailConfig(env({ EMAIL_PROVIDER: 'console', RESEND_API_KEY: 're_test', EMAIL_FROM: 'a@example.com' }));
    expect(c.provider).toBe('resend');
  });

  it('treats blank values as unset and knows production', () => {
    const c = emailConfig(env({ RESEND_API_KEY: '  ', EMAIL_FROM: '', NODE_ENV: 'production' }));
    expect(c.provider).toBe('console');
    expect(c.production).toBe(true);
  });

  it('lets tests point at a mock Resend endpoint', () => {
    const c = emailConfig(env({ RESEND_API_KEY: 're_test', EMAIL_FROM: 'a@example.com', RESEND_API_URL: 'http://127.0.0.1:9/' }));
    expect(c.apiUrl).toBe('http://127.0.0.1:9');
  });
});

describe('appUrl', () => {
  it('prefers BETTER_AUTH_URL, then NEXT_PUBLIC_APP_URL, without a trailing slash', () => {
    expect(appUrl(env({ BETTER_AUTH_URL: 'https://cms.example.com/', NEXT_PUBLIC_APP_URL: 'https://x.example.com' }))).toBe('https://cms.example.com');
    expect(appUrl(env({ NEXT_PUBLIC_APP_URL: 'https://x.example.com' }))).toBe('https://x.example.com');
    expect(appUrl(env({}))).toBe('http://localhost:3801');
  });
});
