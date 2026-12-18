import { describe, it, expect } from 'vitest';
import { textChanges } from '@/lib/showcase/text-changes';

const pkg = (over: { alt?: string; body?: string; title?: string; bio?: string } = {}) => ({
  pages: [{ slug: 'menu', versions: [{ locale: 'en', is_draft: false, title: over.title ?? 'Menu', fields: { hero: 'https://samples.loomwork.local/x/a.jpg', hero_alt: over.alt ?? 'Two crab cakes with an orange slice' }, seo: null }] }],
  posts: [{ slug: 'p', versions: [{ locale: 'en', is_draft: false, title: 'P', body: over.body ?? '<p>Intro</p>\n<p><img src="https://samples.loomwork.local/x/a.jpg" alt="A metal pot on a stove" title="My routine"></p>\n<p>End</p>' }] }],
  collection_items: [{ collection: 'dishes', ref: 3, versions: [{ locale: 'en', is_draft: false, fields: { image_alt: over.alt ?? 'Two crab cakes with an orange slice' } }] }],
  authors: [{ slug: 'jo', bio: over.bio ?? 'Chef and writer' }],
});

describe('textChanges (old package vs new package)', () => {
  it('is empty when nothing changed', () => {
    expect(textChanges(pkg(), pkg())).toEqual([]);
  });

  it('pairs whole short strings, once each', () => {
    expect(textChanges(pkg(), pkg({ alt: 'Two golden crab cakes with remoulade' }))).toEqual([
      { from: 'Two crab cakes with an orange slice', to: 'Two golden crab cakes with remoulade' },
    ]);
  });

  it('narrows long text to the changed attribute value or line', () => {
    const body = '<p>Intro</p>\n<p><img src="https://samples.loomwork.local/x/a.jpg" alt="A moka pot filled with ground coffee" title="My routine"></p>\n<p>End</p>';
    expect(textChanges(pkg(), pkg({ body }))).toEqual([{ from: 'A metal pot on a stove', to: 'A moka pot filled with ground coffee' }]);
  });

  it('splits edits on different lines into separate replacements', () => {
    const two = (x: string, y: string) => `<p><img src="a.jpg" alt="${x}"></p>\n<p>Middle text</p>\n<p><img src="b.jpg" alt="${y}"></p>`;
    const next = pkg({ body: two('A row of three presses', 'A quiet empty platform') });
    const prev = pkg({ body: two('A row of four presses', 'A busy concrete platform') });
    expect(textChanges(prev, next)).toEqual([
      { from: 'A busy concrete platform', to: 'A quiet empty platform' },
      { from: 'A row of four presses', to: 'A row of three presses' },
    ]);
  });

  it('widens a change that is too short to be safe', () => {
    const body = '<p>Intro</p>\n<p><img src="https://samples.loomwork.local/x/a.jpg" alt="A metal pan on a stove" title="My routine"></p>\n<p>End</p>';
    const [c] = textChanges(pkg(), pkg({ body }));
    expect(c).toEqual({ from: 'A metal pot on a stove', to: 'A metal pan on a stove' });
    expect(c!.from.length).toBeGreaterThanOrEqual(8);
  });

  it('covers page titles and author bios, and ignores items only one package has', () => {
    const next = pkg({ title: 'Our menu today', bio: 'Chef, writer and gardener' });
    next.pages.push({ slug: 'new', versions: [{ locale: 'en', is_draft: false, title: 'New page', fields: { hero: '', hero_alt: '' }, seo: null }] });
    expect(textChanges(pkg(), next)).toEqual([
      { from: 'Chef and writer', to: 'Chef, writer and gardener' },
      { from: 'Menu', to: 'Our menu today' },
    ].filter((c) => c.from.length >= 8));
  });
});
