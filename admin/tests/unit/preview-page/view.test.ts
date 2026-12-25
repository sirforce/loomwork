/** What the public preview page shows of an item: text and structure, never stored markup or addresses (spec 083, step 3) */
import { describe, it, expect } from 'vitest';
import { contentOf, NOT_SHOWN, pictureAddress, sectionsOf, treeOf } from '../../../src/lib/preview-page/view';
import { mediaBases } from '../../../src/lib/preview-page/paths';
import type { PreviewContent } from '../../../src/lib/preview-page/api';

const env = { AZURE_STORAGE_PUBLIC_URL: 'https://media.example.test/files', CMS_API_URL: 'http://api:3800' };
const content = (over: Partial<PreviewContent>): PreviewContent => ({
  content_type: 'page', version_number: 3, locale: 'en', title: 'Launch', status: 'draft', fields: {}, last_modified: '2027-01-01T10:00:00.000Z',
  preview: { title: null, message: null, expires_at: null, pinned: false }, model: { fields: [], components: {} }, ...over,
});

describe('pictureAddress', () => {
  const bases = mediaBases(env);
  it('knows the media storage by its address and folder, and not the API', () => {
    expect(bases).toEqual(['https://media.example.test/files/']);
    expect(mediaBases({ S3_PUBLIC_URL: 'https://cdn.example.test/', AZURE_STORAGE_PUBLIC_URL: 'not a url' })).toEqual(['https://cdn.example.test/']);
    expect(mediaBases({ S3_PUBLIC_URL: 'ftp://cdn.example.test/x' })).toEqual([]);
    expect(mediaBases({})).toEqual([]);
  });

  it('loads a picture only from under this installation\'s media address', () => {
    expect(pictureAddress('https://media.example.test/files/a.png', bases)).toBe('https://media.example.test/files/a.png');
    for (const other of [
      // The same host, another folder: somebody else's files on shared storage
      'https://media.example.test/other/a.png', 'https://media.example.test/filesystem/a.png', 'https://media.example.test/files/../other/a.png',
      'http://api:3800/media/a.png', 'https://tracker.example/pixel.png', 'https://media.example.test.evil.example/files/a.png', 'https://media.example.test:8443/files/a.png', 'http://media.example.test/files/a.png',
      'https://user:pw@media.example.test/files/a.png', '/uploads/a.png', '//media.example.test/files/a.png', 'javascript:alert(1)//.png', 'data:image/png;base64,AAAA', 'a.png', '', undefined,
    ]) expect(pictureAddress(other, bases), String(other)).toBeUndefined();
  });
});

describe('contentOf', () => {
  it('names fields by their labels, in the order of the content model, and lists what is empty apart', () => {
    const { sections, empty } = contentOf(content({
      model: { fields: [{ key: 'headline', name: 'Headline', type: 'short_text' }, { key: 'tone', name: 'Tone', type: 'dropdown', options: [{ label: 'Warm', value: 'warm' }] }, { key: 'intro', name: 'Intro', type: 'long_text' }, { key: 'live', name: 'Live', type: 'boolean' }, { key: 'gallery', name: 'Gallery', type: 'media', multiple: true }], components: {} },
      fields: { live: true, tone: 'warm', intro: '', headline: 'Hello', extra_note: 'Not in the model' },
    }), env);
    expect(sections.map((s) => [s.label, s.lines.map((l) => l.text)])).toEqual([['Headline', ['Hello']], ['Tone', ['Warm']], ['Live', ['Yes']], ['Extra note', ['Not in the model']]]);
    expect(empty).toEqual(['Intro', 'Gallery']);
    expect(sections.every((s) => s.tree === null)).toBe(true);
  });

  it('turns stored markup into lines of text, says where a link leads, and keeps headings', () => {
    const [body] = sectionsOf(content({
      model: { fields: [{ key: 'body', name: 'Body', type: 'wysiwyg' }], components: {} },
      fields: { body: '<h2>Terms</h2><p>First <a href="https://tracker.example/x?who=1" onclick="steal()">link</a></p><script>alert(1)</script><p>Second<img src="https://tracker.example/p.png" alt="A chart" onerror="x()"></p><iframe src="https://evil.example"></iframe>' },
    }), env);
    const text = JSON.stringify(body);
    for (const never of ['<', 'onclick', 'onerror', 'script>', 'iframe', 'https://']) expect(text).not.toContain(never);
    expect(body!.lines.every((l) => l.picture === undefined)).toBe(true);
    expect(body!.lines.map((l) => [l.text, l.heading === true])).toEqual([
      ['Terms', true],
      ['First link (→ tracker.example/x?who=1)', false],
      ['Second', false],
      [`Picture: A chart (p.png) ${NOT_SHOWN}`, false],
    ]);
  });

  it('shows a picture from the media storage under what it is, and says of any other that it is not shown', () => {
    const [gallery] = sectionsOf(content({
      model: { fields: [{ key: 'gallery', name: 'Gallery', type: 'media', multiple: true }], components: {} },
      fields: { gallery: [{ url: 'https://media.example.test/files/hero.png', alt: 'The harbour at dawn' }, 'https://media.example.test/files/plain.png', 'https://tracker.example/who-opened.png', { url: 'https://tracker.example/b.png', alt: 'Boots' }, '/local.png'] },
    }), env);
    expect(gallery!.lines.map((l) => [l.text, l.picture])).toEqual([
      ['The harbour at dawn', { src: 'https://media.example.test/files/hero.png', caption: 'The harbour at dawn' }],
      ['Picture', { src: 'https://media.example.test/files/plain.png', caption: 'Picture' }],
      [`who-opened.png ${NOT_SHOWN}`, undefined],
      [`Boots (b.png) ${NOT_SHOWN}`, undefined],
      [`local.png ${NOT_SHOWN}`, undefined],
    ]);
    // No line carries an address to link to
    expect(JSON.stringify(gallery!.lines.filter((l) => !l.picture))).not.toContain('http');
  });

  it('shows rows and sections as a tree: what belongs to a row is under its heading', () => {
    const [stops, parts] = sectionsOf(content({
      model: {
        fields: [{ key: 'stops', name: 'Stops', type: 'repeater', fields: [{ key: 'name', name: 'Name', type: 'short_text' }, { key: 'note', name: 'Note', type: 'short_text' }] }, { key: 'parts', name: 'Parts', type: 'component_picker', components: ['hero'] }],
        components: { hero: { name: 'Hero', fields: [{ key: 'heading', name: 'Heading', type: 'short_text' }] } },
      },
      fields: { stops: [{ name: 'Summit', note: 'Windy' }, { name: 'Hut', note: 'Tea' }], parts: [{ type: 'hero', fields: { heading: 'Welcome' } }] },
    }), env);
    expect(stops!.tree!.map((n) => [n.text, n.heading, n.children.map((c) => `${c.label}|${c.text}`)])).toEqual([
      ['Stop 1: Summit', true, ['Name|Summit', 'Note|Windy']],
      ['Stop 2: Hut', true, ['Name|Hut', 'Note|Tea']],
    ]);
    expect(parts!.tree!.map((n) => [n.text, n.children.map((c) => `${c.label}|${c.text}`)])).toEqual([['Section 1: Hero', ['Heading|Welcome']]]);
  });

  it('does not name what a reference points at: the reader is outside the team', () => {
    const sections = sectionsOf(content({
      model: { fields: [{ key: 'more', name: 'Read more', type: 'reference', reference_type: 'page', page_type: 'walk', multiple: true }, { key: 'who', name: 'Author', type: 'reference', reference_type: 'collection', collection_key: 'authors' }], components: {} },
      fields: { more: ['walk/secret-coast-path', 'walk/unannounced-route'], who: 7 },
    }), env);
    expect(sections.map((s) => s.lines.map((l) => l.text))).toEqual([['A linked page', 'A linked page'], ['A linked item']]);
    expect(JSON.stringify(sections)).not.toMatch(/secret|unannounced|authors|7/);
  });

  it('shows a post by its fixed fields, without repeating the title', () => {
    const { sections, empty } = contentOf(content({ content_type: 'post', model: null, title: 'Hello', fields: { title: 'Hello', body: '<p>Text</p>', summary: 'Short', featured_image: null, meta_description: 'For search' } }), env);
    expect(sections.map((s) => s.label)).toEqual(['Summary', 'Body', 'Meta description']);
    expect(empty).toEqual(['Featured image', 'Featured image alt text', 'SEO title']);
  });

  it('survives a content model that is missing or odd', () => {
    expect(sectionsOf(content({ model: null, fields: { a: 1 } }), env).map((s) => s.label)).toEqual(['A']);
    expect(contentOf(content({ fields: {} }), env)).toEqual({ sections: [], empty: [] });
  });
});

describe('treeOf', () => {
  it('puts each line under the nearest line before it that is less far in', () => {
    const tree = treeOf([{ depth: 0, text: 'a' }, { depth: 1, text: 'b' }, { depth: 2, text: 'c' }, { depth: 1, text: 'd' }, { depth: 0, text: 'e' }]);
    expect(JSON.stringify(tree.map((n) => [n.text, n.children.map((c) => [c.text, c.children.map((g) => g.text)])]))).toBe(JSON.stringify([['a', [['b', ['c']], ['d', []]]], ['e', []]]));
  });
});
