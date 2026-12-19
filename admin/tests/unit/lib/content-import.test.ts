import { describe, it, expect } from 'vitest';
import { fileProblem, fileSize, notes, willImport, type ImportReport } from '../../../src/lib/content-import';

const report = (over: Partial<ImportReport> = {}): ImportReport => ({
  site: { title: 'Harbor Notes', host: 'old.harbor.example' },
  counts: { posts: 3, pages: 1, media: 2, authors: 2, categories: 2, tags: 0 },
  skipped: { comments: 0, trashed: 0, other_types: {}, media_on_other_hosts: 0, media_over_limit: 0, cannot_import: 0 },
  statuses: {},
  with_password: 0,
  authors: [],
  already_imported: 0,
  slug_conflicts: { count: 0, first: [] },
  shortcodes: {},
  captions_converted: 0,
  embeds_removed: 0,
  media: { to_fetch: 2, other_hosts: [] },
  redirects: { to_create: 0, without_a_path: 0, address_in_use: 0, first: [] },
  problems: { count: 0, first: [] },
  ...over,
});

describe('the import report in words', () => {
  it('lists what is in the file, leaving out what there is none of', () => {
    expect(willImport(report())).toEqual(['3 posts', '1 page', '2 media files', '2 authors', '2 categories']);
    expect(willImport(report({ counts: { posts: 1200, pages: 0, media: 0, authors: 1, categories: 1, tags: 1 } }))).toEqual(['1,200 posts', '1 author', '1 category', '1 tag']);
    expect(willImport(report({ counts: { posts: 0, pages: 0, media: 0, authors: 0, categories: 0, tags: 0 } }))).toEqual([]);
  });

  it('says nothing when there is nothing to say', () => {
    expect(notes(report())).toEqual([]);
  });

  it('says what is left out or changed, each with its reason', () => {
    const lines = notes(report({
      already_imported: 5,
      skipped: { comments: 41, trashed: 1, other_types: { 'nav-menu-item': 7, revision: 12 }, media_on_other_hosts: 2, media_over_limit: 0, cannot_import: 1 },
      with_password: 1,
      embeds_removed: 3,
      captions_converted: 1,
      shortcodes: { gallery: 4, video: 1 },
      media: { to_fetch: 2, other_hosts: ['cdn.other.example'] },
      redirects: { to_create: 12, without_a_path: 2, address_in_use: 1, first: [] },
    }));
    expect(lines).toEqual([
      '5 items were imported from this site before and will be updated, not added again.',
      '41 comments will not be imported. Loomwork has no comments.',
      "1 item in the old site's trash will not be imported.",
      'Not content, and left out: 12 × revision, 7 × nav-menu-item.',
      '1 item had a password on the old site and will be a draft here.',
      '2 files on other hosts (cdn.other.example) will not be fetched. Files are fetched only from old.harbor.example.',
      '3 embeds (frames, scripts) will be removed from the text.',
      '1 image caption will become a figure with a caption.',
      'Shortcodes will stay in the text as they are written: [gallery] × 4, [video] × 1.',
      '12 redirects from old addresses will be made.',
      '1 old address is in use here (by other content, or by a redirect someone made) and will be left as it is.',
      '2 items had an old address that cannot be redirected (no path, only "?p=").',
    ]);
  });
});

describe('a file, before it is sent', () => {
  it('must be an .xml file that is not empty and not over 100 MB', () => {
    expect(fileProblem({ name: 'export.xml', size: 9178 })).toBeNull();
    expect(fileProblem({ name: 'EXPORT.XML', size: 100 * 1024 * 1024 })).toBeNull();
    expect(fileProblem({ name: 'export.xml', size: 0 })).toMatch(/empty/);
    expect(fileProblem({ name: 'export.xml', size: 100 * 1024 * 1024 + 1 })).toMatch(/100 MB/);
    expect(fileProblem({ name: 'export.zip', size: 10 })).toMatch(/\.xml/);
    expect(fileProblem({ name: 'export.xml.exe', size: 10 })).toMatch(/\.xml/);
  });

  it('shows a size people read', () => {
    expect(fileSize(9178)).toBe('9 KB');
    expect(fileSize(200)).toBe('1 KB');
    expect(fileSize(12.34 * 1024 * 1024)).toBe('12.3 MB');
  });
});
