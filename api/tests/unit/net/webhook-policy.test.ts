import { describe, it, expect } from 'vitest';
import { checkWebhookDestination, deliveryFailureText } from '../../../src/shared/net/webhook-policy.js';
import { OutboundRequestError } from '../../../src/shared/net/outbound.js';

const prod = { NODE_ENV: 'production' };
const code = (fn: () => void) => {
  try {
    fn();
    return 'ok';
  } catch (e) {
    return e instanceof OutboundRequestError ? e.code : 'other';
  }
};

describe('checkWebhookDestination', () => {
  it('in production, only https', () => {
    expect(code(() => checkWebhookDestination('https://site.example/api/revalidate', prod))).toBe('ok');
    expect(code(() => checkWebhookDestination('http://site.example/api/revalidate', prod))).toBe('INVALID_URL');
    expect(code(() => checkWebhookDestination('ftp://site.example/', prod))).toBe('INVALID_URL');
    expect(code(() => checkWebhookDestination('not a url', prod))).toBe('INVALID_URL');
  });

  it('outside production http is fine (local sites)', () => {
    expect(code(() => checkWebhookDestination('http://localhost:4101/api/revalidate', { NODE_ENV: 'development' }))).toBe('ok');
  });

  it('plain http is allowed in production only for hosts the operator exempted (OUTBOUND_ALLOWED_HOSTS)', () => {
    const env = { ...prod, OUTBOUND_ALLOWED_HOSTS: 'site-coffee.railway.internal' };
    expect(code(() => checkWebhookDestination('http://site-coffee.railway.internal:3000/api/revalidate', env))).toBe('ok');
    expect(code(() => checkWebhookDestination('http://other.railway.internal:3000/', env))).toBe('INVALID_URL');
  });

  it('WEBHOOK_ALLOWED_HOSTS limits destinations to listed hosts and suffixes', () => {
    const env = { ...prod, WEBHOOK_ALLOWED_HOSTS: '.loomwork.link, hooks.example.com' };
    expect(code(() => checkWebhookDestination('https://coffee.loomwork.link/api/revalidate', env))).toBe('ok');
    expect(code(() => checkWebhookDestination('https://hooks.example.com/x', env))).toBe('ok');
    expect(code(() => checkWebhookDestination('https://HOOKS.example.com./x', env))).toBe('ok');
    expect(code(() => checkWebhookDestination('https://evil.example/x', env))).toBe('BLOCKED');
    expect(code(() => checkWebhookDestination('https://loomwork.link.evil.example/x', env))).toBe('BLOCKED');
    expect(code(() => checkWebhookDestination('https://notloomwork.link/x', env))).toBe('BLOCKED');
    expect(code(() => checkWebhookDestination('https://203.0.113.5/x', env))).toBe('BLOCKED');
  });

  it('the list applies outside production too, and an empty list means any public host', () => {
    expect(code(() => checkWebhookDestination('http://evil.example/x', { NODE_ENV: 'development', WEBHOOK_ALLOWED_HOSTS: '.loomwork.link' }))).toBe('BLOCKED');
    expect(code(() => checkWebhookDestination('https://anything.example/x', { ...prod, WEBHOOK_ALLOWED_HOSTS: ' , ' }))).toBe('ok');
  });
});

describe('deliveryFailureText', () => {
  it('keeps what the receiver answered and hides how the connection failed', () => {
    expect(deliveryFailureText(new Error('Server error: 503'))).toBe('Server error: 503');
    expect(deliveryFailureText(new OutboundRequestError('TIMEOUT', 'Request timed out'))).toBe('No response');
    expect(deliveryFailureText(new Error('connect ECONNREFUSED 203.0.113.5:443'))).toBe('No response');
    expect(deliveryFailureText(new Error('getaddrinfo ENOTFOUND internal.host'))).toBe('No response');
    expect(deliveryFailureText(Object.assign(new Error('aborted'), { name: 'AbortError' }))).toBe('No response');
    expect(deliveryFailureText('weird')).toBe('No response');
    expect(deliveryFailureText(new OutboundRequestError('BLOCKED', 'x'))).toBe('Destination not allowed');
    expect(deliveryFailureText(new OutboundRequestError('INVALID_URL', 'x'))).toBe('Destination not allowed');
  });
});
