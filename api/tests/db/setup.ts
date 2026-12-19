/**
 * Setup for database-backed tests.
 *
 * The test database URL must be in place BEFORE the Prisma client module loads.
 * Static `import` statements are hoisted above any code in this file, so the
 * client is loaded with a dynamic import after the environment is set.
 */
import '../loopback-listen.js';
import { beforeEach, afterAll } from 'vitest';
import { TEST_DATABASE_URL } from './url.js';

process.env.DATABASE_URL = TEST_DATABASE_URL;
process.env.NODE_ENV = 'test';

const { prisma } = await import('../../src/shared/database/client.js');

// Hard stop: these tests empty every table, so never run them against anything
// but a database whose name ends in "_test".
const [{ db }] = await prisma.$queryRawUnsafe<{ db: string }[]>('SELECT current_database() AS db');
if (!db.endsWith('_test')) {
  throw new Error(`Refusing to run database tests against "${db}": the database name must end in "_test"`);
}

/** Empty every table (except migration history) so each test starts clean. */
beforeEach(async () => {
  const tables = await prisma.$queryRawUnsafe<{ tablename: string }[]>(
    `SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'`
  );
  if (tables.length) {
    await prisma.$executeRawUnsafe(
      `TRUNCATE ${tables.map((t) => `"${t.tablename}"`).join(', ')} RESTART IDENTITY CASCADE`
    );
  }
});

afterAll(async () => {
  await prisma.$disconnect();
});
