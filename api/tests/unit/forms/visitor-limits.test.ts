import { describe, it, expect, beforeEach } from 'vitest';
import type { FastifyRequest } from 'fastify';
import {
  assertVisitorLimits,
  authKeyMaterial,
  clientIp,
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

  it('prefers X-Loomwork-Visitor-IP over X-Forwarded-For when a key is present', () => {
    const r = req({ auth: 'cms_read_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', visitorIp: '203.0.113.9', xff: '198.51.100.1' });
    expect(clientIp(r)).toBe('203.0.113.9');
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

  it('refunds the shared bucket so validation failures cannot lock other visitors out', () => {
    const key = 'cms_read_bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb';
    const limit = { visitorMax: 5, sharedMax: 3, timeWindow: FORMS_SHARED_LIMIT.timeWindow };
    for (let i = 0; i < 10; i++) {
      const ticket = assertVisitorLimits(req({ auth: key, visitorIp: `198.51.100.${i}` }), 'forms:contact', limit);
      ticket.refund();
    }
    // Shared bucket still has room after refunds (each request used a different visitor IP)
    expect(() => assertVisitorLimits(req({ auth: key, visitorIp: '203.0.113.1' }), 'forms:contact', limit)).not.toThrow();
  });

  it('still counts the visitor bucket after a refund', () => {
    const key = 'cms_read_dddddddddddddddddddddddddddddddd';
    const limit = { visitorMax: 2, sharedMax: 100, timeWindow: FORMS_SHARED_LIMIT.timeWindow };
    const ip = '198.51.100.77';
    assertVisitorLimits(req({ auth: key, visitorIp: ip }), 'forms:contact', limit).refund();
    assertVisitorLimits(req({ auth: key, visitorIp: ip }), 'forms:contact', limit).refund();
    expect(() => assertVisitorLimits(req({ auth: key, visitorIp: ip }), 'forms:contact', limit)).toThrow(ApiError);
  });

  it('enforces the shared ceiling when IPs rotate without refund', () => {
    const key = 'cms_read_cccccccccccccccccccccccccccccccc';
    const limit = { visitorMax: FORMS_VISITOR_LIMIT.max, sharedMax: 3, timeWindow: FORMS_SHARED_LIMIT.timeWindow };
    for (let i = 0; i < 3; i++) {
      assertVisitorLimits(req({ auth: key, visitorIp: `198.51.100.${i}` }), 'forms:contact', limit);
    }
    expect(() => assertVisitorLimits(req({ auth: key, visitorIp: '203.0.113.50' }), 'forms:contact', limit)).toThrow(ApiError);
  });

  it('shouldRefundLimit only for 422 and 403', () => {
    expect(shouldRefundLimit(new ApiError({ status: 422, code: 'VALIDATION_ERROR', message: 'x' }))).toBe(true);
    expect(shouldRefundLimit(new ApiError({ status: 403, code: 'TURNSTILE_FAILED', message: 'x' }))).toBe(true);
    expect(shouldRefundLimit(new ApiError({ status: 409, code: 'FORM_CLOSED', message: 'x' }))).toBe(false);
    expect(shouldRefundLimit(new ApiError({ status: 429, code: 'RATE_LIMITED', message: 'x' }))).toBe(false);
  });
});
