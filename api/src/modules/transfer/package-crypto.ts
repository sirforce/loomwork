/**
 * Encryption of the package sections that hold personal data or secrets (spec 064 §5).
 *
 * The person types a password. A key is derived from it with scrypt and a random salt, and each section is
 * encrypted by itself with AES-256-GCM. The package keeps what is needed to derive the key again (salt and cost
 * parameters) and the hint, in clear. The password and the key are never stored, logged or returned.
 *
 * Each section is bound to its name and to the package it was made for (the additional data), so a section cannot
 * be moved under another name or into another package and still decrypt.
 *
 * Node's built-in crypto only: no dependency.
 */
import { createCipheriv, createDecipheriv, createHmac, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import { ApiError } from '../../shared/errors/api-error.js';

/** scrypt cost for new packages. About half a second and 128 MB per derivation. */
export const PACKAGE_KDF = { n: 2 ** 17, r: 8, p: 1 } as const;
export const MIN_PASSWORD_LENGTH = 12;
export const MAX_HINT_LENGTH = 200;

export interface PackageEncryption {
  kdf: 'scrypt';
  cipher: 'aes-256-gcm';
  n: number;
  r: number;
  p: number;
  /** base64, 16 bytes, new for every package */
  salt: string;
  /** In clear, for the person who has to remember the password. Never the password. */
  hint: string | null;
  /** Tells a wrong password from a damaged section without decrypting anything */
  check: string;
  /** The names of the encrypted sections */
  sections: string[];
}

export interface EncryptedSection {
  /** How many records are inside, so a manifest can list it without the password */
  items: number;
  /** base64, 12 bytes */
  nonce: string;
  /** base64: ciphertext followed by the 16-byte authentication tag */
  ciphertext: string;
}

export interface PackageBinding {
  /** The source environment's slug */
  slug: string;
  created_at: string;
}

export class WrongPasswordError extends ApiError {
  constructor() {
    super({ status: 422, code: 'WRONG_PASSWORD', message: 'That is not the password this backup was made with. Nothing was changed.' });
  }
}

const b64 = (b: Buffer) => b.toString('base64');
const aadOf = (binding: PackageBinding, section: string) => Buffer.from(`loomwork-package|2|${binding.slug}|${binding.created_at}|${section}`);

function deriveKey(password: string, salt: Buffer, params: { n: number; r: number; p: number }): Buffer {
  return scryptSync(password.normalize('NFKC'), salt, 32, { N: params.n, r: params.r, p: params.p, maxmem: 256 * params.n * params.r });
}

const checkOf = (key: Buffer) => b64(createHmac('sha256', key).update('loomwork-package-key-check').digest().subarray(0, 12));

/** Records in a section: the lengths of its lists, added up. */
function countItems(value: unknown): number {
  if (!value || typeof value !== 'object') return 0;
  return Object.values(value as Record<string, unknown>).reduce<number>((n, v) => n + (Array.isArray(v) ? v.length : 0), 0);
}

export function assertPassword(password: unknown, hint?: string | null): asserts password is string {
  if (typeof password !== 'string' || password.length < MIN_PASSWORD_LENGTH) {
    throw ApiError.validationError({ password: [`The backup password needs at least ${MIN_PASSWORD_LENGTH} characters`] });
  }
  if (hint) {
    if (hint.length > MAX_HINT_LENGTH) throw ApiError.validationError({ hint: [`The hint can be at most ${MAX_HINT_LENGTH} characters`] });
    // The hint is stored in clear: it must not give the password away
    if (hint.toLowerCase().includes(password.toLowerCase())) throw ApiError.validationError({ hint: ['The hint is stored unencrypted, so it must not contain the password'] });
  }
}

/** Encrypt each section by itself under a key derived from the password. */
export function encryptSections(
  password: string,
  hint: string | null | undefined,
  sections: Record<string, unknown>,
  binding: PackageBinding,
  cost: { n?: number } = {}
): { encryption: PackageEncryption; encrypted: Record<string, EncryptedSection> } {
  assertPassword(password, hint);
  const params = { n: cost.n ?? PACKAGE_KDF.n, r: PACKAGE_KDF.r, p: PACKAGE_KDF.p };
  const salt = randomBytes(16);
  const key = deriveKey(password, salt, params);
  const encrypted: Record<string, EncryptedSection> = {};
  for (const [name, value] of Object.entries(sections)) {
    const nonce = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', key, nonce);
    cipher.setAAD(aadOf(binding, name));
    const body = Buffer.concat([cipher.update(JSON.stringify(value), 'utf8'), cipher.final(), cipher.getAuthTag()]);
    encrypted[name] = { items: countItems(value), nonce: b64(nonce), ciphertext: b64(body) };
  }
  const encryption: PackageEncryption = {
    kdf: 'scrypt', cipher: 'aes-256-gcm', ...params, salt: b64(salt), hint: hint?.trim() || null, check: checkOf(key), sections: Object.keys(sections),
  };
  key.fill(0);
  return { encryption, encrypted };
}

function keyFor(password: string, encryption: PackageEncryption): Buffer {
  const { n, r, p } = encryption;
  // A file must not be able to make the server spend unbounded time or memory
  const sane = encryption.kdf === 'scrypt' && Number.isInteger(n) && n >= 2 ** 14 && n <= 2 ** 20 && (n & (n - 1)) === 0 && r === 8 && p === 1 && typeof encryption.salt === 'string';
  if (!sane) throw ApiError.validationError({ package: ['This package\'s encryption parameters are not ones this server accepts'] });
  if (typeof password !== 'string' || password === '') throw new WrongPasswordError();
  return deriveKey(password, Buffer.from(encryption.salt, 'base64'), { n, r, p });
}

/** Whether this is the password the package was encrypted with. Decrypts nothing. */
export function checkPassword(password: string, encryption: PackageEncryption): boolean {
  const key = keyFor(password, encryption);
  const a = Buffer.from(checkOf(key));
  const b = Buffer.from(String(encryption.check ?? ''));
  key.fill(0);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** Decrypt every encrypted section. A wrong password and a damaged section are told apart. */
export function decryptSections(
  password: string,
  pkg: { encryption: PackageEncryption; encrypted: Record<string, EncryptedSection> },
  binding: PackageBinding
): Record<string, unknown> {
  const key = keyFor(password, pkg.encryption);
  try {
    const a = Buffer.from(checkOf(key));
    const b = Buffer.from(String(pkg.encryption.check ?? ''));
    if (a.length !== b.length || !timingSafeEqual(a, b)) throw new WrongPasswordError();
    const out: Record<string, unknown> = {};
    for (const [name, section] of Object.entries(pkg.encrypted ?? {})) {
      try {
        const body = Buffer.from(section.ciphertext, 'base64');
        const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(section.nonce, 'base64'));
        decipher.setAAD(aadOf(binding, name));
        decipher.setAuthTag(body.subarray(body.length - 16));
        out[name] = JSON.parse(Buffer.concat([decipher.update(body.subarray(0, body.length - 16)), decipher.final()]).toString('utf8'));
      } catch {
        throw new ApiError({ status: 422, code: 'PACKAGE_DAMAGED', message: `The encrypted section "${name}" is damaged or was changed after the backup was made. Nothing was changed.` });
      }
    }
    return out;
  } finally {
    key.fill(0);
  }
}
