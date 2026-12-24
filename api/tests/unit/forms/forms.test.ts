import { describe, it, expect, vi } from 'vitest';
import { parseSubmission } from '../../../src/modules/forms/forms.schemas.js';
import { verifyTurnstile } from '../../../src/modules/forms/turnstile.js';
import { sendEmail } from '../../../src/modules/forms/resend.js';
import { buildNotification } from '../../../src/modules/forms/forms.service.js';

const ok = { email: 'ada@example.com', message: 'Hello there' };

describe('parseSubmission', () => {
  it('accepts a minimal submission and trims values', () => {
    const r = parseSubmission({ ...ok, name: '  Ada  ' });
    expect(r.success).toBe(true);
    if (r.success) expect(r.data.name).toBe('Ada');
  });

  it('requires a valid email and a message', () => {
    const r = parseSubmission({ email: 'nope', message: '' });
    expect(r.success).toBe(false);
    if (!r.success) expect(Object.keys(r.errors).sort()).toEqual(['email', 'message']);
  });

  it('limits message length, extra field count and value length', () => {
    expect(parseSubmission({ ...ok, message: 'x'.repeat(5001) }).success).toBe(false);
    const many = Object.fromEntries(Array.from({ length: 21 }, (_, i) => [`k${i}`, 'v']));
    expect(parseSubmission({ ...ok, fields: many }).success).toBe(false);
    expect(parseSubmission({ ...ok, fields: { a: 'x'.repeat(1001) } }).success).toBe(false);
    expect(parseSubmission({ ...ok, fields: { a: 1 } }).success).toBe(false);
  });

  it('flags the honeypot', () => {
    const r = parseSubmission({ ...ok, website: 'http://spam.example' });
    expect(r.success).toBe(true);
    if (r.success) expect(r.honeypot).toBe(true);
  });
});

describe('verifyTurnstile', () => {
  it('posts secret, token and ip to Cloudflare and returns success', async () => {
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify({ success: true }), { status: 200 }));
    expect(await verifyTurnstile({ secret: 's', token: 't', ip: '1.2.3.4', fetchImpl })).toBe(true);
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://challenges.cloudflare.com/turnstile/v0/siteverify');
    const body = init.body as URLSearchParams;
    expect(body.get('secret')).toBe('s');
    expect(body.get('response')).toBe('t');
    expect(body.get('remoteip')).toBe('1.2.3.4');
  });

  it('fails without a token, on a failed check or a network error', async () => {
    const no = vi.fn(async () => new Response(JSON.stringify({ success: false }), { status: 200 }));
    expect(await verifyTurnstile({ secret: 's', token: '', fetchImpl: no })).toBe(false);
    expect(no).not.toHaveBeenCalled();
    expect(await verifyTurnstile({ secret: 's', token: 't', fetchImpl: no })).toBe(false);
    const boom = vi.fn(async () => { throw new Error('down'); });
    expect(await verifyTurnstile({ secret: 's', token: 't', fetchImpl: boom })).toBe(false);
  });

  it('checks the hostname of a real result, and not of one made with Cloudflare\'s testing keys', async () => {
    const answer = (extra: object) => vi.fn(async () => new Response(JSON.stringify({ success: true, hostname: 'example.com', ...extra }), { status: 200 }));
    expect(await verifyTurnstile({ secret: 's', token: 't', expectedHostname: 'www.example.org', fetchImpl: answer({}) })).toBe(false);
    expect(await verifyTurnstile({ secret: 's', token: 't', expectedHostname: 'example.com', fetchImpl: answer({}) })).toBe(true);
    // The testing keys always report example.com: a local install with a site address would refuse every form
    expect(await verifyTurnstile({ secret: 's', token: 't', expectedHostname: 'localhost', fetchImpl: answer({ metadata: { result_with_testing_key: true } }) })).toBe(true);
  });
});

describe('sendEmail (Resend)', () => {
  it('sends with the API key and reply-to', async () => {
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify({ id: 'e1' }), { status: 200 }));
    await sendEmail({ apiKey: 'k', from: 'Forms <forms@x.test>', to: 'info@x.test', replyTo: 'ada@example.com', subject: 'S', text: 'T' }, fetchImpl);
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://api.resend.com/emails');
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer k');
    expect(JSON.parse(init.body as string)).toEqual({ from: 'Forms <forms@x.test>', to: ['info@x.test'], reply_to: 'ada@example.com', subject: 'S', text: 'T' });
  });

  it('throws with the status on failure', async () => {
    const fetchImpl = vi.fn(async () => new Response('{"message":"bad"}', { status: 422 }));
    await expect(sendEmail({ apiKey: 'k', from: 'f', to: 't', subject: 's', text: 't' }, fetchImpl)).rejects.toThrow(/422/);
  });
});

describe('buildNotification', () => {
  it('builds subject and plain-text body', () => {
    const n = buildNotification('Ember & Oak', 'contact', {
      name: 'Ada', email: 'ada@example.com', message: 'Hi\nthere', fields: { company: 'Acme' }, page_url: 'https://coffee.test/contact/',
    });
    expect(n.subject).toBe('[Ember & Oak] contact from Ada');
    expect(n.text).toContain('Hi\nthere');
    expect(n.text).toContain('company: Acme');
    expect(n.text).toContain('https://coffee.test/contact/');
    expect(n.text).toContain('ada@example.com');
  });

  it('strips line breaks from the subject', () => {
    const n = buildNotification('Site', 'contact', { name: 'A\r\nBcc: x', email: 'a@b.test', message: 'm' });
    expect(n.subject).not.toMatch(/[\r\n]/);
  });
});
