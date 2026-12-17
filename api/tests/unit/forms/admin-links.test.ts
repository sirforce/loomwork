import { describe, it, expect } from 'vitest';
import { adminBaseUrl, formEntryLink } from '../../../src/modules/forms/admin-links.js';

/**
 * Links the API puts in emails must open a real Admin UI page: a response is at /content/forms/<form>/entries/<sid>,
 * and the Admin needs the environment, so links go through /open/<environment id>/..., which selects it first.
 */
describe('formEntryLink', () => {
  it('opens the entry through the environment switch when the environment is known', () => {
    expect(formEntryLink({ base: 'https://admin.example', environmentId: 'env_1', formId: 'f1', submissionId: 's1' })).toBe(
      'https://admin.example/open/env_1/content/forms/f1/entries/s1'
    );
  });

  it('falls back to the plain entry page without an environment', () => {
    expect(formEntryLink({ base: 'https://admin.example/', environmentId: null, formId: 'f1', submissionId: 's1' })).toBe(
      'https://admin.example/content/forms/f1/entries/s1'
    );
  });

  it('has no link without an Admin URL or a form', () => {
    expect(formEntryLink({ base: undefined, environmentId: 'e', formId: 'f1', submissionId: 's1' })).toBeNull();
    expect(formEntryLink({ base: 'https://admin.example', environmentId: 'e', formId: null, submissionId: 's1' })).toBeNull();
  });

  it('encodes ids and trims trailing slashes', () => {
    expect(formEntryLink({ base: 'https://admin.example//', environmentId: 'a/b', formId: 'f 1', submissionId: 's?1' })).toBe(
      'https://admin.example/open/a%2Fb/content/forms/f%201/entries/s%3F1'
    );
  });
});

describe('adminBaseUrl', () => {
  it('reads ADMIN_PUBLIC_URL, then ADMIN_URL', () => {
    expect(adminBaseUrl({ ADMIN_PUBLIC_URL: 'https://a.example', ADMIN_URL: 'https://b.example' })).toBe('https://a.example');
    expect(adminBaseUrl({ ADMIN_URL: 'https://b.example' })).toBe('https://b.example');
    expect(adminBaseUrl({})).toBeUndefined();
  });
});
