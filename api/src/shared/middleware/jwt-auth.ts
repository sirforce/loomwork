import { markAuth } from '../http/auth-mark.js';
import type { FastifyRequest, FastifyReply, preHandlerHookHandler } from 'fastify';
import type { UserRole } from '@prisma/client';
import { prisma } from '../database/client.js';
import { ApiError } from '../errors/api-error.js';
import { getConfig } from '../../config/index.js';

export const JWT_EXPIRES_IN = '7d';

export interface JwtPayload {
  sub: string;      // User ID
  org: string;      // Organization ID
  role: UserRole;   // User role (checked against the database on every request)
  iat: number;      // Issued at
  exp: number;      // Expiration
}

/**
 * JWT authentication for the legacy admin user routes (LEGACY_ADMIN_AUTH=true).
 * Claims are never trusted alone: the user is loaded and must be active, in the
 * claimed organization, and still hold an allowed role.
 */
export function jwtAuth(allowedRoles?: UserRole[]): preHandlerHookHandler {
  return markAuth(async (request: FastifyRequest, _reply: FastifyReply) => {
    if (!getConfig().legacyAdminAuth) {
      throw ApiError.unauthorized('Legacy admin authentication is disabled');
    }

    const authHeader = request.headers.authorization;

    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      throw ApiError.unauthorized('Missing or invalid authorization header');
    }

    const token = authHeader.slice(7);
    if (!token) {
      throw ApiError.unauthorized('Missing JWT token');
    }

    // A cms_read_ / cms_write_ key is not a JWT; reject early so the signature check is not attempted
    if (token.startsWith('cms_read_') || token.startsWith('cms_write_')) {
      throw ApiError.unauthorized('Invalid or expired JWT token');
    }

    try {
      const payload = await request.jwtVerify<JwtPayload>();

      const user = await prisma.user.findUnique({
        where: { id: payload.sub },
        select: { id: true, organizationId: true, role: true, isActive: true },
      });

      if (!user || !user.isActive) {
        throw ApiError.unauthorized('Invalid or expired JWT token');
      }

      // Organization claim must match the user's current membership
      if (user.organizationId !== payload.org) {
        throw ApiError.unauthorized('Invalid or expired JWT token');
      }

      const role = user.role;
      if (allowedRoles && !allowedRoles.includes(role)) {
        throw ApiError.forbidden('Insufficient permissions for this operation');
      }

      request.user = {
        id: user.id,
        organizationId: user.organizationId,
        role,
      };
    } catch (error) {
      if (error instanceof ApiError) {
        throw error;
      }
      throw ApiError.unauthorized('Invalid or expired JWT token');
    }
  }, 'jwt');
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
