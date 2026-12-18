/**
 * Spec 064 §5: sections that hold personal data or secrets are encrypted with a password the person types.
 * The password is never stored; only what is needed to derive the key again (salt, parameters) and the hint.
 */
import { describe, it, expect } from 'vitest';
import { decryptSections, encryptSections, checkPassword, PACKAGE_KDF, WrongPasswordError, deriveBackupKey, encryptSectionsToKey } from '../../../src/modules/transfer/package-crypto.js';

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

/**
 * Spec 064 §8: nightly backups run with nobody there to type a password. A backup password set once gives a key
 * pair; only the public half is kept, so the server can encrypt every night and can never decrypt.
 */
describe('encrypting to a backup key (nightly backups)', () => {
  const sections = { personal: { orders: [{ email: 'ada@example.test' }] }, secrets: { webhooks: [{ secret: 'whsec-1' }] } };

  it('a backup password gives a public key, a hint and a fingerprint, and nothing that can decrypt', () => {
    const key = deriveBackupKey(password, 'the usual one', FAST);
    expect(Object.keys(key).sort()).toEqual(['fingerprint', 'hint', 'n', 'p', 'public_key', 'r', 'salt', 'set_at']);
    expect(Buffer.from(key.public_key, 'base64')).toHaveLength(32);
    expect(key.fingerprint).toMatch(/^[0-9a-f]{16}$/);
    expect(JSON.stringify(key)).not.toContain(password);
    // The same password gives another key the next time (a new salt): changing the password is a new key
    expect(deriveBackupKey(password, null, FAST).public_key).not.toBe(key.public_key);
  });

  it('what is encrypted to the key opens with the password, and only with it', () => {
    const key = deriveBackupKey(password, 'the usual one', FAST);
    const sealed = encryptSectionsToKey(key, sections, aad);
    expect(sealed.encryption).toMatchObject({ mode: 'x25519', hint: 'the usual one', fingerprint: key.fingerprint, sections: ['personal', 'secrets'] });
    expect(JSON.stringify(sealed)).not.toContain('ada@example.test');
    expect(decryptSections(password, sealed, aad)).toEqual(sections);
    expect(() => decryptSections('not the password at all', sealed, aad)).toThrow(WrongPasswordError);
    expect(checkPassword(password, sealed.encryption)).toBe(true);
    expect(checkPassword('not the password at all', sealed.encryption)).toBe(false);
  });

  it('uses a new one-time key every night, bound to the package it was made for', () => {
    const key = deriveBackupKey(password, null, FAST);
    const a = encryptSectionsToKey(key, sections, aad);
    const b = encryptSectionsToKey(key, sections, aad);
    expect(a.encryption.ephemeral_public_key).not.toBe(b.encryption.ephemeral_public_key);
    expect(a.encrypted.personal!.ciphertext).not.toBe(b.encrypted.personal!.ciphertext);
    expect(() => decryptSections(password, a, { ...aad, slug: 'another-environment' })).toThrow();
    // One night's one-time key does not open another night's backup
    expect(() => decryptSections(password, { encryption: { ...a.encryption, ephemeral_public_key: b.encryption.ephemeral_public_key! }, encrypted: a.encrypted }, aad)).toThrow();
  });

  it('refuses a key that is not a key', () => {
    const key = deriveBackupKey(password, null, FAST);
    expect(refusal(() => encryptSectionsToKey({ ...key, public_key: 'AAAA' }, sections, aad))).toMatch(/backup key/i);
  });
});

