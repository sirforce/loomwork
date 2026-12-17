/**
 * Print an environment's read and write API keys as JSON, for local demos and
 * starter kits. Keys are secrets: don't run this against production.
 *
 * Usage: tsx scripts/environment-keys.ts <tenant-slug> <environment-slug>
 */
import { existsSync } from 'node:fs';

for (const file of ['.env.local', '.env']) {
  if (existsSync(file)) process.loadEnvFile(file);
}

async function main() {
  const [tenant = 'demo', environment = 'development'] = process.argv.slice(2);
  const { environmentKeys } = await import('../src/lib/environment-key-export');
  const keys = await environmentKeys(tenant, environment);
  process.stdout.write(JSON.stringify(keys) + '\n');
  process.exit(0);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
