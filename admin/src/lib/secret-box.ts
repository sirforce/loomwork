import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';

/**
 * Small authenticated-encryption helper (AES-256-GCM) for secrets the Admin UI
 * must be able to read back, such as environment API keys used by the CMS proxy.
 *
 * Format: v1.<iv>.<tag>.<ciphertext>, each part base64url.
 */

const DEV_FALLBACK = 'loomwork-development-only-key-encryption-secret';

function key(): Buffer {
  let secret = process.env.KEY_ENCRYPTION_SECRET;
  if (!secret) {
    if (process.env.NODE_ENV === 'production') {
      throw new Error('KEY_ENCRYPTION_SECRET must be set in production');
    }
    secret = DEV_FALLBACK;
  }
  return createHash('sha256').update(secret).digest();
}

export function seal(plaintext: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key(), iv);
  const data = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return ['v1', iv, tag, data].map((p) => (typeof p === 'string' ? p : p.toString('base64url'))).join('.');
}

export function open(sealed: string): string {
  const [version, iv, tag, data] = sealed.split('.');
  if (version !== 'v1' || !iv || !tag || !data) {
    throw new Error('Unrecognised sealed value');
  }
  const decipher = createDecipheriv('aes-256-gcm', key(), Buffer.from(iv, 'base64url'));
  decipher.setAuthTag(Buffer.from(tag, 'base64url'));
  return Buffer.concat([decipher.update(Buffer.from(data, 'base64url')), decipher.final()]).toString('utf8');
}
