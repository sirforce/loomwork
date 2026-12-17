/**
 * Provision environments created before spec 049: give each one its own
 * organization in the CMS API and working, encrypted default keys. Keys from
 * before (never registered with the API, so they never worked there) are
 * marked revoked.
 *
 * Usage: pnpm --filter admin provision:backfill
 */
import { existsSync } from 'node:fs';

for (const file of ['.env.local', '.env']) {
  if (existsSync(file)) process.loadEnvFile(file);
}

async function main() {
  const { prisma } = await import('../src/lib/db');
  const { provisionEnvironment } = await import('../src/lib/environment-keys');
  const { isProvisioningEnabled } = await import('../src/lib/cms-provisioning');

  if (!isProvisioningEnabled()) {
    console.error('PROVISIONING_SECRET is not set; nothing to do.');
    process.exit(1);
  }

  const legacy = await prisma.apiKey.updateMany({
    where: { keyEncrypted: null, status: { in: ['ACTIVE', 'ROTATED'] } },
    data: {
      status: 'REVOKED',
      revokedAt: new Date(),
      revokeReason: 'Legacy key, never registered with the CMS API (spec 049)',
    },
  });
  console.log(`Revoked ${legacy.count} legacy key(s).`);

  const environments = await prisma.environment.findMany({
    include: { tenant: { select: { name: true } } },
    orderBy: { createdAt: 'asc' },
  });
  for (const env of environments) {
    await provisionEnvironment(env.id);
    console.log(`Provisioned ${env.tenant.name} / ${env.name}`);
  }
  await prisma.$disconnect();
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
