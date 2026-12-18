/**
 * Security hardening for the shared core: CMS HTML sanitization, safe URLs, same-origin redirect paths,
 * and visitor IP derivation (never from a client-set header by default).
 */
import { describe, expect, it } from 'vitest';
import { describeFields, formatDateTime, type Lookup } from '../src/lib/loomwork/content';
import { sanitizeCmsHtml, safeJsonLd } from '../src/lib/loomwork/sanitize';
import { safeRedirectPath } from '../src/lib/loomwork/security';
import { sameOriginPath, safeUrl } from '../src/lib/loomwork/url';
import { visitorForwardHeaders, visitorIp } from '../src/lib/loomwork/visitor-ip';

describe('safeUrl', () => {
  it('allows http(s), mailto, tel, site paths and fragments', () => {
    expect(safeUrl('https://example.com/a')).toBe('https://example.com/a');
    expect(safeUrl('/about')).toBe('/about');
    expect(safeUrl('#mixes')).toBe('#mixes');
    expect(safeUrl('mailto:hi@example.com')).toBe('mailto:hi@example.com');
    expect(safeUrl('tel:+12025550148')).toBe('tel:+12025550148');
  });

  it('refuses javascript, data, protocol-relative, backslash and control characters', () => {
    expect(safeUrl('javascript:alert(1)')).toBeNull();
    expect(safeUrl('data:text/html,<script>')).toBeNull();
    expect(safeUrl('//evil.example')).toBeNull();
    expect(safeUrl('/\\evil.example')).toBeNull();
    expect(safeUrl('/\tevil')).toBeNull();
    expect(safeUrl('https:evil')).toBeNull();
  });
});

describe('sameOriginPath / safeRedirectPath', () => {
  it('accepts ordinary site paths and rejects open-redirect tricks', () => {
    expect(sameOriginPath('/about')).toBe('/about');
    expect(sameOriginPath('/events?x=1#y')).toBe('/events?x=1#y');
    expect(safeRedirectPath('/\\evil.example')).toBe('/');
    expect(safeRedirectPath('//evil.example')).toBe('/');
    expect(safeRedirectPath('/%5Cevil.example')).toBe('/');
    expect(safeRedirectPath('/%09/evil.example')).toBe('/');
    expect(safeRedirectPath('https://evil.example/')).toBe('/');
    expect(safeRedirectPath('javascript:alert(1)')).toBe('/');
  });
});

describe('sanitizeCmsHtml', () => {
  it('strips script, handlers and unsafe schemes, keeps formatting and safe links', () => {
    const html = sanitizeCmsHtml(
      `<p>Hello <strong>there</strong></p><img src=x onerror=alert(1)><a href="javascript:alert(1)">x</a><a href="/ok" target="_blank">ok</a><script>alert(1)</script>`
    );
    expect(html).toContain('<strong>there</strong>');
    expect(html).not.toContain('onerror');
    expect(html).not.toContain('javascript:');
    expect(html).not.toContain('<script');
    expect(html).toContain('rel="noopener noreferrer"');
    expect(html).toContain('href="/ok"');
  });

  it('allows YouTube iframes and refuses others', () => {
    const ok = sanitizeCmsHtml('<iframe src="https://www.youtube.com/embed/abc" title="v"></iframe>');
    expect(ok).toContain('youtube.com');
    const bad = sanitizeCmsHtml('<iframe src="https://evil.example/x" title="v"></iframe>');
    expect(bad).not.toContain('evil.example');
  });

  it('escapes JSON-LD so a script tag cannot break out', () => {
    expect(safeJsonLd({ a: '</script><script>alert(1)' })).toContain('\\u003c');
    expect(safeJsonLd({ a: '</script><script>alert(1)' })).not.toContain('</script>');
  });
});

describe('visitorIp', () => {
  it('prefers the connection address over client-set headers', () => {
    expect(
      visitorIp({
        connection: '203.0.113.9',
        xForwardedFor: '198.51.100.1',
        cfConnectingIp: '198.51.100.2',
      })
    ).toBe('203.0.113.9');
  });

  it('ignores CF-Connecting-IP unless trusted, and takes the right-most XFF hop', () => {
    expect(visitorIp({ xForwardedFor: '198.51.100.1, 203.0.113.50', cfConnectingIp: '198.51.100.9' })).toBe('203.0.113.50');
    expect(
      visitorIp({
        xForwardedFor: '198.51.100.1, 203.0.113.50',
        cfConnectingIp: '198.51.100.9',
        env: { LOOMWORK_TRUST_CF_CONNECTING_IP: 'true' },
      })
    ).toBe('198.51.100.9');
  });

  it('behind a proxy, the connection is the proxy: a private connection address gives way to the forwarded header', () => {
    const env = { LOOMWORK_TRUSTED_PROXY_HOPS: '2' };
    // Railway: the gateway connects from the shared range; X-Forwarded-For is "visitor, edge"
    expect(visitorIp({ connection: '100.64.0.3', xForwardedFor: '203.0.113.9, 152.55.1.2', env })).toBe('203.0.113.9');
    expect(visitorIp({ connection: '::ffff:100.64.0.3', xForwardedFor: '203.0.113.9, 152.55.1.2', env })).toBe('203.0.113.9');
    for (const proxy of ['10.0.0.4', '172.18.0.1', '192.168.1.1', '127.0.0.1', '::1', 'fd12:1::4', 'fe80::1']) {
      expect(visitorIp({ connection: proxy, xForwardedFor: '203.0.113.9' })).toBe('203.0.113.9');
    }
    // A forged entry to the left of the trusted hops is still ignored
    expect(visitorIp({ connection: '100.64.0.3', xForwardedFor: '6.6.6.6, 203.0.113.9, 152.55.1.2', env })).toBe('203.0.113.9');
  });

  it('a public connection address is the visitor, whatever headers say', () => {
    expect(visitorIp({ connection: '198.51.100.20', xForwardedFor: '6.6.6.6, 7.7.7.7', env: { LOOMWORK_TRUSTED_PROXY_HOPS: '2' } })).toBe('198.51.100.20');
    // 172.32 and 100.128 are outside the private ranges
    expect(visitorIp({ connection: '172.32.0.1', xForwardedFor: '6.6.6.6' })).toBe('172.32.0.1');
    expect(visitorIp({ connection: '100.128.0.1', xForwardedFor: '6.6.6.6' })).toBe('100.128.0.1');
  });

  it('with nothing forwarded, a private connection address is still the answer (local development)', () => {
    expect(visitorIp({ connection: '127.0.0.1' })).toBe('127.0.0.1');
    expect(visitorIp({ connection: '10.0.0.4', xForwardedFor: 'junk' })).toBe('10.0.0.4');
    expect(visitorIp({})).toBeNull();
  });

  it('sends X-Loomwork-Visitor-IP and X-Forwarded-For together', () => {
    expect(visitorForwardHeaders('203.0.113.9', 'TestAgent/1')).toEqual({
      'X-Loomwork-Visitor-IP': '203.0.113.9',
      'X-Forwarded-For': '203.0.113.9',
      'User-Agent': 'TestAgent/1',
    });
  });
});

describe('describeFields human facts', () => {
  const lookup: Lookup = {
    items: () => undefined,
    pages: () => undefined,
    media: () => undefined,
    collection: () => undefined,
    pageType: () => undefined,
    locale: 'en',
    defaultLocale: 'en',
    locales: ['en'],
  };

  it('formats event times from the offset as wall-clock, not UTC-shifted', () => {
    expect(formatDateTime('2027-01-23T18:30:00-05:00', 'en')).toMatch(/January 23, 2027 at 6:30\s?PM/i);
  });

  it('renders price with currency and human availability, and hides raw schema.org labels', () => {
    const views = describeFields(
      {
        start_date: '2027-01-23T18:30:00-05:00',
        price: 110,
        currency: 'USD',
        availability: 'InStock',
        capacity: 48,
        event_status: 'EventScheduled',
        attendance_mode: 'OfflineEventAttendanceMode',
        location_name: 'Harbor Table',
        location_address: '14 Wharf Row',
        billing_note: 'Billed monthly',
        annual_discount_label: 'Save 20%',
      },
      [
        { key: 'start_date', type: 'date', name: 'Starts' },
        { key: 'price', type: 'number', name: 'Price per person' },
        { key: 'currency', type: 'short_text', name: 'Currency' },
        { key: 'availability', type: 'dropdown', name: 'Availability' },
        { key: 'capacity', type: 'number', name: 'Capacity' },
        { key: 'event_status', type: 'dropdown', name: 'Status' },
        { key: 'attendance_mode', type: 'dropdown', name: 'Attendance mode' },
        { key: 'location_name', type: 'short_text', name: 'Location name' },
        { key: 'location_address', type: 'short_text', name: 'Location address' },
        { key: 'billing_note', type: 'short_text', name: 'Billing note' },
        { key: 'annual_discount_label', type: 'short_text', name: 'Annual discount label' },
      ],
      lookup
    );
    const byKey = Object.fromEntries(views.map((v) => [v.key, v]));
    expect(byKey.price?.type === 'text' && byKey.price.text).toMatch(/\$110/);
    expect(byKey.currency).toBeUndefined();
    expect(byKey.availability?.type === 'text' && byKey.availability.text).toBe('Available');
    expect(byKey.capacity?.type === 'text' && byKey.capacity.text).toBe('48 seats');
    expect(byKey.event_status).toBeUndefined();
    expect(byKey.attendance_mode).toBeUndefined();
    expect(byKey.location?.type === 'text' && byKey.location.text).toContain('Harbor Table');
    expect(byKey.billing_note).toBeUndefined();
    expect(byKey.annual_discount_label).toBeUndefined();
    expect(byKey.start_date?.type === 'text' && byKey.start_date.text).toMatch(/6:30/);
  });

  it('sanitizes wysiwyg HTML and drops javascript links', () => {
    const views = describeFields(
      { body: '<p>Hi</p><img src=x onerror=alert(1)>', cta_url: 'javascript:alert(1)', cta_label: 'Go' },
      [
        { key: 'body', type: 'wysiwyg', name: 'Body' },
        { key: 'cta_url', type: 'short_text', name: 'CTA URL' },
        { key: 'cta_label', type: 'short_text', name: 'CTA label' },
      ],
      lookup
    );
    const html = views.find((v) => v.type === 'html');
    expect(html?.type === 'html' && html.html).toContain('<p>Hi</p>');
    expect(html?.type === 'html' && html.html).not.toContain('onerror');
    expect(views.find((v) => v.type === 'link')).toBeUndefined();
  });
});
