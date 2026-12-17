import { defineConfig } from 'vitest/config';

/**
 * Database-backed tests: run against a real PostgreSQL database (cms_test),
 * migrated once per run and emptied before each test. Catches what the mocked
 * unit tests can't (enum values, constraints, JSON columns, raw SQL).
 *
 *   pnpm test:db            (needs the docker compose Postgres on port 5480)
 *   TEST_DATABASE_URL=...   to point somewhere else
 */
export default defineConfig({
  test: {
    globals: true,
    environment: 'node',
    include: ['tests/db/**/*.db.test.ts'],
    globalSetup: ['./tests/db/global-setup.ts'],
    setupFiles: ['./tests/db/setup.ts'],
    fileParallelism: false,
  },
});
