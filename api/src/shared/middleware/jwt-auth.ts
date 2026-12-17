import type { FastifyRequest, FastifyReply, preHandlerHookHandler } from 'fastify';
import type { UserRole } from '@prisma/client';
import { ApiError } from '../errors/api-error.js';

export const JWT_EXPIRES_IN = '7d';

export interface JwtPayload {
  sub: string;      // User ID
  org: string;      // Organization ID
  role: UserRole;   // User role
  iat: number;      // Issued at
  exp: number;      // Expiration
}

/**
 * JWT authentication middleware for admin routes
 *
 * @param allowedRoles - If specified, only these roles are permitted
 */
export function jwtAuth(allowedRoles?: UserRole[]): preHandlerHookHandler {
  return async (request: FastifyRequest, _reply: FastifyReply) => {
    // 1. Extract token from Authorization header
    const authHeader = request.headers.authorization;

    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      throw ApiError.unauthorized('Missing or invalid authorization header');
    }

    const token = authHeader.slice(7);
    if (!token) {
      throw ApiError.unauthorized('Missing JWT token');
    }

    try {
      // 2. Verify and decode JWT
      const payload = await request.jwtVerify<JwtPayload>();

      // 3. Check role if specified
      if (allowedRoles && !allowedRoles.includes(payload.role)) {
        throw ApiError.forbidden('Insufficient permissions for this operation');
      }

      // 4. Attach user context to request
      request.user = {
        id: payload.sub,
        organizationId: payload.org,
        role: payload.role,
      };
    } catch (error) {
      if (error instanceof ApiError) {
        throw error;
      }
      throw ApiError.unauthorized('Invalid or expired JWT token');
    }
  };
}

/**
 * Create a JWT payload for signing
 */
export function createJwtPayload(
  userId: string,
  organizationId: string,
  role: UserRole
): Omit<JwtPayload, 'iat' | 'exp'> {
  return {
    sub: userId,
    org: organizationId,
    role,
  };
}
