/** Presentation settings, eyebrows, captions and icons in generic sections and cards (Astro container API). */
import { experimental_AstroContainer as AstroContainer } from 'astro/container';
import { beforeAll, describe, expect, it } from 'vitest';
import Section from '../../src/components/Section.astro';
import Cards from '../../src/components/Cards.astro';
import type { Card, SectionView } from '@/lib/loomwork/content';

let container: AstroContainer;
beforeAll(async () => {
  container = await AstroContainer.create();
});
const strip = (s: string) => s.replace(/ data-astro-source-(file|loc)="[^"]*"/g, '');
const render = async (s: SectionView) => strip(await container.renderToString(Section, { props: { section: s } }));
const generic = (over: Partial<Extract<SectionView, { type: 'generic' }>>): SectionView => ({
  type: 'generic', component: 'destination_grid', eyebrow: null, heading: 'Where to go', intro: null, cta: null, fields: [], caption: null, settings: {}, ...over,
});

describe('generic sections', () => {
  it('sets settings as data attributes, never as facts', async () => {
    const out = await render(generic({ settings: { columns: '3', layout: 'cards' }, fields: [{ key: 'notes', label: 'Notes', kind: 'list', items: ['a'] }] }));
    expect(out).toMatch(/<section class="section section--generic section--destination_grid" data-columns="3" data-layout="cards"/);
    expect(out).not.toContain('Columns');
    expect(out).not.toContain('<dl');
  });
  it('shows the eyebrow above the heading', async () => {
    expect(await render(generic({ eyebrow: 'Places' }))).toMatch(/<p class="eyebrow">Places<\/p>\s*<h2>Where to go<\/h2>/);
  });
  it('captions the image, or closes the section with a lone caption', async () => {
    const image = { key: 'image', label: 'Image', kind: 'image' as const, image: { src: 'https://m.test/a.png', alt: 'App' }, caption: 'The app' };
    const out = await render(generic({ fields: [image] }));
    expect(out).toMatch(/<figure class="field__figure">[\s\S]*<figcaption>The app<\/figcaption>\s*<\/figure>/);
    expect(await render(generic({ caption: 'Lone' }))).toContain('<p class="section__caption">Lone</p>');
  });
});

describe('card images', () => {
  it('icons and logos are shown whole, photos are cropped', async () => {
    const cards: Card[] = [
      { title: 'Swaps', href: null, summary: null, image: { src: 'https://m.test/s.svg', alt: '' }, fit: 'icon' },
      { title: 'Acme', href: null, summary: null, image: { src: 'https://m.test/a.png', alt: '' }, fit: 'logo' },
    ];
    const out = strip(await container.renderToString(Cards, { props: { cards } }));
    expect(out).toContain('card__image card__image--icon');
    expect(out).toContain('card__image card__image--logo');
  });
});

describe('shop container', () => {
  it('the shop element is a block, so the page container pads and centres it like every other page', async () => {
    const { readFileSync } = await import('node:fs');
    const { resolve } = await import('node:path');
    const Shop = (await import('../../src/components/Shop.astro')).default;
    const out = strip(await container.renderToString(Shop, { props: { html: '<p>x</p>', kind: 'list' } }));
    expect(out).toMatch(/<lw-shop class="container shop-view"/);
    // Custom elements are inline by default: an inline .container ignores max-width and side padding.
    const css = readFileSync(resolve(__dirname, '../../src/styles/globals.css'), 'utf8');
    expect(css).toMatch(/lw-shop,\s*lw-form\s*\{\s*display: block;/);
  });
});
