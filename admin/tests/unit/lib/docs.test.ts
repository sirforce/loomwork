import { describe, expect, it } from 'vitest';
import { labelProblem, possibleParents, siblings, siteAddress, slugFrom, versionActions, versionWords, type DocPageRow, type DocVersion } from '@/lib/docs';

const version = (over: Partial<DocVersion>): DocVersion => ({ label: '1.0', status: 'published', is_latest: false, indexable: false, published_at: null, created_at: '2026-12-01T00:00:00Z', ...over });
const row = (slug: string, path: string, parent: string | null, order = 0): DocPageRow => ({ id: slug, slug, page_slug: `doc-x-${slug}`, path, parent, order, depth: path.split('/').length - 1, title: slug, status: 'draft', has_unpublished_changes: false, access: { mode: 'public', tags: [] }, updated: '2026-12-01T00:00:00Z' });

describe('docs (spec 075)', () => {
  it('makes a slug from a title', () => {
    expect(slugFrom('Getting started!')).toBe('getting-started');
    expect(slugFrom('  Über die API  ')).toBe('uber-die-api');
    expect(slugFrom('!!!')).toBe('');
    expect(slugFrom('a'.repeat(150)).length).toBe(100);
  });

  it('says what is wrong with a version label', () => {
    expect(labelProblem('', [])).toMatch(/label/);
    expect(labelProblem('Latest', [])).toMatch(/always means the latest/);
    expect(labelProblem('2 0', [])).toMatch(/letters, digits/);
    expect(labelProblem('-x', [])).toMatch(/starting with/);
    expect(labelProblem('2.0', ['1.0', '2.0'])).toBe('There is already a version 2.0.');
    expect(labelProblem('v2.0-RC', ['v2.0-rc'])).toMatch(/already/);
    expect(labelProblem('2.0-rc_1', ['1.0'])).toBeNull();
  });

  it('offers only what can be done to a version', () => {
    expect(versionActions(version({ status: 'draft' }))).toEqual(['publish', 'delete']);
    expect(versionActions(version({ is_latest: true, indexable: true }))).toEqual([]);
    expect(versionActions(version({}))).toEqual(['make_latest', 'indexable', 'archive', 'unpublish']);
    expect(versionActions(version({ status: 'archived' }))).toEqual(['restore']);
  });

  it('words a version', () => {
    expect(versionWords(version({ status: 'draft' }))).toBe('Draft: not on the site');
    expect(versionWords(version({ is_latest: true }))).toBe('Published: the latest version');
    expect(versionWords(version({}))).toMatch(/hidden from search engines/);
    expect(versionWords(version({ indexable: true }))).toMatch(/open to search engines/);
    expect(versionWords(version({ status: 'archived' }))).toMatch(/Archived/);
  });

  it('fills in a site address', () => {
    expect(siteAddress('/docs/{workspace}/{version}/{path}', 'api', '2.0', 'guides/install')).toBe('/docs/api/2.0/guides/install');
    expect(siteAddress('/reference/{version}/{path}', 'api', 'latest', '…')).toBe('/reference/latest/…');
  });

  it('knows a page\'s siblings and where it may be moved', () => {
    const pages = [row('intro', 'intro', null), row('guides', 'guides', null, 1), row('install', 'guides/install', 'guides'), row('linux', 'guides/install/linux', 'install'), row('upgrade', 'guides/upgrade', 'guides', 1)];
    expect(siblings(pages, pages[2]!).map((p) => p.slug)).toEqual(['install', 'upgrade']);
    expect(siblings(pages, pages[0]!).map((p) => p.slug)).toEqual(['intro', 'guides']);
    // Not under itself, nor under anything below it
    expect(possibleParents(pages, pages[1]!).map((p) => p.slug)).toEqual(['intro']);
    expect(possibleParents(pages, pages[3]!).map((p) => p.slug)).toEqual(['intro', 'guides', 'install', 'upgrade']);
  });
});
