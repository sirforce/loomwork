import { describe, expect, it } from 'vitest';
import { securityHeaders } from '../../src/lib/security-headers';

describe('securityHeaders', () => {
  it('sets the baseline headers and CSP directives', () => {
    const h = securityHeaders({ production: false });
    expect(h['X-Content-Type-Options']).toBe('nosniff');
    expect(h['Referrer-Policy']).toBe('strict-origin-when-cross-origin');
    expect(h['Permissions-Policy']).toContain('camera=()');
    expect(h['Content-Security-Policy']).toMatch(/base-uri 'self'/);
    expect(h['Content-Security-Policy']).toMatch(/object-src 'none'/);
    expect(h['Content-Security-Policy']).toMatch(/form-action 'self'/);
    expect(h['Content-Security-Policy']).toMatch(/frame-ancestors 'self'/);
    expect(h['Strict-Transport-Security']).toBeUndefined();
  });

  it('adds HSTS in production and Turnstile / PostHog sources when configured', () => {
    const h = securityHeaders({
      production: true,
      turnstile: true,
      posthogHost: 'https://us.i.posthog.com',
    });
    expect(h['Strict-Transport-Security']).toMatch(/max-age=/);
    expect(h['Content-Security-Policy']).toContain('challenges.cloudflare.com');
    expect(h['Content-Security-Policy']).toContain('us.i.posthog.com');
  });
});
