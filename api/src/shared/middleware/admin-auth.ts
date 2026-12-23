import type { FastifyRequest, FastifyReply, preHandlerHookHandler } from 'fastify';
import type { UserRole } from '@prisma/client';
import { extractToken, isValidTokenFormat, writeKeyInQuery } from '../auth/token.js';
import { ApiError } from '../errors/api-error.js';
import { apiAuth } from './api-auth.js';
import { jwtAuth } from './jwt-auth.js';
import { getConfig } from '../../config/index.js';
import { markAuth } from '../http/auth-mark.js';

/** Role an API key acts with on admin routes */
const API_KEY_ROLE = { READ: 'VIEWER', WRITE: 'ADMIN' } as const satisfies Record<string, UserRole>;

/**
 * Auth for admin routes that may also be driven by an environment API key
 * (the Admin UI proxies requests with one).
 *
 * Decision 8: a read key may only GET the content model (`/v2/admin/page-types`,
 * `/v2/admin/collections`, `/v2/admin/components`). Every other admin route needs a write key (or a JWT
 * when LEGACY_ADMIN_AUTH is on). Pass `allowReadKey: true` on those GETs.
 */
export function adminAuth(
  allowedRoles?: UserRole[],
  options: { allowReadKey?: boolean } = {}
): preHandlerHookHandler {
  const viaApiKey = apiAuth();
  const viaJwt = jwtAuth(allowedRoles);
  const allowReadKey = options.allowReadKey === true;

  return markAuth(async function (this: unknown, request: FastifyRequest, reply: FastifyReply) {
    const queryToken = (request.query as Record<string, unknown> | undefined)?.auth_token as
      | string
      | undefined;
    const authHeader = request.headers.authorization;

    // Same rule as apiAuth: write keys in ?auth_token= are refused (they land in logs)
    if (writeKeyInQuery(queryToken) && !authHeader?.toLowerCase().startsWith('bearer ')) {
      throw ApiError.unauthorized(
        'Write keys must be sent in the Authorization header, not as ?auth_token='
      );
    }

    const token = extractToken(authHeader, queryToken);

    if (!token || !isValidTokenFormat(token)) {
      if (!getConfig().legacyAdminAuth) {
        throw ApiError.unauthorized('Write token required for this operation');
      }
      return viaJwt.call(this as never, request, reply, () => {});
    }

    // The hook is async; its declared type also allows a callback style, which hides the promise
    // eslint-disable-next-line @typescript-eslint/await-thenable
    await viaApiKey.call(this as never, request, reply, () => {});

    const role = API_KEY_ROLE[request.tokenType!];
    if (request.tokenType === 'READ' && !allowReadKey) {
      throw ApiError.forbidden('Write token required for this operation');
    }
    if (allowedRoles && !allowedRoles.includes(role)) {
      throw ApiError.forbidden('Write token required for this operation');
    }

    request.user = {
      id: `api-token:${request.organization!.id}`,
      organizationId: request.organization!.id,
      role,
    };
  }, 'admin');
}
