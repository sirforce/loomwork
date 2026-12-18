/**
 * The database the DB-backed tests use, and the guard that keeps them away from any other database.
 *
 * These tests create the database, apply every migration and empty every table before each test. The
 * guard therefore looks at the URL itself and runs when this module loads, which is before the global
 * setup connects, creates a database or runs `prisma migrate deploy`. `setup.ts` checks again against
 * the name the server reports.
 */
const TEST_DATABASE_NAME = /^[A-Za-z0-9_]*_test$/;

/** Returns the database name, or throws unless it ends in "_test". Never includes the password in the message. */
export function assertTestDatabaseUrl(value: string): string {
  let name: string;
  try {
    name = new URL(value).pathname.replace(/^\//, '');
  } catch {
    throw new Error('TEST_DATABASE_URL is not a valid URL (expected postgresql://user:password@host:port/name_test)');
  }
  if (!TEST_DATABASE_NAME.test(name)) {
    throw new Error(
      `Refusing to run database tests against "${name}": the database name must end in "_test" ` +
        '(letters, digits and underscores only). Nothing was connected to or changed.'
    );
  }
  return name;
}

export const TEST_DATABASE_URL =
  process.env.TEST_DATABASE_URL ?? 'postgresql://cms:cms_dev_password@localhost:5480/cms_test';

assertTestDatabaseUrl(TEST_DATABASE_URL);
