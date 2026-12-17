import type { FastifyInstance } from 'fastify';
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

export async function adminModule(fastify: FastifyInstance): Promise<void> {
  // Register admin auth routes under /v2/admin/auth
  await fastify.register(adminAuthRoutes, { prefix: '/auth' });

  // Register token management routes under /v2/admin/tokens
  await fastify.register(adminTokenRoutes, { prefix: '/tokens' });

  // Register organization routes under /v2/admin/organization
  await fastify.register(organizationRoutes, { prefix: '/organization' });

  // Register locale management routes under /v2/admin/locales
  await fastify.register(adminLocalesRoutes, { prefix: '/locales' });

  // Register user management routes under /v2/admin/users
  await fastify.register(usersRoutes, { prefix: '/users' });

  // Register page type schema routes under /v2/admin/page-types
  await fastify.register(pageTypesRoutes, { prefix: '/page-types' });

  // Register collection schema routes under /v2/admin/collections
  await fastify.register(adminCollectionsRoutes, { prefix: '/collections' });

  // Register author management routes under /v2/admin/authors
  await fastify.register(authorsRoutes, { prefix: '/authors' });

  // Register webhook management routes under /v2/admin/webhooks
  await fastify.register(webhooksRoutes, { prefix: '/webhooks' });

  // Form submissions under /v2/admin/forms (spec 052)
  await fastify.register(adminFormsRoutes, { prefix: '/forms' });

  // Commerce settings, catalog and orders (spec 057) under /v2/admin/commerce
  await fastify.register(adminCommerceRoutes, { prefix: '/commerce' });

  // Dashboard overview under /v2/admin/overview
  await fastify.register(overviewRoutes, { prefix: '/overview' });

  // Export, import, backups and restore (spec 050) under /v2/admin
  await fastify.register(transferRoutes);

  // SEO site settings and audit, and redirects (spec 039)
  await fastify.register(adminSeoRoutes, { prefix: '/seo' });
  await fastify.register(adminRedirectsRoutes, { prefix: '/redirects' });

  // Audit log (spec 056) under /v2/admin/audit
  await fastify.register(auditRoutes, { prefix: '/audit' });
}
