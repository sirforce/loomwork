/** The preview page's calls to the CMS API's public preview routes (spec 083, step 3) */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createHmac } from 'node:crypto';
import { checkPreview, openPreview, requestCode, sendFeedback, verifyCode, visitorHeaders, visitorOf } from '../../../src/lib/preview-page/api';

const TOKEN = 'T'.repeat(43);
const calls: Array<{ url: string; init: RequestInit }> = [];
let reply: () => Response | Promise<Response>;
const json = (status: number, body: unknown, headers: Record<string, string> = {}) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } });
const content = { fields: { headline: 'Hi' }, preview: { title: null, message: null, expires_at: null }, title: 'Hi' };

beforeEach(() => {
  calls.length = 0;
  vi.stubEnv('CMS_API_URL', 'http://api:3800/');
  vi.stubEnv('PROVISIONING_SECRET', 'shared-secret-0123456789abcdefghij');
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit) => {
    calls.push({ url: String(url), init });
    return reply();
  }));
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});
const sent = () => new Headers(calls[0]!.init.headers);

describe('opening', () => {
  it('reads the link from the public route, with what the reviewer has shown in the headers the API expects', async () => {
    reply = () => json(200, { data: content });
    const opened = await openPreview(TOKEN, { password: 'correct horse', pass: 'v1.pass' }, '192.0.2.7');
    expect(opened).toEqual({ ok: true, content });
    expect(calls[0]!.url).toBe(`http://api:3800/preview/${TOKEN}`);
    expect(calls[0]!.init.method).toBe('GET');
    expect(sent().get('x-preview-password')).toBe('correct horse');
    expect(sent().get('x-preview-pass')).toBe('v1.pass');
    // No key, no session, no cookie: the public routes are all this module can reach
    for (const never of ['authorization', 'cookie', 'x-loomwork-actor']) expect(sent().get(never)).toBeNull();
    expect(calls[0]!.init.cache).toBe('no-store');
  });

  it.each([
    [401, { details: { needs: 'password' } }, { kind: 'needs', needs: 'password' }],
    [401, { details: { needs: 'email_verification' } }, { kind: 'needs', needs: 'email_verification' }],
    [401, { details: { needs: 'login' } }, { kind: 'needs', needs: 'login' }],
    [401, { details: { needs: 'something-new' } }, { kind: 'gone' }],
    [404, { message: 'Preview link not found' }, { kind: 'gone' }],
    [410, { code: 'PREVIEW_EXPIRED' }, { kind: 'expired' }],
    [500, { message: 'boom' }, { kind: 'unavailable' }],
    [200, { data: { nothing: true } }, { kind: 'unavailable' }],
  ])('says why not: %i %j', async (status, body, expected) => {
    reply = () => json(status, body);
    expect(await openPreview(TOKEN, {}, null)).toEqual({ ok: false, ...expected });
  });

  it('passes on how long to wait: from the limiter\'s header, or from the body when the link or the reviewer is locked', async () => {
    reply = () => json(429, { code: 'RATE_LIMITED' }, { 'retry-after': '840' });
    expect(await openPreview(TOKEN, { password: 'x' }, null)).toEqual({ ok: false, kind: 'limited', retryAfter: 840 });
    reply = () => json(429, { code: 'RATE_LIMITED', details: { retryAfter: 899.2 } });
    expect(await openPreview(TOKEN, { password: 'x' }, null)).toEqual({ ok: false, kind: 'limited', retryAfter: 900 });
    reply = () => json(429, { code: 'RATE_LIMITED', details: { retryAfter: 'soon' } });
    expect(await openPreview(TOKEN, { password: 'x' }, null)).toEqual({ ok: false, kind: 'limited', retryAfter: null });
  });

  it('never throws, and an error never carries the address that was called', async () => {
    reply = () => {
      throw new Error(`connect ECONNREFUSED http://api:3800/preview/${TOKEN}`);
    };
    const spy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    expect(await openPreview(TOKEN, {}, null)).toEqual({ ok: false, kind: 'unavailable' });
    reply = () => new Response('<html>bad gateway</html>', { status: 502 });
    expect(await openPreview(TOKEN, {}, null)).toEqual({ ok: false, kind: 'unavailable' });
    expect(spy).not.toHaveBeenCalled();
    spy.mockRestore();
  });
});

describe('the other calls', () => {
  it('checks a password without reading', async () => {
    reply = () => json(200, { data: { open: true } });
    expect(await checkPreview(TOKEN, { password: 'p' }, null)).toEqual({ ok: true });
    expect([calls[0]!.url, calls[0]!.init.method]).toEqual([`http://api:3800/preview/${TOKEN}/unlock/`, 'POST']);
    reply = () => json(401, { details: { needs: 'password' } });
    expect(await checkPreview(TOKEN, { password: 'p' }, null)).toEqual({ ok: false, kind: 'needs', needs: 'password' });
  });

  it('asks for a code and checks one', async () => {
    reply = () => json(202, { data: { message: 'x' } });
    expect(await requestCode(TOKEN, 'a@b.test', null)).toEqual({ ok: true });
    expect(JSON.parse(String(calls[0]!.init.body))).toEqual({ email: 'a@b.test' });
    reply = () => json(200, { data: { valid: true, pass: 'v1.p', expires_at: '2027-01-02T00:00:00.000Z' } });
    expect(await verifyCode(TOKEN, 'a@b.test', '123456', null)).toEqual({ ok: true, pass: 'v1.p', until: new Date('2027-01-02T00:00:00.000Z') });
    reply = () => json(400, { message: 'That code is not valid. Ask for a new one.' });
    expect(await verifyCode(TOKEN, 'a@b.test', '000000', null)).toEqual({ ok: false, kind: 'wrong' });
    reply = () => json(429, {}, { 'retry-after': '60' });
    expect(await verifyCode(TOKEN, 'a@b.test', '000000', null)).toEqual({ ok: false, kind: 'limited', retryAfter: 60 });
  });

  it('sends a response with the same proof as opening', async () => {
    reply = () => json(201, { data: { status: 'recorded', response_id: 'cmabcdefghij0123456789xyz' } });
    expect(await sendFeedback(TOKEN, { pass: 'v1.p' }, { feedback: 'approved', comment: 'Fine', name: 'Sam', response_id: 'cmabcdefghij0123456789old' }, '192.0.2.7')).toEqual({ ok: true, responseId: 'cmabcdefghij0123456789xyz' });
    expect(sent().get('x-preview-pass')).toBe('v1.p');
    expect(JSON.parse(String(calls[0]!.init.body))).toEqual({ feedback: 'approved', comment: 'Fine', name: 'Sam', response_id: 'cmabcdefghij0123456789old' });
    // An id that is not one is not kept
    reply = () => json(201, { data: { status: 'recorded', response_id: '../../etc' } });
    expect(await sendFeedback(TOKEN, {}, { feedback: 'approved' }, null)).toEqual({ ok: true, responseId: null });
    reply = () => json(400, { message: 'This preview has received as much feedback as it can hold' });
    expect(await sendFeedback(TOKEN, {}, { feedback: 'neutral' }, null)).toEqual({ ok: false, kind: 'full' });
  });
});

describe('the reviewer\'s address', () => {
  it('is the entry the trusted proxy added, counted from the right; what the caller sent is never believed', () => {
    const from = (xff: string, hops?: string) => visitorOf(new Headers({ 'x-forwarded-for': xff }), { ADMIN_TRUSTED_PROXY_HOPS: hops });
    // One proxy: the last entry is the address it saw. Whatever stands before it was sent by the caller
    expect(from('192.0.2.7', '1')).toBe('192.0.2.7');
    expect(from('10.9.9.9, 192.0.2.7', '1')).toBe('192.0.2.7');
    expect(from('1.1.1.1, 2.2.2.2, 192.0.2.7', '1')).toBe('192.0.2.7');
    // Two proxies (an edge and a gateway): the second from the right
    expect(from('6.6.6.6, 192.0.2.7, 10.0.0.2', '2')).toBe('192.0.2.7');
    expect(from('2001:db8::1, 10.0.0.2', '2')).toBe('2001:db8::1');
    // Fewer entries than proxies, or not an address: nobody is named
    expect(from('10.0.0.2', '2')).toBeNull();
    expect(from('not-an-address', '1')).toBeNull();
    expect(from('', '1')).toBeNull();
  });

  it('names nobody when the number of proxies is not set, or is not a number of proxies', () => {
    for (const hops of [undefined, '', '0', '-1', '1.5', 'two', '11']) expect(visitorOf(new Headers({ 'x-forwarded-for': '192.0.2.7', 'x-real-ip': '192.0.2.7' }), { ADMIN_TRUSTED_PROXY_HOPS: hops }), String(hops)).toBeNull();
  });

  it('is signed for the API with the shared secret, as the API checks it', async () => {
    const now = Date.UTC(2027, 0, 1);
    const t = Math.floor(now / 1000);
    expect(visitorHeaders('192.0.2.7', { PROVISIONING_SECRET: 's3cret' }, now)).toEqual({
      'X-Loomwork-Visitor': '192.0.2.7',
      'X-Loomwork-Visitor-Signature': `t=${t},v1=${createHmac('sha256', 's3cret').update(`visitor:${t}:192.0.2.7`).digest('hex')}`,
    });
    expect(visitorHeaders('192.0.2.7', {})).toEqual({});
    expect(visitorHeaders(null, { PROVISIONING_SECRET: 's3cret' })).toEqual({});
    reply = () => json(200, { data: content });
    await openPreview(TOKEN, {}, '192.0.2.7');
    expect(sent().get('x-loomwork-visitor')).toBe('192.0.2.7');
    expect(sent().get('x-loomwork-visitor-signature')).toMatch(/^t=\d+,v1=[0-9a-f]{64}$/);
  });
});
