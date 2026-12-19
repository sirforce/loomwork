/**
 * Open Graph and X card completeness per page kind (spec 062): each test asserts the full tag set.
 */
import { describe, it, expect } from 'vitest';
import { resolveSeo } from '../../../src/modules/seo/resolve-seo.js';
import type { MetaTag, SeoItem, SiteSettings, TypeSeoConfig } from '../../../src/modules/seo/seo.types.js';

const site: SiteSettings = {
  name: 'Harbor Table',
  base_url: 'https://harbortable.example',
  default_locale: 'en',
  default_og_image: 'https://cdn.example/og-default.jpg',
  twitter_site: '@harbortable',
};

/** Tags as "key=content" lines, in order. */
const tags = (list: MetaTag[]) => list.map((t) => `${t.property ?? t.name}=${t.content}`);

describe('Open Graph: posts', () => {
  const post: SeoItem = {
    kind: 'post',
    slug: 'winter-menu',
    title: 'Our winter menu',
    fields: {},
    body: '<p>Root vegetables, smoked fish and a long table by the fire.</p>',
    summary: 'What we are cooking this winter.',
    featured_image: 'https://cdn.example/winter.jpg',
    featured_image_alt: 'A bowl of chowder by the window',
    published: '2026-12-01T09:00:00.000Z',
    updated: '2026-12-02T10:00:00.000Z',
    author: { name: 'Mara Quill' },
    section: 'Kitchen notes',
    tags: ['Seasonal', 'Seafood'],
  };

  it('has article tags (times, author, section, tags), the image with alt, and a large card', () => {
    const seo = resolveSeo(site, null, post, null, 'en', ['en']);
    expect(tags(seo.meta_tags)).toEqual([
      'description=What we are cooking this winter.',
      'robots=index, follow, max-image-preview:large',
      'og:title=Our winter menu',
      'og:description=What we are cooking this winter.',
      'og:url=https://harbortable.example/blog/winter-menu',
      'og:type=article',
      'og:image=https://cdn.example/winter.jpg',
      'og:image:alt=A bowl of chowder by the window',
      'og:site_name=Harbor Table',
      'og:locale=en',
      'article:published_time=2026-12-01T09:00:00.000Z',
      'article:modified_time=2026-12-02T10:00:00.000Z',
      'article:author=Mara Quill',
      'article:section=Kitchen notes',
      'article:tag=Seasonal',
      'article:tag=Seafood',
      'twitter:card=summary_large_image',
      'twitter:site=@harbortable',
      'twitter:title=Our winter menu',
      'twitter:description=What we are cooking this winter.',
      'twitter:image=https://cdn.example/winter.jpg',
      'twitter:image:alt=A bowl of chowder by the window',
    ]);
  });

  it('falls back to the site image (no alt) and still uses the large card', () => {
    const seo = resolveSeo(site, null, { ...post, featured_image: null, featured_image_alt: null }, null, 'en', ['en']);
    expect(seo.open_graph.image).toBe('https://cdn.example/og-default.jpg');
    expect(seo.twitter.card).toBe('summary_large_image');
    expect(tags(seo.meta_tags).some((t) => t.startsWith('og:image:alt'))).toBe(false);
  });

  it('og:url is the canonical URL, also when the editor set one', () => {
    const seo = resolveSeo(site, null, post, { canonical_url: 'https://elsewhere.example/winter' }, 'en', ['en']);
    expect(seo.open_graph.url).toBe('https://elsewhere.example/winter');
    expect(seo.canonical).toBe('https://elsewhere.example/winter');
  });
});

describe('Open Graph: collection items', () => {
  const destinations: TypeSeoConfig = {
    url_pattern: '/destinations/{fields.slug}',
    title_template: '{fields.name}, {fields.country}: travel guide | {site_name}',
    schema_type: 'TouristDestination',
    description_field: 'fields.summary',
    image_field: 'fields.hero_image',
  };
  const item: SeoItem = {
    kind: 'collection_item',
    slug: 'lofoten',
    id: 4,
    type: 'destinations',
    title: 'Lofoten',
    fields: {
      name: 'Lofoten',
      slug: 'lofoten',
      country: 'Norway',
      summary: 'Granite peaks rising straight out of the sea.',
      hero_image: 'https://cdn.example/lofoten.jpg',
      hero_image_alt: 'Red fishing huts under a granite peak',
    },
  };

  it('takes title, summary and image (with its _alt field) from the item', () => {
    const seo = resolveSeo({ ...site, name: 'Wayfarer Journal' }, destinations, item, null, 'en', ['en']);
    expect(tags(seo.meta_tags)).toEqual([
      'description=Granite peaks rising straight out of the sea.',
      'robots=index, follow, max-image-preview:large',
      'og:title=Lofoten, Norway: travel guide | Wayfarer Journal',
      'og:description=Granite peaks rising straight out of the sea.',
      'og:url=https://harbortable.example/destinations/lofoten',
      'og:type=website',
      'og:image=https://cdn.example/lofoten.jpg',
      'og:image:alt=Red fishing huts under a granite peak',
      'og:site_name=Wayfarer Journal',
      'og:locale=en',
      'twitter:card=summary_large_image',
      'twitter:site=@harbortable',
      'twitter:title=Lofoten, Norway: travel guide | Wayfarer Journal',
      'twitter:description=Granite peaks rising straight out of the sea.',
      'twitter:image=https://cdn.example/lofoten.jpg',
      'twitter:image:alt=Red fishing huts under a granite peak',
    ]);
  });

  it('finds an image without an image_field: hero, featured, then the first gallery image', () => {
    const noField = { ...destinations, image_field: null };
    const gallery = { ...item, fields: { ...item.fields, hero_image: undefined, gallery: ['https://cdn.example/g1.jpg', 'https://cdn.example/g2.jpg'], gallery_alt: ['First', 'Second'] } };
    const seo = resolveSeo(site, noField, gallery, null, 'en', ['en']);
    expect(seo.open_graph.image).toBe('https://cdn.example/g1.jpg');
    expect(seo.open_graph.image_alt).toBe('First');
    const hero = resolveSeo(site, noField, item, null, 'en', ['en']);
    expect(hero.open_graph.image).toBe('https://cdn.example/lofoten.jpg');
  });

  it('reads the first image of a list field', () => {
    const seo = resolveSeo(site, { ...destinations, image_field: 'fields.images' }, { ...item, fields: { ...item.fields, images: ['https://cdn.example/a.jpg', 'https://cdn.example/b.jpg'], image_alt: 'A bike' } }, null, 'en', ['en']);
    expect(seo.open_graph.image).toBe('https://cdn.example/a.jpg');
    expect(seo.open_graph.image_alt).toBe('A bike');
  });
});

describe('Open Graph: products', () => {
  const products: TypeSeoConfig = {
    url_pattern: '/shop/{fields.slug}',
    title_template: '{fields.title} | {site_name}',
    schema_type: 'Product',
    og_type: 'product',
    description_field: 'fields.summary',
    image_field: 'fields.images',
  };
  const product: SeoItem = {
    kind: 'collection_item',
    slug: 'volta-one-deposit',
    id: 1,
    type: 'products',
    title: 'Volta One pre-order deposit',
    fields: {
      title: 'Volta One pre-order deposit',
      slug: 'volta-one-deposit',
      summary: 'Reserve a Volta One with a refundable deposit.',
      images: ['https://cdn.example/ember.webp'],
      image_alt: 'The Volta One electric bike, side on',
      variants: [
        { sku: 'A', price: 15000, currency: 'USD' },
        { sku: 'B', price: 17500, currency: 'USD' },
      ],
    },
  };

  it('is og:type product with the default (first) variant price as a decimal amount', () => {
    const seo = resolveSeo({ ...site, name: 'Volta' }, products, product, null, 'en', ['en']);
    expect(tags(seo.meta_tags)).toEqual([
      'description=Reserve a Volta One with a refundable deposit.',
      'robots=index, follow, max-image-preview:large',
      'og:title=Volta One pre-order deposit | Volta',
      'og:description=Reserve a Volta One with a refundable deposit.',
      'og:url=https://harbortable.example/shop/volta-one-deposit',
      'og:type=product',
      'og:image=https://cdn.example/ember.webp',
      'og:image:alt=The Volta One electric bike, side on',
      'og:site_name=Volta',
      'og:locale=en',
      'product:price:amount=150.00',
      'product:price:currency=USD',
      'twitter:card=summary_large_image',
      'twitter:site=@harbortable',
      'twitter:title=Volta One pre-order deposit | Volta',
      'twitter:description=Reserve a Volta One with a refundable deposit.',
      'twitter:image=https://cdn.example/ember.webp',
      'twitter:image:alt=The Volta One electric bike, side on',
    ]);
  });

  it('prefers a variant marked default, and handles zero-decimal currencies', () => {
    const fields = { ...product.fields, variants: [{ sku: 'A', price: 900, currency: 'JPY' }, { sku: 'B', price: 1200, currency: 'JPY', default: true }] };
    const seo = resolveSeo(site, products, { ...product, fields }, null, 'en', ['en']);
    expect(seo.open_graph.product).toEqual({ price_amount: '1200', price_currency: 'JPY' });
  });

  it('reads a plain price field (decimal) with the currency from the item or the JSON-LD map', () => {
    const fields = { name: 'Yirgacheffe', slug: 'yirgacheffe', price: 18, image: 'https://cdn.example/beans.jpg' };
    const seo = resolveSeo(site, { ...products, json_ld_map: { 'offers.priceCurrency': 'USD' }, image_field: 'fields.image' }, { ...product, fields }, null, 'en', ['en']);
    expect(seo.open_graph.product).toEqual({ price_amount: '18.00', price_currency: 'USD' });
  });

  it('has no price tags without a price', () => {
    const seo = resolveSeo(site, products, { ...product, fields: { title: 'Gift card', slug: 'gift' } }, null, 'en', ['en']);
    expect(seo.open_graph.product ?? null).toBeNull();
    expect(tags(seo.meta_tags).some((t) => t.startsWith('product:'))).toBe(false);
  });
});

describe('Open Graph: events', () => {
  const events: TypeSeoConfig = {
    url_pattern: '/events/{fields.slug}',
    title_template: '{fields.name} | {site_name}',
    schema_type: 'Event',
    description_field: 'fields.summary',
    image_field: 'fields.image',
    json_ld_map: { startDate: 'fields.start_date' },
  };
  const event: SeoItem = {
    kind: 'collection_item',
    slug: 'oyster-night',
    id: 2,
    type: 'events',
    title: 'Oyster night',
    fields: {
      name: 'Oyster night',
      slug: 'oyster-night',
      summary: 'Six oysters, three ways, and a glass of muscadet.',
      start_date: '2027-03-12T19:00:00-05:00',
      image: 'https://cdn.example/oysters.jpg',
      image_alt: 'Oysters on ice',
    },
  };

  it('puts the date in the title and description', () => {
    const seo = resolveSeo(site, events, event, null, 'en', ['en']);
    expect(tags(seo.meta_tags)).toEqual([
      'description=Six oysters, three ways, and a glass of muscadet.',
      'robots=index, follow, max-image-preview:large',
      'og:title=Oyster night, Fri, Mar 12, 2027 | Harbor Table',
      'og:description=Fri, Mar 12, 2027: Six oysters, three ways, and a glass of muscadet.',
      'og:url=https://harbortable.example/events/oyster-night',
      'og:type=website',
      'og:image=https://cdn.example/oysters.jpg',
      'og:image:alt=Oysters on ice',
      'og:site_name=Harbor Table',
      'og:locale=en',
      'twitter:card=summary_large_image',
      'twitter:site=@harbortable',
      'twitter:title=Oyster night, Fri, Mar 12, 2027 | Harbor Table',
      'twitter:description=Fri, Mar 12, 2027: Six oysters, three ways, and a glass of muscadet.',
      'twitter:image=https://cdn.example/oysters.jpg',
      'twitter:image:alt=Oysters on ice',
    ]);
  });

  it('formats the date in the item locale, from the calendar date as written', () => {
    const seo = resolveSeo(site, events, { ...event, fields: { ...event.fields, start_date: '2027-03-12T23:30:00-08:00' } }, null, 'fr', ['fr']);
    expect(seo.open_graph.title).toContain('12 mars 2027');
  });

  it('leaves an editor-written og_title and og_description alone', () => {
    const seo = resolveSeo(site, events, event, { og_title: 'Oysters!', og_description: 'Shuck yeah.' }, 'en', ['en']);
    expect(seo.open_graph.title).toBe('Oysters!');
    expect(seo.open_graph.description).toBe('Shuck yeah.');
  });
});

describe('Open Graph: pages', () => {
  it('has the full website tag set', () => {
    const seo = resolveSeo(site, null, { kind: 'page', slug: 'visit', title: 'Visit us', fields: { summary: 'Find us by the harbour.' } }, { description: 'Find us by the harbour.' }, 'en', ['en']);
    expect(tags(seo.meta_tags)).toEqual([
      'description=Find us by the harbour.',
      'robots=index, follow, max-image-preview:large',
      'og:title=Visit us',
      'og:description=Find us by the harbour.',
      'og:url=https://harbortable.example/visit',
      'og:type=website',
      'og:image=https://cdn.example/og-default.jpg',
      'og:site_name=Harbor Table',
      'og:locale=en',
      'twitter:card=summary_large_image',
      'twitter:site=@harbortable',
      'twitter:title=Visit us',
      'twitter:description=Find us by the harbour.',
      'twitter:image=https://cdn.example/og-default.jpg',
    ]);
  });
});

describe('Open Graph: generated share cards (spec 070)', () => {
  const page: SeoItem = { kind: 'page', slug: 'about', type: 'page', title: 'About us', fields: { title: 'About us' }, published: null, updated: null };
  const type: TypeSeoConfig = { url_pattern: '/{slug}' };
  const card = 'https://media.example/org/share-cards/abc.png';
  const image = (seo: Parameters<typeof resolveSeo>[3], s: SiteSettings = site, item: SeoItem = page, t: TypeSeoConfig = type, c: string | null = card) =>
    resolveSeo(s, t, item, seo, 'en', ['en'], null, c);

  it('uses the card before the site default, with the title as its alt text', () => {
    const r = image({});
    expect(r.open_graph).toMatchObject({ image: card, image_alt: r.title });
    expect(r.twitter).toMatchObject({ image: card, card: 'summary_large_image' });
    expect(tags(r.meta_tags)).toContain(`og:image=${card}`);
    expect(tags(r.meta_tags)).toContain(`twitter:image=${card}`);
  });

  it('keeps an explicit alt text', () => {
    expect(image({ og_image_alt: 'Our team' }).open_graph.image_alt).toBe('Our team');
  });

  it('falls back to the site default without a card', () => {
    expect(image({}, site, page, type, null).open_graph.image).toBe(site.default_og_image);
    expect(image({}, site, page, type, '').open_graph.image).toBe(site.default_og_image);
    expect(resolveSeo(site, type, page, {}, 'en', ['en']).open_graph.image).toBe(site.default_og_image);
  });

  it.each([
    ['a share image', { og_image: 'https://cdn.example/own.jpg' }, page, type, 'https://cdn.example/own.jpg'],
    ['a featured image', {}, { ...page, featured_image: 'https://cdn.example/featured.jpg' }, type, 'https://cdn.example/featured.jpg'],
    ['an image field', {}, { ...page, fields: { title: 'About us', photo: 'https://cdn.example/photo.jpg' } }, { ...type, image_field: 'fields.photo' }, 'https://cdn.example/photo.jpg'],
  ] as const)('the item\'s own image wins: %s', (_name, seo, item, t, expected) => {
    expect(image(seo, site, item as SeoItem, t).open_graph.image).toBe(expected);
  });

  it('never serves a card for a noindex item or site', () => {
    expect(image({ noindex: true }).open_graph.image).toBe(site.default_og_image);
    expect(image({}, { ...site, noindex: true }).open_graph.image).toBe(site.default_og_image);
    expect(image({ noindex: true }, { ...site, default_og_image: null }).open_graph.image).toBeNull();
  });
});
