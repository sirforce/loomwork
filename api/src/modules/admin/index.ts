import type { FastifyInstance } from 'fastify';
import { getConfig } from '../../config/index.js';
import { adminAuthRoutes } from './auth.routes.js';
import { adminTokenRoutes } from './tokens.routes.js';
import { organizationRoutes } from './organization.routes.js';
import { usersRoutes } from './users.routes.js';
import { pageTypesRoutes } from './page-types.routes.js';
import { adminCollectionsRoutes } from './collections.routes.js';
import { authorsRoutes } from './authors.routes.js';
import { adminLocalesRoutes } from './locales.routes.js';
import { webhooksRoutes } from '../webhooks/webhooks.routes.js';
import { overviewRoutes } from './overview.routes.js';
import { transferRoutes } from '../transfer/index.js';
import { adminSeoRoutes, adminRedirectsRoutes } from '../seo/index.js';
import { adminFormsRoutes } from '../forms/index.js';
import { adminCommerceRoutes } from '../commerce/index.js';
import { auditRoutes } from '../audit/index.js';

/**
 * Admin module. JWT-only routes (auth, users, tokens, organization, locales, authors)
 * register only when LEGACY_ADMIN_AUTH=true. The Admin UI and clients use API keys
 * through adminAuth on the remaining routes.
 */
export async function adminModule(fastify: FastifyInstance): Promise<void> {
  if (getConfig().legacyAdminAuth) {
    await fastify.register(adminAuthRoutes, { prefix: '/auth' });
    await fastify.register(adminTokenRoutes, { prefix: '/tokens' });
    await fastify.register(organizationRoutes, { prefix: '/organization' });
    await fastify.register(adminLocalesRoutes, { prefix: '/locales' });
    await fastify.register(usersRoutes, { prefix: '/users' });
    await fastify.register(authorsRoutes, { prefix: '/authors' });
  }

  // Content model: read keys may GET (clients and codegen); mutations need a write key
  await fastify.register(pageTypesRoutes, { prefix: '/page-types' });
  await fastify.register(adminCollectionsRoutes, { prefix: '/collections' });

  // Everything else under /v2/admin needs a write key (or a JWT when legacy auth is on)
  await fastify.register(webhooksRoutes, { prefix: '/webhooks' });
  await fastify.register(adminFormsRoutes, { prefix: '/forms' });
  await fastify.register(adminCommerceRoutes, { prefix: '/commerce' });
  await fastify.register(overviewRoutes, { prefix: '/overview' });
  await fastify.register(transferRoutes);
  await fastify.register(adminSeoRoutes, { prefix: '/seo' });
  await fastify.register(adminRedirectsRoutes, { prefix: '/redirects' });
  await fastify.register(auditRoutes, { prefix: '/audit' });
}
