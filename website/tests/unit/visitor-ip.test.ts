import { describe, expect, it } from 'vitest';
import { fromForwarded, visitorForwardHeaders, visitorIp } from '../../src/lib/visitor-ip';

describe('visitorIp', () => {
  it('takes the right-most forwarded hop after trustedProxyHops', () => {
    expect(fromForwarded('198.51.100.1, 203.0.113.9', 1)).toBe('203.0.113.9');
    expect(fromForwarded('198.51.100.1, 203.0.113.9, 10.0.0.1', 2)).toBe('203.0.113.9');
  });

  it('ignores CF-Connecting-IP unless opted in', () => {
    const get = (n: string) => (n === 'cf-connecting-ip' ? '198.51.100.2' : n === 'x-forwarded-for' ? '203.0.113.9' : null);
    expect(visitorIp(get, { trustedProxyHops: 1, trustCfConnectingIp: false, clientAddress: null })).toBe('203.0.113.9');
    expect(visitorIp(get, { trustedProxyHops: 1, trustCfConnectingIp: true })).toBe('198.51.100.2');
  });

  it('uses X-Forwarded-For when present, else the connection clientAddress', () => {
    // Shared loomwork helper: XFF wins when set; clientAddress is the fallback (matches Astro/Next).
    const get = (n: string) => (n === 'x-forwarded-for' ? '198.51.100.1, 203.0.113.9' : null);
    expect(visitorIp(get, { clientAddress: '10.0.0.5', trustCfConnectingIp: false, trustedProxyHops: 1 })).toBe(
      '203.0.113.9',
    );
    expect(visitorIp(() => null, { clientAddress: '10.0.0.5', trustCfConnectingIp: false })).toBe('10.0.0.5');
  });

  it('builds forward headers for the API', () => {
    const get = (n: string) => (n === 'x-forwarded-for' ? '203.0.113.9' : n === 'user-agent' ? 'TestAgent/1' : null);
    const h = visitorForwardHeaders(get, { trustedProxyHops: 1, trustCfConnectingIp: false });
    expect(h['X-Loomwork-Visitor-IP']).toBe('203.0.113.9');
    expect(h['X-Forwarded-For']).toBe('203.0.113.9');
    expect(h['User-Agent']).toBe('TestAgent/1');
  });
});
