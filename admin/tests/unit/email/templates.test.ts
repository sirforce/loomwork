import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import path from 'path';
import { passwordResetEmail, verificationEmail, invitationEmail, BRAND } from '../../../src/lib/email/templates';

const resetUrl = 'https://cms.example.com/api/auth/reset-password/tok123?callbackURL=%2Freset-password';

describe('email templates', () => {
  it('password reset: subject, button link, plain link, expiry, html and text', () => {
    const m = passwordResetEmail({ url: resetUrl, name: 'Ada' });
    expect(m.subject).toBe('Reset your Loomwork password');
    expect(m.html).toContain(`href="${resetUrl.replace(/&/g, '&amp;')}"`);
    expect(m.html).toContain('<html lang="en">');
    expect(m.html).toMatch(/1 hour/);
    expect(m.text).toContain(resetUrl);
    expect(m.text).toMatch(/Hi Ada/);
    expect(m.text).toMatch(/didn.t ask/i);
  });

  it('verification email links to the verify URL', () => {
    const url = 'https://cms.example.com/api/auth/verify-email?token=abc&callbackURL=%2F';
    const m = verificationEmail({ url });
    expect(m.subject).toBe('Verify your email for Loomwork');
    expect(m.html).toContain('href="https://cms.example.com/api/auth/verify-email?token=abc&amp;callbackURL=%2F"');
    expect(m.text).toContain(url);
  });

  it('invitation names the tenant, inviter, role and expiry, and links to accept', () => {
    const m = invitationEmail({
      url: 'https://cms.example.com/invite/xyz',
      tenantName: 'Acme & Co',
      inviterName: 'Grace',
      inviterEmail: 'grace@example.com',
      role: 'EDITOR',
      expiresAt: new Date('2026-12-24T12:00:00Z'),
    });
    expect(m.subject).toBe('Grace invited you to Acme & Co on Loomwork');
    expect(m.html).toContain('Acme &amp; Co');
    expect(m.html).toContain('Editor');
    expect(m.html).toContain('href="https://cms.example.com/invite/xyz"');
    expect(m.text).toContain('https://cms.example.com/invite/xyz');
    expect(m.text).toContain('Editor');
    expect(m.text).toContain('December 24, 2026');
  });

  it('escapes HTML in names', () => {
    const m = invitationEmail({
      url: 'https://cms.example.com/invite/xyz',
      tenantName: '<script>alert(1)</script>',
      inviterName: null,
      inviterEmail: 'g@example.com',
      role: 'VIEWER',
      expiresAt: new Date(),
    });
    expect(m.html).not.toContain('<script>');
    expect(m.html).toContain('&lt;script&gt;');
    expect(m.subject).toContain('g@example.com invited you');
  });

  it('has no images or tracking pixels', () => {
    for (const m of [passwordResetEmail({ url: resetUrl }), verificationEmail({ url: resetUrl })]) {
      expect(m.html).not.toMatch(/<img/i);
    }
  });

  it('uses the brand tokens', () => {
    const tokens = JSON.parse(readFileSync(path.resolve(__dirname, '../../../../brand/tokens.json'), 'utf8'));
    expect(BRAND.indigo).toBe(tokens.color['warp-indigo'].value);
    expect(BRAND.ink).toBe(tokens.color.ink.value);
    expect(BRAND.linen).toBe(tokens.color.linen.value);
    expect(BRAND.muted).toBe(tokens.color.muted.value);
    expect(BRAND.border).toBe(tokens.color.border.value);
    expect(BRAND.saffron).toBe(tokens.color['weft-saffron'].value);
  });
});
