/**
 * Spec 056: delete Admin audit entries older than each tenant's retention
 * (Settings, Audit log). Tenants set to "forever" (the default) are untouched.
 * Pruned entries cannot be recovered. The CMS API prunes its own audit events
 * in its worker; run this daily alongside it (see deploy/).
 *
 * Usage: pnpm --filter admin audit:prune            all tenants
 *        pnpm --filter admin audit:prune <tenantId> one tenant
 */
import { existsSync } from 'node:fs';

for (const file of ['.env.local', '.env']) {
  if (existsSync(file)) process.loadEnvFile(file);
}

async function main() {
  const { prisma } = await import('../src/lib/db');
  const { pruneAdminAuditLogs } = await import('../src/lib/audit/audit-prune');

  const tenantId = process.argv[2];
  const result = await pruneAdminAuditLogs(tenantId ? { tenantId } : {});
  for (const t of result.tenants) {
    console.log(`Tenant ${t.tenantId}: deleted ${t.deleted} entr${t.deleted === 1 ? 'y' : 'ies'} older than ${t.cutoff} (${t.retention})`);
  }
  if (result.unscoped) {
    console.log(`Entries without a tenant: deleted ${result.unscoped.deleted} older than ${result.unscoped.cutoff} (${result.unscoped.retention})`);
  }
  if (result.tenants.length === 0 && !result.unscoped) console.log('No tenant has a retention period set; nothing pruned.');
  await prisma.$disconnect();
}

main().catch((error) => {
  console.error('Audit prune failed:', error);
  process.exit(1);
});
