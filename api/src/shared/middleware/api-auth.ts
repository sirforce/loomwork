import { markAuth } from '../http/auth-mark.js';
import type { FastifyRequest, FastifyReply, preHandlerHookHandler } from 'fastify';
import { prisma } from '../database/client.js';
import {
  hashToken,
  getTokenType,
  isValidTokenFormat,
  extractToken,
  writeKeyInQuery,
  type TokenType,
} from '../auth/token.js';
import { ApiError } from '../errors/api-error.js';
import '../audit/request-augment.js';
import { applyVisitorClaims } from '../../modules/visitor-access/request.js';

/** How often lastUsedAt is written per token (ms). Reads must not cause a write each time. */
const LAST_USED_THROTTLE_MS = 60_000;
const lastUsedAtWritten = new Map<string, number>();

/**
 * True when the request asks for draft/preview content. Checked against the raw query
 * string as well as coerced values so a missing route schema cannot hand drafts to a read key.
 */
export function wantsPreview(query: Record<string, unknown> | undefined): boolean {
  if (!query) return false;
  const preview = query.preview;
  if (preview === true || preview === 1 || preview === '1' || preview === 'true') return true;
  // Coerced strings such as "01", "1.0", "+1" that a naive === '1' would miss
  if (typeof preview === 'string' && Number(preview) === 1) return true;
  if (typeof preview === 'number' && preview === 1) return true;
  return false;
}

/**
 * API token authentication middleware
 *
 * @param requiredType - If specified, requires this token type (READ or WRITE)
 *                       If not specified, any valid token is accepted
 *                       Note: WRITE tokens can be used for read operations
 */
export function apiAuth(requiredType?: TokenType): preHandlerHookHandler {
  return markAuth(async (request: FastifyRequest, _reply: FastifyReply) => {
    // 1. Extract token from header or query param
    const authHeader = request.headers.authorization;
    const queryToken = (request.query as Record<string, unknown>).auth_token as
      | string
      | undefined;

    if (writeKeyInQuery(queryToken) && !authHeader?.toLowerCase().startsWith('bearer ')) {
      throw ApiError.unauthorized(
        'Write keys must be sent in the Authorization header, not as ?auth_token='
      );
    }

    const token = extractToken(authHeader, queryToken);

    if (!token) {
      throw ApiError.unauthorized('Missing authentication token');
    }

    // 2. Validate token format
    if (!isValidTokenFormat(token)) {
      throw ApiError.unauthorized('Invalid token format');
    }

    // 3. Get token type from prefix
    const tokenType = getTokenType(token);
    if (!tokenType) {
      throw ApiError.unauthorized('Invalid token format');
    }

    // 4. Check if token type matches required type (WRITE can do READ operations)
    // Draft content is not public: read keys are published-only, preview needs a write key
    if (tokenType !== 'WRITE' && wantsPreview(request.query as Record<string, unknown>)) {
      throw ApiError.forbidden('Preview requires a write key: read keys return published content only');
    }

    if (requiredType === 'WRITE' && tokenType !== 'WRITE') {
      throw ApiError.forbidden('Write token required for this operation');
    }

    // 5. Hash and lookup token
    const hashedToken = hashToken(token);
    const apiToken = await prisma.apiToken.findUnique({
      where: { token: hashedToken },
      include: { organization: true },
    });

    if (!apiToken) {
      throw ApiError.unauthorized('Invalid or expired token');
    }

    // 6. Check expiration
    if (apiToken.expiresAt && apiToken.expiresAt < new Date()) {
      throw ApiError.unauthorized('Token has expired');
    }

    // 7. Attach context to request
    request.organization = apiToken.organization;
    request.tokenType = apiToken.type;
    request.apiTokenId = apiToken.id; // Audit actor (spec 056)
    request.apiTokenPrefix = apiToken.tokenPrefix ?? undefined;

    // 7b. A site's visitor (spec 073): claims count only beside a key, and only for that key's environment
    await applyVisitorClaims(request);

    // 8. Update lastUsedAt at most once a minute per token (fire and forget)
    const now = Date.now();
    const last = lastUsedAtWritten.get(apiToken.id) ?? 0;
    if (now - last >= LAST_USED_THROTTLE_MS) {
      lastUsedAtWritten.set(apiToken.id, now);
      prisma.apiToken.update({
        where: { id: apiToken.id },
        data: { lastUsedAt: new Date() },
      }).catch(() => {
        // Ignore errors updating lastUsedAt
      });
    }
  }, 'api-key');
}

/** Clear the lastUsedAt throttle map (tests). */
export function resetLastUsedAtThrottle(): void {
  lastUsedAtWritten.clear();
}
