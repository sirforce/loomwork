import type { FastifyRequest, FastifyReply, preHandlerHookHandler } from 'fastify';
import { prisma } from '../database/client.js';
import {
  hashToken,
  getTokenType,
  isValidTokenFormat,
  extractToken,
  type TokenType,
} from '../auth/token.js';
import { ApiError } from '../errors/api-error.js';
import '../audit/request-augment.js';

/**
 * API token authentication middleware
 *
 * @param requiredType - If specified, requires this token type (READ or WRITE)
 *                       If not specified, any valid token is accepted
 *                       Note: WRITE tokens can be used for read operations
 */
export function apiAuth(requiredType?: TokenType): preHandlerHookHandler {
  return async (request: FastifyRequest, _reply: FastifyReply) => {
    // 1. Extract token from header or query param
    const authHeader = request.headers.authorization;
    const queryToken = (request.query as Record<string, unknown>).auth_token as
      | string
      | undefined;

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
    const previewParam = (request.query as Record<string, unknown> | undefined)?.preview;
    if (tokenType !== 'WRITE' && (previewParam === '1' || previewParam === 1 || previewParam === 'true')) {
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
    request.tokenType = apiToken.type as TokenType;
    request.apiTokenId = apiToken.id; // Audit actor (spec 056)
    request.apiTokenPrefix = apiToken.tokenPrefix ?? undefined;

    // 8. Update lastUsedAt (fire and forget)
    prisma.apiToken.update({
      where: { id: apiToken.id },
      data: { lastUsedAt: new Date() },
    }).catch(() => {
      // Ignore errors updating lastUsedAt
    });
  };
}
