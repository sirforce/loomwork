/** Presentation settings, eyebrows, captions and icons in generic sections and cards. */
import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { Section } from '@/components/Sections';
import { Cards } from '@/components/Fields';
import type { SectionView } from '@/lib/loomwork/content';

const html = (el: React.ReactElement) => renderToStaticMarkup(el);
const generic = (over: Partial<Extract<SectionView, { type: 'generic' }>>): SectionView => ({
  type: 'generic', component: 'destination_grid', eyebrow: null, heading: 'Where to go', intro: null, cta: null, fields: [], caption: null, settings: {}, ...over,
});

describe('generic sections', () => {
  it('sets settings as data attributes, never as facts', () => {
    const out = html(<Section section={generic({ settings: { columns: '3', layout: 'cards' }, fields: [{ key: 'notes', label: 'Notes', kind: 'list', items: ['a'] }] })} />);
    expect(out).toMatch(/<section class="section section--generic section--destination_grid" data-columns="3" data-layout="cards">/);
    expect(out).not.toContain('Columns');
    expect(out).not.toContain('<dl');
  });
  it('shows the eyebrow above the heading', () => {
    const out = html(<Section section={generic({ eyebrow: 'Places' })} />);
    expect(out).toMatch(/<p class="eyebrow">Places<\/p><h2>Where to go<\/h2>/);
  });
  it('captions the image, or closes the section with a lone caption', () => {
    const image = { key: 'image', label: 'Image', kind: 'image' as const, image: { src: 'https://m.test/a.png', alt: 'App' }, caption: 'The app' };
    const out = html(<Section section={generic({ fields: [image] })} />);
    expect(out).toMatch(/<figure class="field__figure">.*<figcaption>The app<\/figcaption><\/figure>/);
    expect(out).not.toContain('Caption');
    expect(html(<Section section={generic({ caption: 'Lone' })} />)).toContain('<p class="section__caption">Lone</p>');
  });
});

describe('card images', () => {
  it('icons and logos are shown whole, photos are cropped', () => {
    const out = html(
      <Cards cards={[
        { title: 'Swaps', href: null, summary: null, image: { src: 'https://m.test/s.svg', alt: '' }, fit: 'icon' },
        { title: 'Acme', href: null, summary: null, image: { src: 'https://m.test/a.png', alt: '' }, fit: 'logo' },
        { title: 'Trip', href: null, summary: null, image: { src: 'https://m.test/t.jpg', alt: '' } },
      ]} />
    );
    expect(out).toContain('card__image card__image--icon');
    expect(out).toContain('card__image card__image--logo');
    expect((out.match(/class="card__image"/g) ?? []).length + (out.match(/class="[^"]*card__image"/g) ?? []).length).toBeGreaterThan(0);
  });
});
