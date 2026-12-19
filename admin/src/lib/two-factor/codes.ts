/**
 * Two-factor codes at rest (spec 069). Nothing that could be typed in is stored in a form that can be read back:
 * backup codes and used authenticator codes are kept as HMAC-SHA-256 values made with the auth secret, so a copy
 * of the database alone is not enough to try them.
 */
import { createHmac } from 'node:crypto';

const PREFIX = 'h1:';

/** What is stored for a code (and what a typed code is turned into before it is compared) */
export function hashCode(code: string, secret: string): string {
  return `${PREFIX}${createHmac('sha256', secret).update(`two-factor-code:${code.trim()}`).digest('hex')}`;
}

export const isHashedCode = (value: string) => value.startsWith(PREFIX);

/** The secret the auth library signs with (it reads the same variables) */
export function authSecret(env: Record<string, string | undefined> = process.env): string {
  return env.BETTER_AUTH_SECRET || env.AUTH_SECRET || '';
}

/**
 * Storage for the library's backup codes. It hands over a JSON list (the fresh codes when they are made, what is
 * left after one was used) and expects the list back when it reads. Here the list that is stored holds hashes:
 * a fresh code is hashed on the way in, a hash is left as it is, and reading returns the hashes. The code a person
 * types is hashed before the library compares it (security.ts), so the library compares hash with hash.
 */
export function backupCodeStorage(secret: () => string = authSecret) {
  return {
    encrypt: async (json: string): Promise<string> => {
      const codes = JSON.parse(json) as unknown;
      if (!Array.isArray(codes)) throw new Error('Backup codes must be a list');
      return JSON.stringify(codes.map((code) => (isHashedCode(String(code)) ? String(code) : hashCode(String(code), secret()))));
    },
    decrypt: async (stored: string): Promise<string> => stored,
  };
}

/** How many backup codes are left, from what is stored */
export function backupCodesLeft(stored: string | null | undefined): number {
  try {
    const codes = JSON.parse(stored ?? '[]') as unknown;
    return Array.isArray(codes) ? codes.length : 0;
  } catch {
    return 0;
  }
}
