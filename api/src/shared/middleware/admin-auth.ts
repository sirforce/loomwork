import type { FastifyRequest, FastifyReply, preHandlerHookHandler } from 'fastify';
import type { UserRole } from '@prisma/client';
import { extractToken, isValidTokenFormat } from '../auth/token.js';
import { ApiError } from '../errors/api-error.js';
import { apiAuth } from './api-auth.js';
import { jwtAuth } from './jwt-auth.js';

/** Role an API key acts with on admin routes */
const API_KEY_ROLE = { READ: 'VIEWER', WRITE: 'ADMIN' } as const satisfies Record<string, UserRole>;

/**
 * Auth for admin routes that may also be driven by an environment API key
 * (the Admin UI proxies requests with one). An API key acts as ADMIN when it is
 * a write key and as VIEWER when it is a read key, scoped to its organization.
 * Anything else falls through to the normal admin JWT check.
 */
export function adminAuth(allowedRoles?: UserRole[]): preHandlerHookHandler {
  const viaApiKey = apiAuth();
  const viaJwt = jwtAuth(allowedRoles);

  return async function (this: unknown, request: FastifyRequest, reply: FastifyReply) {
    const queryToken = (request.query as Record<string, unknown> | undefined)?.auth_token as
      | string
      | undefined;
    const token = extractToken(request.headers.authorization, queryToken);

    if (!token || !isValidTokenFormat(token)) {
      return viaJwt.call(this as never, request, reply, () => {});
    }

    await viaApiKey.call(this as never, request, reply, () => {});

    const role = API_KEY_ROLE[request.tokenType!];
    if (allowedRoles && !allowedRoles.includes(role)) {
      throw ApiError.forbidden('Write token required for this operation');
    }

    request.user = {
      id: `api-token:${request.organization!.id}`,
      organizationId: request.organization!.id,
      role,
    };
  };
}
