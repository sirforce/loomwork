import type { Organization, UserRole } from '@prisma/client';
import type { TokenType } from '../auth/token.js';

declare module 'fastify' {
  interface FastifyRequest {
    // API token authentication context
    organization?: Organization;
    tokenType?: TokenType;

    // Write-token marker checked by workflow/preview routes.
    // Note: no middleware currently assigns this, so it is always undefined.
    writeToken?: string;

    // Request context
    requestId?: string;
  }
}

// JWT authentication context (for admin routes).
// `request.user` is declared by @fastify/jwt; its shape is set here via FastifyJWT.
declare module '@fastify/jwt' {
  interface FastifyJWT {
    user: {
      id: string;
      organizationId: string;
      role: UserRole;
    };
  }
}
