/**
 * First-run bootstrap: super admin + "Demo" tenant with provisioned
 * Development / Staging / Production environments. Idempotent.
 *
 * Run by the `bootstrap` service in the root docker-compose.yml, or locally:
 *   pnpm --filter admin bootstrap
 *
 * Environment:
 *   DATABASE_URL               Admin database (required)
 *   CMS_API_URL                CMS API base URL (default http://localhost:3800)
 *   PROVISIONING_SECRET        Shared with the API; without it environments get
 *                              keys that are not registered with the API
 *   LOOMWORK_ADMIN_EMAIL       Super admin email (default admin@loomwork.local)
 *   LOOMWORK_ADMIN_PASSWORD    Super admin password (default: generated, printed once)
 *   LOOMWORK_ADMIN_NAME        Super admin display name (default "Loomwork Admin")
 *   LOOMWORK_DEMO_TENANT       "false" to skip the demo tenant
 *   ADMIN_PUBLIC_URL           URL printed for the Admin UI (default NEXT_PUBLIC_APP_URL)
 */
import { existsSync } from 'node:fs';

// tsx does not load env files; mirror Next.js precedence (.env.local wins)
for (const file of ['.env.local', '.env']) {
  if (existsSync(file)) process.loadEnvFile(file);
}

async function main() {
  if (!process.env.DATABASE_URL) {
    console.error('DATABASE_URL is not set (checked the environment, .env.local and .env)');
    process.exit(1);
  }

  const { prisma } = await import('../src/lib/db');
  const { auth } = await import('../src/lib/auth');
  const { createTenant } = await import('../src/lib/tenant');
  const { provisionEnvironment } = await import('../src/lib/environment-keys');
  const { isProvisioningEnabled } = await import('../src/lib/cms-provisioning');
  const { runBootstrap, waitForApi, generatePassword, formatCredentialsBanner } = await import(
    '../src/lib/bootstrap'
  );
  const { BOOTSTRAP_SIGNUP_HEADER } = await import('../src/lib/signup-mode');

  const apiUrl = process.env.CMS_API_URL || 'http://localhost:3800';
  const adminUrl =
    process.env.ADMIN_PUBLIC_URL || process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3801';
  const log = (message: string) => console.log(`[bootstrap] ${message}`);

  if (!isProvisioningEnabled()) {
    log('WARNING: PROVISIONING_SECRET is not set; environment keys will not work against the CMS API.');
  }

  try {
    const result = await runBootstrap(
      {
        findSuperAdmin: () =>
          prisma.user.findFirst({
            where: { isSuperAdmin: true },
            orderBy: { createdAt: 'asc' },
            select: { id: true, email: true, emailVerified: true },
          }),
        findUserByEmail: (email) =>
          prisma.user.findUnique({ where: { email }, select: { id: true, email: true, emailVerified: true } }),
        signUp: async ({ email, password, name }) => {
          const headers = new Headers();
          const secret = process.env.PROVISIONING_SECRET?.trim();
          if (secret) headers.set(BOOTSTRAP_SIGNUP_HEADER, secret);
          const { user } = await auth.api.signUpEmail({ body: { email, password, name }, headers });
          return { id: user.id, email: user.email };
        },
        promoteToSuperAdmin: async (userId) => {
          await prisma.user.update({
            where: { id: userId },
            data: { isSuperAdmin: true, emailVerified: true },
          });
        },
        countTenants: () => prisma.tenant.count(),
        findTenantBySlug: (slug) =>
          prisma.tenant.findUnique({
            where: { slug },
            select: { id: true, environments: { select: { id: true } } },
          }),
        createTenant: (name, slug, ownerId) =>
          createTenant(name, slug, ownerId, 'Demo tenant created on first run'),
        provisionEnvironment,
        waitForApi: () => {
          log(`Waiting for the CMS API at ${apiUrl} ...`);
          return waitForApi(apiUrl);
        },
        generatePassword,
        log,
      },
      {
        adminEmail: process.env.LOOMWORK_ADMIN_EMAIL || 'admin@loomwork.local',
        adminPassword: process.env.LOOMWORK_ADMIN_PASSWORD || undefined,
        adminName: process.env.LOOMWORK_ADMIN_NAME || 'Loomwork Admin',
        tenantName: 'Demo',
        tenantSlug: 'demo',
        createDemoTenant: process.env.LOOMWORK_DEMO_TENANT !== 'false',
      }
    );

    console.log('');
    console.log(formatCredentialsBanner(adminUrl, result.admin));
    console.log('');
  } finally {
    await prisma.$disconnect();
  }
}

main()
  // The pg pool behind Prisma keeps idle connections open; exit right away
  .then(() => process.exit(0))
  .catch((error) => {
    console.error('[bootstrap] failed:', error instanceof Error ? error.message : error);
    process.exit(1);
  });
