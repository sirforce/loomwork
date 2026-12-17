import { describe, it, expect, vi } from 'vitest';
import { sendEmail, maskEmail } from '../../../src/lib/email/send';

const message = {
  kind: 'password_reset' as const,
  to: 'ada@example.com',
  subject: 'Reset your Loomwork password',
  html: '<p>https://cms.example.com/api/auth/reset-password/SECRETTOKEN</p>',
  text: 'https://cms.example.com/api/auth/reset-password/SECRETTOKEN',
};
const resendEnv = { RESEND_API_KEY: 're_test_not_real', EMAIL_FROM: 'Loomwork <no-reply@example.com>' } as unknown as NodeJS.ProcessEnv;

function deps(env: NodeJS.ProcessEnv, response = new Response(JSON.stringify({ id: 'em_1' }), { status: 200 })) {
  const logger = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };
  const fetch = vi.fn(async () => response);
  const audit = vi.fn();
  return { env, logger, fetch: fetch as unknown as typeof globalThis.fetch, audit, fetchMock: fetch };
}
const logged = (d: ReturnType<typeof deps>) =>
  JSON.stringify([d.logger.info.mock.calls, d.logger.warn.mock.calls, d.logger.error.mock.calls]);

describe('sendEmail', () => {
  it('posts to Resend with html and text', async () => {
    const d = deps(resendEnv);
    const result = await sendEmail(message, d);
    expect(result).toEqual({ status: 'sent', id: 'em_1' });
    const [url, init] = d.fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://api.resend.com/emails');
    expect(init.method).toBe('POST');
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer re_test_not_real');
    const body = JSON.parse(init.body as string);
    expect(body).toMatchObject({ from: 'Loomwork <no-reply@example.com>', to: ['ada@example.com'], subject: message.subject, html: message.html, text: message.text });
    expect(d.audit).not.toHaveBeenCalled();
  });

  it('never throws on a Resend error; logs without secrets and records an audit event', async () => {
    const d = deps(resendEnv, new Response('{"message":"domain not verified"}', { status: 403 }));
    const result = await sendEmail(message, d);
    expect(result).toEqual({ status: 'failed' });
    const out = logged(d);
    expect(out).toContain('403');
    expect(out).not.toContain('SECRETTOKEN');
    expect(out).not.toContain('re_test_not_real');
    expect(out).not.toContain('ada@example.com');
    expect(d.audit).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'email.send_failed', outcome: 'FAILURE', metadata: expect.objectContaining({ kind: 'password_reset', provider: 'resend', status: 403 }) }),
      expect.objectContaining({ actorType: 'SYSTEM' })
    );
  });

  it('never throws on a network error', async () => {
    const d = deps(resendEnv);
    d.fetchMock.mockRejectedValueOnce(new Error('ECONNRESET'));
    await expect(sendEmail(message, d)).resolves.toEqual({ status: 'failed' });
  });

  it('in development without a key, logs the message to the console', async () => {
    const d = deps({ NODE_ENV: 'development' } as unknown as NodeJS.ProcessEnv);
    const result = await sendEmail(message, d);
    expect(result).toEqual({ status: 'logged' });
    expect(d.fetchMock).not.toHaveBeenCalled();
    expect(logged(d)).toContain('SECRETTOKEN');
  });

  it('in production without a key, warns and never prints the link', async () => {
    const d = deps({ NODE_ENV: 'production' } as unknown as NodeJS.ProcessEnv);
    const result = await sendEmail(message, d);
    expect(result).toEqual({ status: 'not_configured' });
    expect(d.fetchMock).not.toHaveBeenCalled();
    const out = logged(d);
    expect(out).not.toContain('SECRETTOKEN');
    expect(out).not.toContain('reset-password');
    expect(out).toMatch(/not configured/i);
    expect(out).toMatch(/RESEND_API_KEY/);
    expect(d.audit).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'email.send_failed', metadata: expect.objectContaining({ reason: 'not_configured' }) }),
      expect.anything()
    );
  });

  it('masks addresses for logs', () => {
    expect(maskEmail('ada@example.com')).toBe('a**@example.com');
    expect(maskEmail('x@y.io')).toBe('x*@y.io');
    expect(maskEmail('nonsense')).toBe('***');
  });
});
