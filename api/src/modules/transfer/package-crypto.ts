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
import {
  createCipheriv, createDecipheriv, createHash, createHmac, createPrivateKey, createPublicKey, diffieHellman, generateKeyPairSync, hkdfSync,
  randomBytes, scryptSync, timingSafeEqual, type KeyObject,
} from 'node:crypto';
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
  /** Tells a wrong password from a damaged section without decrypting anything. Password mode only. */
  check?: string;
  /**
   * `x25519`: encrypted to the public key of a backup password set earlier (nightly backups, spec 064 §8). The
   * password gives the private key again; nothing stored can decrypt. Absent: the key comes from the password.
   */
  mode?: 'x25519';
  /** x25519: the one-time public key of this package, base64 */
  ephemeral_public_key?: string;
  /** x25519: which backup key this was made for, so the page can say which password it needs */
  fingerprint?: string;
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

// ---------------------------------------------------------------- backup key (spec 064 §8)

/** What is kept of a backup password: enough to encrypt to it and to derive the key again, never to decrypt. */
export interface BackupKey {
  /** base64, 32 bytes: the X25519 public key */
  public_key: string;
  /** base64, 16 bytes */
  salt: string;
  n: number;
  r: number;
  p: number;
  hint: string | null;
  /** First 8 bytes of SHA-256 of the public key, hex */
  fingerprint: string;
  set_at: string;
}

const X25519_PKCS8 = Buffer.from('302e020100300506032b656e04220420', 'hex');
const X25519_SPKI = Buffer.from('302a300506032b656e032100', 'hex');
const privateFromSeed = (seed: Buffer): KeyObject => createPrivateKey({ key: Buffer.concat([X25519_PKCS8, seed]), format: 'der', type: 'pkcs8' });
const rawPublic = (key: KeyObject): Buffer => (key.export({ format: 'der', type: 'spki' }) as Buffer).subarray(-32);
const fingerprintOf = (publicKey: Buffer) => createHash('sha256').update(publicKey).digest('hex').slice(0, 16);

function publicFromRaw(b64Key: unknown): KeyObject {
  const raw = typeof b64Key === 'string' ? Buffer.from(b64Key, 'base64') : Buffer.alloc(0);
  if (raw.length !== 32) throw ApiError.validationError({ backup_key: ['The stored backup key is not a valid key. Set the backup password again.'] });
  return createPublicKey({ key: Buffer.concat([X25519_SPKI, raw]), format: 'der', type: 'spki' });
}

/** The AES key two X25519 keys agree on, bound to both public keys. */
function agreedKey(privateKey: KeyObject, publicKey: KeyObject, ephemeralPublic: Buffer, recipientPublic: Buffer): Buffer {
  const shared = diffieHellman({ privateKey, publicKey });
  const key = Buffer.from(hkdfSync('sha256', shared, Buffer.concat([ephemeralPublic, recipientPublic]), 'loomwork-package-backup-key', 32));
  shared.fill(0);
  return key;
}

/** Turn a backup password into the public half of a key pair. The password and the private half are dropped. */
export function deriveBackupKey(password: string, hint: string | null | undefined, cost: { n?: number } = {}): BackupKey {
  assertPassword(password, hint);
  const params = { n: cost.n ?? PACKAGE_KDF.n, r: PACKAGE_KDF.r, p: PACKAGE_KDF.p };
  const salt = randomBytes(16);
  const seed = deriveKey(password, salt, params);
  const publicKey = rawPublic(createPublicKey(privateFromSeed(seed)));
  seed.fill(0);
  return { public_key: b64(publicKey), salt: b64(salt), ...params, hint: hint?.trim() || null, fingerprint: fingerprintOf(publicKey), set_at: new Date().toISOString() };
}

function sealWith(key: Buffer, sections: Record<string, unknown>, binding: PackageBinding): Record<string, EncryptedSection> {
  const encrypted: Record<string, EncryptedSection> = {};
  for (const [name, value] of Object.entries(sections)) {
    const nonce = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', key, nonce);
    cipher.setAAD(aadOf(binding, name));
    const body = Buffer.concat([cipher.update(JSON.stringify(value), 'utf8'), cipher.final(), cipher.getAuthTag()]);
    encrypted[name] = { items: countItems(value), nonce: b64(nonce), ciphertext: b64(body) };
  }
  return encrypted;
}

/** Encrypt sections so that only the backup password opens them, with nobody there to type it. */
export function encryptSectionsToKey(
  backupKey: BackupKey,
  sections: Record<string, unknown>,
  binding: PackageBinding
): { encryption: PackageEncryption; encrypted: Record<string, EncryptedSection> } {
  const recipient = publicFromRaw(backupKey.public_key);
  const recipientRaw = Buffer.from(backupKey.public_key, 'base64');
  const oneTime = generateKeyPairSync('x25519');
  const ephemeralRaw = rawPublic(oneTime.publicKey);
  const key = agreedKey(oneTime.privateKey, recipient, ephemeralRaw, recipientRaw);
  const encrypted = sealWith(key, sections, binding);
  key.fill(0);
  return {
    encryption: {
      kdf: 'scrypt', cipher: 'aes-256-gcm', n: backupKey.n, r: backupKey.r, p: backupKey.p, salt: backupKey.salt, hint: backupKey.hint ?? null,
      mode: 'x25519', ephemeral_public_key: b64(ephemeralRaw), fingerprint: backupKey.fingerprint, sections: Object.keys(sections),
    },
    encrypted,
  };
}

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
  const encrypted = sealWith(key, sections, binding);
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

/**
 * The AES key for a package, from the password. Password mode: the scrypt output itself, checked against the
 * stored check value. Key mode: the scrypt output is the private key; it must give the public key the package was
 * made for, and then agrees a key with the package's one-time public key. A wrong password throws.
 */
function unlock(password: string, encryption: PackageEncryption): Buffer {
  const derived = keyFor(password, encryption);
  if (encryption.mode === 'x25519') {
    try {
      const privateKey = privateFromSeed(derived);
      const mine = rawPublic(createPublicKey(privateKey));
      if (fingerprintOf(mine) !== encryption.fingerprint) throw new WrongPasswordError();
      const ephemeralRaw = Buffer.from(String(encryption.ephemeral_public_key ?? ''), 'base64');
      return agreedKey(privateKey, publicFromRaw(encryption.ephemeral_public_key), ephemeralRaw, mine);
    } finally {
      derived.fill(0);
    }
  }
  const a = Buffer.from(checkOf(derived));
  const b = Buffer.from(String(encryption.check ?? ''));
  if (a.length !== b.length || !timingSafeEqual(a, b)) {
    derived.fill(0);
    throw new WrongPasswordError();
  }
  return derived;
}

/** Whether this is the password the package was encrypted with. Decrypts nothing. */
export function checkPassword(password: string, encryption: PackageEncryption): boolean {
  try {
    unlock(password, encryption).fill(0);
    return true;
  } catch (e) {
    if (e instanceof WrongPasswordError) return false;
    throw e;
  }
}

/** Decrypt every encrypted section. A wrong password and a damaged section are told apart. */
export function decryptSections(
  password: string,
  pkg: { encryption: PackageEncryption; encrypted: Record<string, EncryptedSection> },
  binding: PackageBinding
): Record<string, unknown> {
  const key = unlock(password, pkg.encryption);
  try {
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
