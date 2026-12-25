/** The cookie that keeps what a reviewer has shown for one preview link (spec 083, step 3) */
import { describe, it, expect } from 'vitest';
import { proofCookie, readKept, readProof, readReturn, returnCookie, secureCookies, PREVIEW_COOKIE } from '../../../src/lib/preview-page/seal';

const env = { BETTER_AUTH_SECRET: 'a-secret-for-tests-0123456789abcdef', NEXT_PUBLIC_APP_URL: 'https://admin.example.test' };
const A = 'A'.repeat(43);
const B = 'B'.repeat(43);

describe('the proof cookie', () => {
  it('is HttpOnly, Secure, SameSite=Strict and goes to that link only', () => {
    const cookie = proofCookie(A, { password: 'correct horse battery' }, null, env)!;
    expect(cookie).toMatchObject({ name: PREVIEW_COOKIE, httpOnly: true, secure: true, sameSite: 'strict', path: `/preview/${A}` });
    expect(cookie.maxAge).toBe(12 * 3600);
  });

  it('cannot be read without the server\'s secret: neither the password nor the pass is in it', () => {
    const cookie = proofCookie(A, { password: 'correct horse battery', pass: 'v1.link.email.123.mac' }, null, env)!;
    const raw = Buffer.from(cookie.value, 'base64url').toString('latin1');
    for (const secret of ['correct horse battery', 'v1.link', 'password']) {
      expect(cookie.value).not.toContain(secret);
      expect(raw).not.toContain(secret);
    }
    expect(readProof(A, cookie.value, env)).toEqual({ password: 'correct horse battery', pass: 'v1.link.email.123.mac' });
    expect(readProof(A, cookie.value, { ...env, BETTER_AUTH_SECRET: 'another-secret-0123456789abcdefgh' })).toEqual({});
  });

  it('opens nothing on another link, when changed, when old, or when it is not one', () => {
    const now = Date.UTC(2027, 0, 1);
    const cookie = proofCookie(A, { password: 'correct horse battery' }, null, env, now)!;
    expect(readProof(B, cookie.value, env, now)).toEqual({});
    const changed = cookie.value.slice(0, -2) + (cookie.value.endsWith('AA') ? 'BB' : 'AA');
    expect(readProof(A, changed, env, now)).toEqual({});
    expect(readProof(A, cookie.value, env, now + 12 * 3600_000 + 1)).toEqual({});
    for (const junk of [undefined, '', 'x', 'a'.repeat(5000), '%%%', Buffer.from('{"password":"x","e":9999999999999}').toString('base64url')]) expect(readProof(A, junk, env, now)).toEqual({});
  });

  it('ends with the pass when that is sooner', () => {
    const now = Date.UTC(2027, 0, 1);
    const cookie = proofCookie(A, { pass: 'p' }, new Date(now + 3600_000), env, now)!;
    expect(cookie.maxAge).toBe(3600);
    expect(readProof(A, cookie.value, env, now + 3600_000 + 1)).toEqual({});
  });

  it('also keeps the id of the response this browser sent, which is not part of what opens the link', () => {
    const cookie = proofCookie(A, { password: 'correct horse battery', response: 'cmabcdefghij0123456789xyz' }, null, env)!;
    expect(readKept(A, cookie.value, env)).toEqual({ password: 'correct horse battery', response: 'cmabcdefghij0123456789xyz' });
    expect(readProof(A, cookie.value, env)).toEqual({ password: 'correct horse battery' });
    expect(readKept(B, cookie.value, env)).toEqual({});
    expect(readKept(A, proofCookie(A, { response: '../../etc' }, null, env)!.value, env)).toEqual({});
  });

  it('is never made without a secret to seal it with', () => {
    expect(proofCookie(A, { password: 'x' }, null, {})).toBeNull();
    expect(returnCookie(A, {})).toBeNull();
  });

  it('is Secure unless the Admin UI is set up on plain http', () => {
    expect(secureCookies({})).toBe(true);
    expect(secureCookies({ NEXT_PUBLIC_APP_URL: 'https://admin.example.test' })).toBe(true);
    expect(secureCookies({ NEXT_PUBLIC_APP_URL: 'http://localhost:3801' })).toBe(false);
  });
});

describe('the way back from sign-in', () => {
  it('holds the link for fifteen minutes, sealed, at /preview/return only', () => {
    const now = Date.UTC(2027, 0, 1);
    const cookie = returnCookie(A, env, now)!;
    expect(cookie).toMatchObject({ httpOnly: true, secure: true, sameSite: 'lax', path: '/preview/return', maxAge: 900 });
    expect(cookie.value).not.toContain(A);
    expect(readReturn(cookie.value, env, now)).toBe(A);
    expect(readReturn(cookie.value, env, now + 15 * 60_000 + 1)).toBeNull();
    // A proof cookie is not a return cookie, and the other way round
    expect(readReturn(proofCookie(A, { password: 'x' }, null, env, now)!.value, env, now)).toBeNull();
    expect(readProof(A, cookie.value, env, now)).toEqual({});
  });
});
