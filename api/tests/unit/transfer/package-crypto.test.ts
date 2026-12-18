/**
 * Spec 064 §5: sections that hold personal data or secrets are encrypted with a password the person types.
 * The password is never stored; only what is needed to derive the key again (salt, parameters) and the hint.
 */
import { describe, it, expect } from 'vitest';
import { decryptSections, encryptSections, checkPassword, PACKAGE_KDF, WrongPasswordError } from '../../../src/modules/transfer/package-crypto.js';

// Real parameters take about half a second per derivation; the tests use the smallest the reader accepts
const FAST = { n: 2 ** 14 };
const aad = { slug: 'acme-production', created_at: '2026-12-18T10:00:00.000Z' };
const password = 'correct horse battery staple';
/** What a refused call says, details included */
const refusal = (fn: () => unknown): string => {
  try {
    fn();
  } catch (e) {
    return `${(e as Error).message} ${JSON.stringify((e as { details?: unknown }).details ?? '')}`;
  }
  return 'not refused';
};

describe('package encryption', () => {
  it('round-trips sections with the right password', () => {
    const sections = { personal: { orders: [{ email: 'ada@example.test', total: 4200 }] }, secrets: { webhooks: [{ name: 'Site', secret: 'whsec-1' }] } };
    const { encryption, encrypted } = encryptSections(password, 'the usual one', sections, aad, FAST);
    expect(decryptSections(password, { encryption, encrypted }, aad)).toEqual(sections);
    expect(encryption).toMatchObject({ kdf: 'scrypt', n: 2 ** 14, r: 8, p: 1, hint: 'the usual one', sections: ['personal', 'secrets'] });
  });

  it('writes nothing readable: not the data, not the password', () => {
    const out = JSON.stringify(encryptSections(password, null, { personal: { orders: [{ email: 'ada@example.test' }] } }, aad, FAST));
    expect(out).not.toContain('ada@example.test');
    expect(out).not.toContain(password);
    expect(out).not.toContain('orders');
  });

  it('a wrong password is reported as such', () => {
    const sealed = encryptSections(password, null, { secrets: { a: 1 } }, aad, FAST);
    expect(() => decryptSections('not the password at all', sealed, aad)).toThrow(WrongPasswordError);
    expect(checkPassword('not the password at all', sealed.encryption)).toBe(false);
    expect(checkPassword(password, sealed.encryption)).toBe(true);
  });

  it('changed ciphertext, a section moved under another name, or another package\'s section does not decrypt', () => {
    const sealed = encryptSections(password, null, { personal: { a: 1 }, secrets: { b: 2 } }, aad, FAST);
    const flipped = JSON.parse(JSON.stringify(sealed));
    const bytes = Buffer.from(flipped.encrypted.personal.ciphertext, 'base64');
    bytes[0] = bytes[0]! ^ 1;
    flipped.encrypted.personal.ciphertext = bytes.toString('base64');
    expect(() => decryptSections(password, flipped, aad)).toThrow(/damaged|changed/i);

    const swapped = { encryption: sealed.encryption, encrypted: { personal: sealed.encrypted.secrets!, secrets: sealed.encrypted.personal! } };
    expect(() => decryptSections(password, swapped, aad)).toThrow();
    expect(() => decryptSections(password, sealed, { ...aad, slug: 'another-environment' })).toThrow();
  });

  it('uses a fresh salt and nonce every time', () => {
    const a = encryptSections(password, null, { personal: { a: 1 } }, aad, FAST);
    const b = encryptSections(password, null, { personal: { a: 1 } }, aad, FAST);
    expect(a.encryption.salt).not.toBe(b.encryption.salt);
    expect(a.encrypted.personal!.nonce).not.toBe(b.encrypted.personal!.nonce);
    expect(a.encrypted.personal!.ciphertext).not.toBe(b.encrypted.personal!.ciphertext);
  });

  it('counts the items of a section in clear, so a manifest can list them without the password', () => {
    const { encrypted } = encryptSections(password, null, { personal: { orders: [1, 2, 3], form_submissions: [1] } }, aad, FAST);
    expect(encrypted.personal!.items).toBe(4);
  });

  it('needs a password of at least 12 characters, and keeps the hint short and apart from the password', () => {
    expect(refusal(() => encryptSections('short', null, { personal: {} }, aad, FAST))).toMatch(/12 characters/);
    expect(refusal(() => encryptSections(password, password, { personal: {} }, aad, FAST))).toMatch(/must not contain the password/);
    expect(refusal(() => encryptSections(password, `it is ${password.toUpperCase()}!`, { personal: {} }, aad, FAST))).toMatch(/must not contain the password/);
    expect(refusal(() => encryptSections(password, 'x'.repeat(201), { personal: {} }, aad, FAST))).toMatch(/at most 200/);
  });

  it('the default cost is the one the spec names, and a file cannot ask for an absurd one', () => {
    expect(PACKAGE_KDF).toEqual({ n: 2 ** 17, r: 8, p: 1 });
    const sealed = encryptSections(password, null, { personal: {} }, aad, FAST);
    for (const n of [2 ** 30, 1024, 3000]) {
      expect(refusal(() => decryptSections(password, { ...sealed, encryption: { ...sealed.encryption, n } }, aad))).toMatch(/parameters/);
    }
  });
});
