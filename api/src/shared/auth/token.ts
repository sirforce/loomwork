import { createHash, randomBytes } from 'crypto';

export const TOKEN_PREFIX = {
  READ: 'cms_read_',
  WRITE: 'cms_write_',
} as const;

export type TokenType = 'READ' | 'WRITE';

/**
 * Generate a new API token with the appropriate prefix
 * Format: cms_read_xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx
 *      or cms_write_xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx
 */
export function generateApiToken(type: TokenType): string {
  const prefix = TOKEN_PREFIX[type];
  const suffix = randomBytes(16).toString('hex'); // 32 hex characters
  return `${prefix}${suffix}`;
}

/**
 * Hash a token using SHA-256 for storage
 */
export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

/**
 * Extract the token type from a token string
 * Returns null if the token format is invalid
 */
export function getTokenType(token: string): TokenType | null {
  if (!token || typeof token !== 'string') {
    return null;
  }

  if (token.startsWith(TOKEN_PREFIX.READ)) {
    return 'READ';
  }

  if (token.startsWith(TOKEN_PREFIX.WRITE)) {
    return 'WRITE';
  }

  return null;
}

/**
 * Validate that a token has the correct format
 */
export function isValidTokenFormat(token: string): boolean {
  if (!token || typeof token !== 'string') {
    return false;
  }

  // Pattern: cms_read_ or cms_write_ followed by exactly 32 hex characters
  const pattern = /^cms_(read|write)_[a-f0-9]{32}$/;
  return pattern.test(token);
}

/**
 * Extract token from request - supports both header and query param.
 * Write keys in the query string are refused (they land in proxy/CDN logs);
 * use Authorization: Bearer for write keys. Read keys may stay in ?auth_token=.
 */
export function extractToken(
  authHeader: string | undefined,
  queryToken: string | undefined
): string | null {
  // Try Authorization header first
  if (authHeader) {
    const match = authHeader.match(/^Bearer\s+(.+)$/i);
    if (match?.[1] !== undefined) {
      return match[1];
    }
  }

  // Fall back to query param for read keys only
  if (queryToken && typeof queryToken === 'string') {
    if (queryToken.startsWith(TOKEN_PREFIX.WRITE)) {
      return null; // Caller must send a write key in the Authorization header
    }
    return queryToken;
  }

  return null;
}

/** True when the query string alone carried a write key (so we can return a clear 401). */
export function writeKeyInQuery(queryToken: string | undefined): boolean {
  return typeof queryToken === 'string' && queryToken.startsWith(TOKEN_PREFIX.WRITE);
}
