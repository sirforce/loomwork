/**
 * The website's lightbox wiring (src/lib/lightbox-site.ts): which pictures enlarge, the link each one gets (the
 * vector original of a generated graphic when there is one), and the light/dark switch of a themed link.
 */
import { describe, expect, it } from 'vitest';
import { isDiagram, pictureLightbox, syncThemedLinks, themedHref, vectorFor } from '../../src/lib/lightbox-site';
import { IMAGES } from '../../src/lib/images';

const CMS = 'http://127.0.0.1:4403/media';

describe('vectorFor', () => {
  it('maps a generated graphic in the CMS to its SVG original, per theme', () => {
    expect(vectorFor(`${CMS}/diagram-architecture-light.webp`)).toBe('/images/diagrams/architecture-light.svg');
    expect(vectorFor(`${CMS}/diagram-forms-pipeline-dark.webp`)).toBe('/images/diagrams/forms-pipeline-dark.svg');
    expect(vectorFor(`${CMS}/feature-environments-dark.webp`)).toBe('/images/features/environments-dark.svg');
    expect(vectorFor(`${CMS}/how-step-2-model-light.webp`)).toBe('/images/how-it-works/step-2-model-light.svg');
  });
  it('maps the site’s own WebP to its SVG', () => {
    expect(vectorFor('/images/diagrams/architecture-dark.webp')).toBe('/images/diagrams/architecture-dark.svg');
  });
  it('is null for anything else (screenshots, unknown names, query strings kept out)', () => {
    expect(vectorFor(`${CMS}/admin-dashboard-light.jpg`)).toBeNull();
    expect(vectorFor(`${CMS}/diagram-unknown-light.webp`)).toBeNull();
    expect(vectorFor(`${CMS}/demo-dj.png`)).toBeNull();
    expect(vectorFor('')).toBeNull();
  });
  it('every SVG it can return exists in the image list', () => {
    for (const i of IMAGES.filter((x) => x.svg)) expect(vectorFor(i.src)).toBe(i.svg);
  });
});

describe('isDiagram', () => {
  it('recognises diagrams by file name, not illustrations or screenshots', () => {
    expect(isDiagram({ light: `${CMS}/diagram-architecture-light.webp`, dark: null, alt: 'x' })).toBe(true);
    expect(isDiagram({ light: '/images/diagrams/forms-pipeline-light.webp', dark: null, alt: 'x' })).toBe(true);
    expect(isDiagram({ light: `${CMS}/hero-light.webp`, dark: null, alt: 'x' })).toBe(false);
    expect(isDiagram({ light: `${CMS}/feature-starters-light.webp`, dark: null, alt: 'x' })).toBe(false);
    expect(isDiagram(null)).toBe(false);
  });
});

describe('pictureLightbox', () => {
  const diagram = { light: `${CMS}/diagram-architecture-light.webp`, dark: `${CMS}/diagram-architecture-dark.webp`, alt: 'Architecture diagram' };

  it('links a themed graphic to the light SVG, keeps the dark one for the browser, and always opens', () => {
    const a = pictureLightbox(diagram, { caption: 'How it fits together', group: 'g' });
    expect(a.href).toBe('/images/diagrams/architecture-light.svg');
    expect(a['data-lightbox']).toBe('');
    expect(a['data-lightbox-light']).toBe('/images/diagrams/architecture-light.svg');
    expect(a['data-lightbox-dark']).toBe('/images/diagrams/architecture-dark.svg');
    expect(a['data-lightbox-caption']).toBe('How it fits together');
    expect(a['data-lightbox-group']).toBe('g');
    expect(a['aria-label']).toBe('Enlarge image: Architecture diagram');
    expect(a.class).toBe('lw-lightbox-link pic-zoom');
  });
  it('links a screenshot to itself, with no theme switch when there is one variant', () => {
    const a = pictureLightbox({ light: '/images/screenshots/demos/dj/home-desktop.jpg', dark: null, alt: 'DJ home' });
    expect(a.href).toBe('/images/screenshots/demos/dj/home-desktop.jpg');
    expect(a['data-lightbox-dark']).toBeUndefined();
    expect(a['data-lightbox-caption']).toBeUndefined();
  });
  it('labels an image without alt text plainly', () => {
    expect(pictureLightbox({ light: '/a.jpg', dark: null, alt: '' })['aria-label']).toBe('Enlarge image');
  });
});

describe('themedHref and syncThemedLinks', () => {
  it('picks the variant of the theme shown', () => {
    expect(themedHref({ light: '/l.svg', dark: '/d.svg' }, 'dark')).toBe('/d.svg');
    expect(themedHref({ light: '/l.svg', dark: '/d.svg' }, 'light')).toBe('/l.svg');
    expect(themedHref({ light: '/l.svg', dark: null }, 'dark')).toBe('/l.svg');
  });
  it('updates every themed link (and a switched-off link’s stored href) for the theme', () => {
    const links = [
      fakeLink({ 'data-lightbox-light': '/l.svg', 'data-lightbox-dark': '/d.svg', href: '/l.svg' }),
      fakeLink({ 'data-lightbox-light': '/l2.svg', 'data-lightbox-dark': '/d2.svg', 'data-lightbox-href': '/l2.svg', 'data-lightbox-off': '' }),
    ];
    const root = { querySelectorAll: () => links } as unknown as ParentNode;
    syncThemedLinks('dark', root);
    expect(links[0]!.getAttribute('href')).toBe('/d.svg');
    expect(links[1]!.getAttribute('href')).toBeNull();
    expect(links[1]!.getAttribute('data-lightbox-href')).toBe('/d2.svg');
    syncThemedLinks('light', root);
    expect(links[0]!.getAttribute('href')).toBe('/l.svg');
  });
});

function fakeLink(attrs: Record<string, string>) {
  const a = new Map(Object.entries(attrs));
  return {
    getAttribute: (k: string) => a.get(k) ?? null,
    setAttribute: (k: string, v: string) => void a.set(k, v),
    hasAttribute: (k: string) => a.has(k),
  };
}
