import { execFileSync } from 'node:child_process';
import { PrismaClient } from '@prisma/client';
import { TEST_DATABASE_URL, assertTestDatabaseUrl } from './url.js';

/** Create the test database if needed and apply all migrations to it. */
export default async function setup(): Promise<void> {
  // First, before any connection: only a database whose name ends in "_test" may be created or migrated.
  // (Importing url.ts already checks; this keeps the rule visible where the database is changed.)
  const dbName = assertTestDatabaseUrl(TEST_DATABASE_URL);
  const maintenance = new URL(TEST_DATABASE_URL);
  maintenance.pathname = '/postgres';

  const admin = new PrismaClient({ datasourceUrl: maintenance.toString() });
  try {
    const exists = await admin.$queryRawUnsafe<unknown[]>(
      'SELECT 1 FROM pg_database WHERE datname = $1',
      dbName
    );
    if (exists.length === 0) {
      await admin.$executeRawUnsafe(`CREATE DATABASE "${dbName}"`);
    }
  } finally {
    await admin.$disconnect();
  }

  execFileSync('pnpm', ['exec', 'prisma', 'migrate', 'deploy'], {
    env: { ...process.env, DATABASE_URL: TEST_DATABASE_URL },
    stdio: 'pipe',
  });
}
