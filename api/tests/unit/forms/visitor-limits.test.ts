import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import type { FastifyRequest } from 'fastify';
import {
  assertVisitorLimits,
  authKeyMaterial,
  clientIp,
  parseTrustedProxies,
  FORMS_SHARED_LIMIT,
  FORMS_VISITOR_LIMIT,
  resetVisitorLimits,
  shouldRefundLimit,
  VISITOR_IP_HEADER,
} from '../../../src/modules/forms/visitor.js';
import { ApiError } from '../../../src/shared/errors/api-error.js';

function req(opts: { auth?: string; visitorIp?: string; xff?: string; ip?: string } = {}): FastifyRequest {
  const headers: Record<string, string> = {};
  if (opts.auth) headers.authorization = `Bearer ${opts.auth}`;
  if (opts.visitorIp) headers[VISITOR_IP_HEADER] = opts.visitorIp;
  if (opts.xff) headers['x-forwarded-for'] = opts.xff;
  return { headers, query: {}, ip: opts.ip ?? '127.0.0.1' } as unknown as FastifyRequest;
}

describe('visitor limits', () => {
  beforeEach(() => resetVisitorLimits());

  const KEY = 'cms_read_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
  afterEach(() => {
    delete process.env.VISITOR_IP_TRUSTED_PROXIES;
  });

  it('takes X-Loomwork-Visitor-IP when a key is present', () => {
    expect(clientIp(req({ auth: KEY, visitorIp: '203.0.113.9', xff: '198.51.100.1' }))).toBe('203.0.113.9');
    expect(clientIp(req({ auth: KEY, visitorIp: '[2001:db8::1]' }))).toBe('2001:db8::1');
  });

  it('never reads a caller-supplied X-Forwarded-For: without the dedicated header the caller is the visitor', () => {
    expect(clientIp(req({ auth: KEY, xff: '198.51.100.1', ip: '192.0.2.44' }))).toBe('192.0.2.44');
    expect(clientIp(req({ auth: KEY, visitorIp: 'not-an-ip', xff: '198.51.100.1', ip: '192.0.2.44' }))).toBe('192.0.2.44');
    expect(clientIp(req({ auth: KEY, visitorIp: '203.0.113.1, 10.0.0.1', ip: '192.0.2.44' }))).toBe('192.0.2.44');
  });

  it('with VISITOR_IP_TRUSTED_PROXIES, only listed callers may name the visitor', () => {
    process.env.VISITOR_IP_TRUSTED_PROXIES = '10.0.0.0/8, 192.0.2.10, fd12::/16';
    expect(clientIp(req({ auth: KEY, visitorIp: '203.0.113.9', ip: '10.1.2.3' }))).toBe('203.0.113.9');
    expect(clientIp(req({ auth: KEY, visitorIp: '203.0.113.9', ip: '::ffff:10.1.2.3' }))).toBe('203.0.113.9');
    expect(clientIp(req({ auth: KEY, visitorIp: '203.0.113.9', ip: '192.0.2.10' }))).toBe('203.0.113.9');
    expect(clientIp(req({ auth: KEY, visitorIp: '203.0.113.9', ip: 'fd12:1::5' }))).toBe('203.0.113.9');
    // Anyone else with the key (it is in a browser, or leaked) is its own visitor
    expect(clientIp(req({ auth: KEY, visitorIp: '203.0.113.9', ip: '198.51.100.77' }))).toBe('198.51.100.77');
    expect(clientIp(req({ auth: KEY, visitorIp: '203.0.113.9', ip: '192.0.2.11' }))).toBe('192.0.2.11');
  });

  it('`private` trusts loopback and the private ranges; junk entries are ignored', () => {
    const list = parseTrustedProxies('private, nonsense, 300.1.1.1/8, 203.0.113.0/33')!;
    for (const ip of ['127.0.0.1', '10.9.9.9', '172.20.0.4', '192.168.1.1', '100.64.0.9']) expect(list.check(ip, 'ipv4')).toBe(true);
    expect(list.check('fd00::1', 'ipv6')).toBe(true);
    expect(list.check('::1', 'ipv6')).toBe(true);
    expect(list.check('203.0.113.5', 'ipv4')).toBe(false);
    expect(list.check('8.8.8.8', 'ipv4')).toBe(false);
    expect(parseTrustedProxies('')).toBeNull();
    expect(parseTrustedProxies(undefined)).toBeNull();
  });

  it('a spoofing caller cannot rotate its way past the visitor limit once proxies are listed', async () => {
    process.env.VISITOR_IP_TRUSTED_PROXIES = '10.0.0.0/8';
    const limit = { visitorMax: 2, sharedMax: 50, timeWindow: 60_000 };
    const attacker = (n: number) => req({ auth: KEY, visitorIp: `198.51.100.${n}`, ip: '203.0.113.200' });
    await assertVisitorLimits(attacker(1), 'forms:contact', limit);
    await assertVisitorLimits(attacker(2), 'forms:contact', limit);
    await expect(assertVisitorLimits(attacker(3), 'forms:contact', limit)).rejects.toBeInstanceOf(ApiError);
    // The site server is unaffected and still speaks for its visitors
    await assertVisitorLimits(req({ auth: KEY, visitorIp: '198.51.100.3', ip: '10.0.0.5' }), 'forms:contact', limit);
  });

  it('ignores visitor IP headers when no key is present', () => {
    const r = req({ visitorIp: '203.0.113.9', xff: '198.51.100.1', ip: '10.0.0.2' });
    expect(clientIp(r)).toBe('10.0.0.2');
  });

  it('buckets by extractToken material so junk ?auth_token= cannot rotate the pot', () => {
    const a = req({ auth: 'cms_read_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa' });
    const b = {
      ...a,
      query: { auth_token: 'junk1' },
      headers: { ...a.headers },
    } as FastifyRequest;
    expect(authKeyMaterial(a)).toBe(authKeyMaterial(b));
  });

  it('refunds the shared bucket so validation failures cannot lock other visitors out', async () => {
    const key = 'cms_read_bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb';
    const limit = { visitorMax: 5, sharedMax: 3, timeWindow: FORMS_SHARED_LIMIT.timeWindow };
    for (let i = 0; i < 10; i++) {
      const ticket = await assertVisitorLimits(req({ auth: key, visitorIp: `198.51.100.${i}` }), 'forms:contact', limit);
      ticket.refund();
    }
    // Shared bucket still has room after refunds (each request used a different visitor IP)
    await expect(assertVisitorLimits(req({ auth: key, visitorIp: '203.0.113.1' }), 'forms:contact', limit)).resolves.toBeDefined();
  });

  it('still counts the visitor bucket after a refund', async () => {
    const key = 'cms_read_dddddddddddddddddddddddddddddddd';
    const limit = { visitorMax: 2, sharedMax: 100, timeWindow: FORMS_SHARED_LIMIT.timeWindow };
    const ip = '198.51.100.77';
    (await assertVisitorLimits(req({ auth: key, visitorIp: ip }), 'forms:contact', limit)).refund();
    (await assertVisitorLimits(req({ auth: key, visitorIp: ip }), 'forms:contact', limit)).refund();
    await expect(assertVisitorLimits(req({ auth: key, visitorIp: ip }), 'forms:contact', limit)).rejects.toBeInstanceOf(ApiError);
  });

  it('enforces the shared ceiling when IPs rotate without refund', async () => {
    const key = 'cms_read_cccccccccccccccccccccccccccccccc';
    const limit = { visitorMax: FORMS_VISITOR_LIMIT.max, sharedMax: 3, timeWindow: FORMS_SHARED_LIMIT.timeWindow };
    for (let i = 0; i < 3; i++) {
      await assertVisitorLimits(req({ auth: key, visitorIp: `198.51.100.${i}` }), 'forms:contact', limit);
    }
    await expect(assertVisitorLimits(req({ auth: key, visitorIp: '203.0.113.50' }), 'forms:contact', limit)).rejects.toBeInstanceOf(ApiError);
  });

  it('shouldRefundLimit only for 422 and 403', () => {
    expect(shouldRefundLimit(new ApiError({ status: 422, code: 'VALIDATION_ERROR', message: 'x' }))).toBe(true);
    expect(shouldRefundLimit(new ApiError({ status: 403, code: 'TURNSTILE_FAILED', message: 'x' }))).toBe(true);
    expect(shouldRefundLimit(new ApiError({ status: 409, code: 'FORM_CLOSED', message: 'x' }))).toBe(false);
    expect(shouldRefundLimit(new ApiError({ status: 429, code: 'RATE_LIMITED', message: 'x' }))).toBe(false);
  });
});
