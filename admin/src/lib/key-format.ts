import { createHash, randomBytes } from 'node:crypto';

/**
 * API key format, shared with the CMS API (api/src/shared/auth/token.ts):
 * cms_read_ or cms_write_ followed by exactly 32 lowercase hex characters.
 */
export type KeyType = 'READ' | 'WRITE';

export const KEY_FORMAT_REGEX = /^cms_(read|write)_[a-f0-9]{32}$/;
export const KEY_PREFIX_LENGTH = 16;

export function generateKey(type: KeyType): string {
  return `${type === 'READ' ? 'cms_read_' : 'cms_write_'}${randomBytes(16).toString('hex')}`;
}

export function isValidKeyFormat(key: string): boolean {
  return KEY_FORMAT_REGEX.test(key);
}

/** Same algorithm the CMS API uses to store tokens. */
export function hashKey(key: string): string {
  return createHash('sha256').update(key).digest('hex');
}

/** Display prefix: enough characters to tell keys apart in the UI. */
export function keyPrefix(key: string): string {
  return key.substring(0, KEY_PREFIX_LENGTH);
}
