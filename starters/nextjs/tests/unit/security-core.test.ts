import { describe, expect, it } from 'vitest';
import { sanitizeCmsHtml, safeJsonLdScript } from '../../src/lib/loomwork/html';
import { safeRedirectPath, safeUrl } from '../../src/lib/loomwork/urls';
import { fromForwardedFor, visitorForwardHeaders, visitorIp } from '../../src/lib/loomwork/visitor-ip';
import { isPlaceholderSecret, readBodyWithLimit, secretsEqual, securityHeaders } from '../../src/lib/loomwork/security';

describe('safeUrl', () => {
  it('allows http(s), mailto, tel, paths and fragments', () => {
    expect(safeUrl('https://example.com/a')).toBe('https://example.com/a');
    expect(safeUrl('/about')).toBe('/about');
    expect(safeUrl('#section')).toBe('#section');
    expect(safeUrl('mailto:hi@example.com')).toBe('mailto:hi@example.com');
    expect(safeUrl('tel:+15551212')).toBe('tel:+15551212');
  });

  it('refuses javascript, data, protocol-relative and backslash paths', () => {
    expect(safeUrl('javascript:alert(1)')).toBeNull();
    expect(safeUrl('data:text/html,x')).toBeNull();
    expect(safeUrl('//evil.example')).toBeNull();
    expect(safeUrl('/\\evil.example')).toBeNull();
    expect(safeUrl('vbscript:x')).toBeNull();
  });
});

describe('safeRedirectPath', () => {
  const origin = 'https://coffee.example';

  it('accepts same-origin paths', () => {
    expect(safeRedirectPath('/about', origin)).toBe('/about');
    expect(safeRedirectPath('/shop?x=1#y', origin)).toBe('/shop?x=1#y');
  });

  it('refuses the open-redirect variants (backslash, tab, protocol-relative)', () => {
    expect(safeRedirectPath('/\\evil.example', origin)).toBe('/');
    expect(safeRedirectPath('/%5Cevil.example', origin)).toBe('/');
    expect(safeRedirectPath('/\t/evil.example', origin)).toBe('/');
    expect(safeRedirectPath('//evil.example', origin)).toBe('/');
    expect(safeRedirectPath('https://evil.example/', origin)).toBe('/');
  });
});

describe('sanitizeCmsHtml', () => {
  it('strips script, handlers and javascript URLs', () => {
    const out = sanitizeCmsHtml('<p>Hi<img src=x onerror=alert(1)><script>alert(1)</script></p><a href="javascript:alert(1)">x</a>');
    expect(out).not.toMatch(/onerror|script|javascript:/i);
    expect(out).toContain('Hi');
  });

  it('keeps formatting and adds noopener on target=_blank', () => {
    const out = sanitizeCmsHtml('<p><strong>A</strong></p><a href="https://example.com" target="_blank">Go</a>');
    expect(out).toContain('<strong>A</strong>');
    expect(out).toMatch(/rel="noopener noreferrer"/);
  });

  it('allows YouTube iframes and drops others', () => {
    const ok = sanitizeCmsHtml('<iframe src="https://www.youtube.com/embed/abc"></iframe>');
    expect(ok).toContain('youtube.com');
    const bad = sanitizeCmsHtml('<iframe src="https://evil.example/embed"></iframe>');
    expect(bad).not.toContain('evil.example');
  });

  it('escapes JSON-LD so </script> cannot break out', () => {
    expect(safeJsonLdScript({ a: '</script><script>alert(1)' })).toContain('\\u003c');
    expect(safeJsonLdScript({ a: '</script><script>alert(1)' })).not.toContain('</script>');
  });
});

describe('visitorIp', () => {
  it('ignores CF-Connecting-IP by default and uses the right-most X-Forwarded-For hop', () => {
    const get = (n: string) => (n === 'cf-connecting-ip' ? '1.1.1.1' : n === 'x-forwarded-for' ? '9.9.9.9, 10.0.0.1' : null);
    expect(visitorIp({ get })).toBe('10.0.0.1');
    expect(fromForwardedFor('9.9.9.9, 10.0.0.1', 1)).toBe('10.0.0.1');
  });

  it('honours CF-Connecting-IP only when opted in', () => {
    const get = (n: string) => (n === 'cf-connecting-ip' ? '1.1.1.1' : n === 'x-forwarded-for' ? '9.9.9.9' : null);
    expect(visitorIp({ get, env: { LOOMWORK_TRUST_CF_CONNECTING_IP: 'true' } })).toBe('1.1.1.1');
  });

  it('sets X-Loomwork-Visitor-IP on forwarded headers', () => {
    const h = visitorForwardHeaders({ get: (n) => (n === 'x-forwarded-for' ? '203.0.113.9' : n === 'user-agent' ? 'Test' : null) });
    expect(h['X-Loomwork-Visitor-IP']).toBe('203.0.113.9');
    expect(h['X-Forwarded-For']).toBe('203.0.113.9');
    expect(h['X-Loomwork-Visitor-User-Agent']).toBe('Test');
  });
});

describe('secrets and headers', () => {
  it('detects placeholder secrets', () => {
    expect(isPlaceholderSecret('change-me-to-a-long-random-string')).toBe(true);
    expect(isPlaceholderSecret('cms_read_xxxxxxxxxxxxxxxx')).toBe(true);
    expect(isPlaceholderSecret('a-real-random-secret-value-here')).toBe(false);
  });

  it('compares secrets in constant time', () => {
    expect(secretsEqual('abc', 'abc')).toBe(true);
    expect(secretsEqual('abc', 'abd')).toBe(false);
    expect(secretsEqual('abc', '')).toBe(false);
  });

  it('builds security headers with frame-ancestors for the admin origin', () => {
    const h = securityHeaders({ production: true, adminOrigin: 'https://cms.example' });
    expect(h['X-Content-Type-Options']).toBe('nosniff');
    expect(h['Referrer-Policy']).toBe('strict-origin-when-cross-origin');
    expect(h['Strict-Transport-Security']).toMatch(/max-age=/);
    expect(h['Content-Security-Policy']).toContain("frame-ancestors 'self' https://cms.example");
    expect(h['Content-Security-Policy']).toContain("object-src 'none'");
  });
});

describe('readBodyWithLimit', () => {
  it('caps the body even when Content-Length is missing', async () => {
    const stream = new ReadableStream({
      start(controller) {
        controller.enqueue(new TextEncoder().encode('x'.repeat(50)));
        controller.close();
      },
    });
    const req = new Request('http://x', { method: 'POST', body: stream, duplex: 'half' } as RequestInit);
    const over = await readBodyWithLimit(req, 10);
    expect(over).toEqual({ tooLarge: true });
  });
});
