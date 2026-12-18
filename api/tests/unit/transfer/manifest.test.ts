import { describe, it, expect } from 'vitest';
import { canonicalJson, sealPackage, verifyPackage } from '../../../src/modules/transfer/manifest.js';
import type { LoomworkPackage } from '../../../src/modules/transfer/package.types.js';

const png = Buffer.from('fake image bytes').toString('base64');

function base(): LoomworkPackage {
  return {
    format: 'loomwork-package',
    version: 1 as never,
    exported_at: '2026-12-18T15:23:36.873Z',
    source: { name: 'Ember & Oak / Production', slug: 'ember-and-oak-production' },
    scope: { kind: 'full' },
    page_types: [{ slug: 'landing-page', name: 'Landing page', schema: { fields: [] } }],
    collections: [],
    authors: [],
    categories: [{ slug: 'news', name: 'News' }],
    tags: [],
    pages: [{ slug: 'home', page_type: 'landing-page', status: 'published', published_at: null, versions: [{ locale: 'en', title: 'Home', fields: { headline: 'Hello' }, is_draft: false }] }],
    posts: [],
    collection_items: [],
    media: [
      { ref: 'm1', filename: 'hero.png', mime_type: 'image/png', size: 16, width: 1, height: 1, duration: null, metadata: null, url: 'https://media.example/hero.png', data: png },
      { ref: 'm2', filename: 'linked.png', mime_type: 'image/png', size: 9, width: 1, height: 1, duration: null, metadata: null, url: 'https://media.example/linked.png' },
    ],
    redirects: [],
    forms: [],
    site: { name: 'Ember & Oak' } as never,
  };
}

/** What a file goes through: written as JSON, read back, possibly with its keys in another order. */
const roundTrip = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

describe('canonicalJson', () => {
  it('is the same whatever order the keys are in, and keeps array order', () => {
    expect(canonicalJson({ b: 1, a: { d: [3, 1, 2], c: null } })).toBe(canonicalJson({ a: { c: null, d: [3, 1, 2] }, b: 1 }));
    expect(canonicalJson([1, 2])).not.toBe(canonicalJson([2, 1]));
    expect(canonicalJson({ a: undefined, b: 1 })).toBe(canonicalJson({ b: 1 }));
  });
});

describe('sealPackage', () => {
  it('makes a version 2 package with a checksum for every section, every media file and the manifest itself', () => {
    const sealed = sealPackage(base(), { environmentId: 'env_1' });
    expect(sealed.version).toBe(2);
    const m = sealed.manifest!;
    expect(m.source).toMatchObject({ slug: 'ember-and-oak-production', environment_id: 'env_1' });
    expect(Object.keys(m.sections).sort()).toEqual(
      ['authors', 'categories', 'collection_items', 'collections', 'forms', 'media', 'page_types', 'pages', 'posts', 'redirects', 'site', 'tags'].sort()
    );
    expect(m.sections.pages).toMatchObject({ items: 1 });
    expect(m.sections.pages!.sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(m.sections.pages!.bytes).toBeGreaterThan(10);
    // Only files that are in the package have a checksum
    expect(m.media).toEqual([{ ref: 'm1', bytes: 16, sha256: expect.stringMatching(/^[0-9a-f]{64}$/) }]);
    expect(m.package_sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(m.not_included).toContain('audit_log');
  });

  it('leaves the content as it was', () => {
    const sealed = sealPackage(base(), {});
    expect(sealed.pages).toEqual(base().pages);
    expect(sealed.media).toEqual(base().media);
  });
});

describe('verifyPackage', () => {
  it('passes a package as written, and after a round trip through a file', () => {
    const report = verifyPackage(roundTrip(sealPackage(base(), {})));
    expect(report).toMatchObject({ ok: true, verifiable: true, version: 2, manifest_ok: true, damaged: [] });
    expect(report.sections.every((s) => s.status === 'ok')).toBe(true);
    expect(report.media).toEqual({ files: 1, checked: 1, damaged: [] });
  });

  it('names the section whose content changed', () => {
    const pkg = roundTrip(sealPackage(base(), {}));
    pkg.pages[0]!.versions[0]!.fields.headline = 'Tampered';
    const report = verifyPackage(pkg);
    expect(report.ok).toBe(false);
    expect(report.damaged).toEqual(['pages']);
    expect(report.sections.find((s) => s.name === 'pages')).toMatchObject({ status: 'mismatch' });
    expect(report.sections.find((s) => s.name === 'categories')).toMatchObject({ status: 'ok' });
  });

  it('notices a section that was cut off or removed', () => {
    const pkg = roundTrip(sealPackage(base(), {}));
    pkg.page_types = [];
    delete (pkg as Partial<LoomworkPackage>).categories;
    const report = verifyPackage(pkg);
    expect(report.damaged.sort()).toEqual(['categories', 'page_types']);
    expect(report.sections.find((s) => s.name === 'categories')).toMatchObject({ status: 'missing' });
  });

  it('names a media file whose bytes changed, and one that is missing', () => {
    const changed = roundTrip(sealPackage(base(), {}));
    changed.media[0]!.data = Buffer.from('other bytes!!!!!').toString('base64');
    expect(verifyPackage(changed)).toMatchObject({ ok: false, media: { files: 1, checked: 1, damaged: ['hero.png'] } });

    const missing = roundTrip(sealPackage(base(), {}));
    delete missing.media[0]!.data;
    expect(verifyPackage(missing)).toMatchObject({ ok: false, media: { damaged: ['hero.png'] } });
  });

  it('notices a manifest that was edited to match changed content', () => {
    const pkg = roundTrip(sealPackage(base(), {}));
    pkg.pages[0]!.versions[0]!.fields.headline = 'Tampered';
    const resealed = sealPackage({ ...pkg, version: 1 as never, manifest: undefined }, {});
    // Someone recomputes the section checksum but keeps the original manifest checksum
    pkg.manifest!.sections.pages = resealed.manifest!.sections.pages!;
    const report = verifyPackage(pkg);
    expect(report.ok).toBe(false);
    expect(report.manifest_ok).toBe(false);
  });

  it('says a version 1 package has nothing to check against, without calling it damaged', () => {
    const report = verifyPackage(base());
    expect(report).toMatchObject({ ok: true, verifiable: false, version: 1, damaged: [] });
  });

  it('a version 2 package without a manifest is damaged', () => {
    const pkg = roundTrip(sealPackage(base(), {}));
    delete pkg.manifest;
    expect(verifyPackage(pkg)).toMatchObject({ ok: false, verifiable: false, manifest_ok: false });
  });
});
