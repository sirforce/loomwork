/**
 * Sealing for commerce credentials (spec 057): AES-256-GCM with a key derived from COMMERCE_SECRET_KEY, the same
 * format as the Admin UI's secret box: v1.<iv>.<tag>.<ciphertext>, each part base64url.
 * In production COMMERCE_SECRET_KEY must be set; elsewhere a fixed development key is used.
 */
import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes } from 'node:crypto';

const DEV_FALLBACK = 'loomwork-development-only-commerce-secret-key';

function key(env: NodeJS.ProcessEnv = process.env): Buffer {
  let secret = env.COMMERCE_SECRET_KEY;
  if (!secret) {
    if (env.NODE_ENV === 'production') throw new Error('COMMERCE_SECRET_KEY must be set in production');
    secret = DEV_FALLBACK;
  }
  return createHash('sha256').update(secret).digest();
}

/**
 * A name for this installation that is the same wherever its key is the same, and gives nothing of the key away.
 * A backup carries it (spec 064 §7.4): keys sealed elsewhere cannot be opened here.
 */
export function installationFingerprint(env?: NodeJS.ProcessEnv): string {
  return createHash('sha256').update('loomwork-installation:').update(key(env)).digest('hex').slice(0, 16);
}

export function seal(plaintext: string, env?: NodeJS.ProcessEnv): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key(env), iv);
  const data = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  return ['v1', iv.toString('base64url'), cipher.getAuthTag().toString('base64url'), data.toString('base64url')].join('.');
}

export function open(sealed: string, env?: NodeJS.ProcessEnv): string {
  const [version, iv, tag, data] = sealed.split('.');
  if (version !== 'v1' || !iv || !tag || !data) throw new Error('Unrecognised sealed value');
  const decipher = createDecipheriv('aes-256-gcm', key(env), Buffer.from(iv, 'base64url'));
  decipher.setAuthTag(Buffer.from(tag, 'base64url'));
  return Buffer.concat([decipher.update(Buffer.from(data, 'base64url')), decipher.final()]).toString('utf8');
}

/**
 * A signature only this installation can make or check (spec 078): proof that something handed from one
 * environment to another through a caller was made here and was not changed on the way. Not encryption.
 */
export function installationMac(purpose: string, text: string, env?: NodeJS.ProcessEnv): string {
  const derived = createHmac('sha256', key(env)).update(`loomwork:mac:${purpose}`).digest();
  return createHmac('sha256', derived).update(text).digest('hex');
}
