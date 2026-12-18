import { describe, it, expect } from 'vitest';
import { assertTestDatabaseUrl } from '../../db/url.js';

/**
 * The database tests empty every table and apply migrations, so the URL they are given must name a
 * database ending in "_test". This is checked from the URL alone, before anything connects.
 */
describe('assertTestDatabaseUrl', () => {
  it('accepts a database whose name ends in _test', () => {
    expect(assertTestDatabaseUrl('postgresql://cms:pw@localhost:5480/cms_test')).toBe('cms_test');
    expect(assertTestDatabaseUrl('postgresql://cms:pw@localhost:5480/cms_sece_test?schema=public')).toBe('cms_sece_test');
  });

  it.each([
    ['the development content database', 'postgresql://cms:pw@localhost:5480/cms_content'],
    ['the admin database', 'postgresql://cms:pw@localhost:5481/cms_admin'],
    ['a name that only contains _test', 'postgresql://cms:pw@localhost:5480/cms_test_copy'],
    ['a name that ends in test without the underscore', 'postgresql://cms:pw@localhost:5480/cmstest'],
    ['an empty database name', 'postgresql://cms:pw@localhost:5480/'],
    ['a name with characters other than letters, digits and underscores', 'postgresql://cms:pw@localhost:5480/cms_content%3F_test'],
  ])('refuses %s', (_label, url) => {
    expect(() => assertTestDatabaseUrl(url)).toThrow(/must end in "_test"/);
  });

  it('refuses a value that is not a URL', () => {
    expect(() => assertTestDatabaseUrl('cms_test')).toThrow(/TEST_DATABASE_URL/);
  });

  it('never puts the password in the error message', () => {
    try {
      assertTestDatabaseUrl('postgresql://cms:s3cret-value@db.example.com:5432/cms_content');
      expect.unreachable();
    } catch (error) {
      expect(String(error)).not.toContain('s3cret-value');
      expect(String(error)).toContain('cms_content');
    }
  });
});
