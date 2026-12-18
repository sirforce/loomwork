/**
 * Expire secondary API keys past their date and finish rotating keys past their grace period
 * (same pattern as audit:prune). The CMS API also rejects tokens whose expiresAt has passed;
 * this job marks them in the Admin DB and revokes them with the API.
 *
 * Usage: pnpm --filter admin keys:expire
 */
import { existsSync } from 'node:fs';

for (const file of ['.env.local', '.env']) {
  if (existsSync(file)) process.loadEnvFile(file);
}

async function main() {
  const { prisma } = await import('../src/lib/db');
  const { processExpiredKeys } = await import('../src/lib/api-key-rotation');

  const result = await processExpiredKeys();
  console.log(
    `Expired ${result.expiredSecondary} secondary key(s); revoked ${result.revokedRotated} rotated key(s) past grace.`
  );
  await prisma.$disconnect();
}

main().catch((error) => {
  console.error('Key expiry failed:', error);
  process.exit(1);
});
