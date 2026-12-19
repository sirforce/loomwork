import { describe, it, expect } from 'vitest';
import {
  resolveSeo,
  itemPath,
  stripHtml,
  truncateAtWord,
  typeConfigFor,
  readPath,
} from '../../../src/modules/seo/resolve-seo.js';
import type { SeoItem, SiteSettings, TypeSeoConfig } from '../../../src/modules/seo/seo.types.js';

const site: SiteSettings = {
  name: 'Ember & Oak Coffee',
  base_url: 'https://emberandoak.example/',
  default_locale: 'en',
  title_separator: ' | ',
  default_og_image: 'https://cdn.example/og-default.jpg',
  twitter_site: '@emberandoak',
  organization: { name: 'Ember & Oak Coffee', logo: 'https://cdn.example/logo.png', same_as: ['https://instagram.com/emberandoak'] },
};

const page = (over: Partial<SeoItem> = {}): SeoItem => ({
  kind: 'page',
  slug: 'cold-brew',
  type: 'guide',
  title: 'Cold brew at home',
  fields: { headline: 'Cold brew', summary: 'A short summary.', hero: 'https://cdn.example/hero.jpg', body: '<p>Steep the coffee for twelve hours.</p>' },
  published: '2026-01-01T00:00:00.000Z',
  updated: '2026-01-02T00:00:00.000Z',
  ...over,
});

const post = (over: Partial<SeoItem> = {}): SeoItem => ({
  kind: 'post',
  slug: 'cold-brew',
  title: 'Cold brew at home',
  fields: {},
  body: '<p>Steep <strong>coarse</strong> coffee for twelve hours in cold water, then strain it twice.</p>',
  summary: 'How to make cold brew.',
  featured_image: 'https://cdn.example/post.jpg',
  featured_image_alt: 'A glass of cold brew',
  published: '2026-02-01T00:00:00.000Z',
  updated: '2026-02-03T00:00:00.000Z',
  author: { name: 'Jane Doe', same_as: ['https://twitter.com/jane'] },
  ...over,
});

const node = (seo: ReturnType<typeof resolveSeo>, type: string) => seo.json_ld.find((n) => n['@type'] === type);

describe('helpers', () => {
  it('strips HTML and decodes entities', () => {
    expect(stripHtml('<p>Tea &amp; <em>coffee</em></p><p>Next</p>')).toBe('Tea & coffee Next');
  });

  it('truncates at a word boundary with an ellipsis', () => {
    const text = 'word '.repeat(50).trim();
    const out = truncateAtWord(text, 160);
    expect(out.length).toBeLessThanOrEqual(160);
    expect(out.endsWith('…')).toBe(true);
    expect(out).not.toMatch(/wor…$/);
    expect(truncateAtWord('short text', 160)).toBe('short text');
  });

  it('reads dotted paths', () => {
    expect(readPath({ fields: { a: { b: 1 } } }, 'fields.a.b')).toBe(1);
    expect(readPath({ fields: {} }, 'fields.missing')).toBeUndefined();
  });

  it('builds paths from patterns with slug, fields and locale', () => {
    expect(itemPath('/{slug}', page(), 'en', 'en')).toBe('/cold-brew');
    expect(itemPath('/menu/{fields.headline}', page({ fields: { headline: 'flat-white' } }), 'en', 'en')).toBe('/menu/flat-white');
    expect(itemPath('/{slug}', page(), 'fr', 'en')).toBe('/fr/cold-brew');
    expect(itemPath('/{locale}/guides/{slug}', page(), 'fr', 'en')).toBe('/fr/guides/cold-brew');
    expect(itemPath('/', page(), 'en', 'en')).toBe('/');
    expect(itemPath('/', page(), 'fr', 'en')).toBe('/fr');
    expect(itemPath('/items/{id}', page({ id: 7 }), 'en', 'en')).toBe('/items/7');
  });

  it('gives built-in type configs and lets posts be overridden in site settings', () => {
    expect(typeConfigFor('page', null, site).url_pattern).toBe('/{slug}');
    expect(typeConfigFor('post', null, site)).toMatchObject({ url_pattern: '/blog/{slug}', schema_type: 'BlogPosting', og_type: 'article' });
    expect(typeConfigFor('post', null, { posts: { url_pattern: '/journal/{slug}' } }).url_pattern).toBe('/journal/{slug}');
    expect(typeConfigFor('collection_item', null, site).url_pattern).toBeUndefined();
    expect(typeConfigFor('page', { url_pattern: '/guides/{slug}' }, site).url_pattern).toBe('/guides/{slug}');
  });
});

describe('resolveSeo: url and canonical', () => {
  it('joins base_url and the url pattern', () => {
    const seo = resolveSeo(site, { url_pattern: '/guides/{slug}' }, page(), null, 'en', ['en']);
    expect(seo.url).toBe('https://emberandoak.example/guides/cold-brew');
    expect(seo.canonical).toBe(seo.url);
  });

  it('prefixes non-default locales', () => {
    const seo = resolveSeo(site, null, page(), null, 'fr', ['en', 'fr']);
    expect(seo.url).toBe('https://emberandoak.example/fr/cold-brew');
  });

  it('an item may be placed by something other than its type: a canonical path and noindex of its own (spec 075)', () => {
    const older = resolveSeo(site, { url_pattern: '/docs/api/1.0/intro' }, page({ canonical_path: '/docs/api/2.0/intro', noindex: true }), null, 'en', ['en']);
    expect(older.url).toMatch(/\/docs\/api\/1\.0\/intro$/);
    expect(older.canonical).toMatch(/\/docs\/api\/2\.0\/intro$/);
    expect(older.robots).toMatch(/^noindex/);
    // The item's own canonical URL still wins, and no path means its own address
    expect(resolveSeo(site, { url_pattern: '/docs/api/1.0/intro' }, page({ canonical_path: '/docs/api/2.0/intro' }), { canonical_url: 'https://other.example/x' }, 'en', ['en']).canonical).toBe('https://other.example/x');
    const latest = resolveSeo(site, { url_pattern: '/docs/api/2.0/intro' }, page({ canonical_path: null }), null, 'en', ['en']);
    expect(latest.canonical).toBe(latest.url);
    expect(latest.robots).toMatch(/^index/);
  });

  it('uses the canonical override', () => {
    const seo = resolveSeo(site, null, page(), { canonical_url: 'https://other.example/x' }, 'en', ['en']);
    expect(seo.canonical).toBe('https://other.example/x');
    expect(seo.url).toBe('https://emberandoak.example/cold-brew');
  });

  it('returns a relative path when no base_url is set', () => {
    const seo = resolveSeo({}, null, page(), null, 'en', ['en']);
    expect(seo.url).toBe('/cold-brew');
  });

  it('has no url for collection items without a url pattern', () => {
    const seo = resolveSeo(site, null, page({ kind: 'collection_item', slug: null, id: 3 }), null, 'en', ['en']);
    expect(seo.url).toBeNull();
    expect(seo.canonical).toBeNull();
  });
});

describe('resolveSeo: title', () => {
  it('prefers seo.title', () => {
    expect(resolveSeo(site, { title_template: '{title} | {site_name}' }, page(), { title: 'Custom' }, 'en', ['en']).title).toBe('Custom');
  });

  it('fills the title template', () => {
    const seo = resolveSeo(site, { title_template: '{title}{separator}{site_name}' }, page(), null, 'en', ['en']);
    expect(seo.title).toBe('Cold brew at home | Ember & Oak Coffee');
    const fromField = resolveSeo(site, { title_template: '{fields.headline} - {site_name}' }, page(), null, 'en', ['en']);
    expect(fromField.title).toBe('Cold brew - Ember & Oak Coffee');
  });

  it('falls back to the item title', () => {
    expect(resolveSeo(site, null, page(), null, 'en', ['en']).title).toBe('Cold brew at home');
  });
});

describe('resolveSeo: description', () => {
  it('prefers seo.description', () => {
    expect(resolveSeo(site, { description_field: 'fields.summary' }, page(), { description: 'Mine' }, 'en', ['en']).description).toBe('Mine');
  });

  it('then the description field', () => {
    expect(resolveSeo(site, { description_field: 'fields.summary' }, page(), null, 'en', ['en']).description).toBe('A short summary.');
  });

  it('then the post summary', () => {
    expect(resolveSeo(site, null, post(), null, 'en', ['en']).description).toBe('How to make cold brew.');
  });

  it('then the answer', () => {
    expect(resolveSeo(site, null, post({ summary: null }), { answer: 'Cold brew is coffee steeped cold.' }, 'en', ['en']).description)
      .toBe('Cold brew is coffee steeped cold.');
  });

  it('then the first 160 characters of the text, HTML stripped, cut at a word', () => {
    const long = `<p>${'Steep the coffee slowly. '.repeat(20)}</p>`;
    const d = resolveSeo(site, null, post({ summary: null, body: long }), null, 'en', ['en']).description!;
    expect(d.startsWith('Steep the coffee slowly.')).toBe(true);
    expect(d.length).toBeLessThanOrEqual(160);
    expect(d).not.toContain('<');
    const fromFields = resolveSeo(site, null, page(), null, 'en', ['en']).description;
    expect(fromFields).toContain('Steep the coffee for twelve hours.');
  });

  it('treats legacy post seo_title / seo_description columns as seo.title / description (handled by caller merge)', () => {
    const seo = resolveSeo(site, null, post(), { title: 'Legacy title', description: 'Legacy description' }, 'en', ['en']);
    expect(seo.title).toBe('Legacy title');
    expect(seo.description).toBe('Legacy description');
  });

  it('is null when nothing provides one', () => {
    expect(resolveSeo(site, null, page({ fields: {} }), null, 'en', ['en']).description).toBeNull();
  });
});

describe('resolveSeo: robots', () => {
  it('indexes by default and always allows large image previews', () => {
    expect(resolveSeo(site, null, page(), null, 'en', ['en']).robots).toBe('index, follow, max-image-preview:large');
  });

  it('honours item noindex / nofollow', () => {
    expect(resolveSeo(site, null, page(), { noindex: true, nofollow: true }, 'en', ['en']).robots).toBe('noindex, nofollow, max-image-preview:large');
  });

  it('honours site-wide noindex', () => {
    expect(resolveSeo({ ...site, noindex: true }, null, page(), null, 'en', ['en']).robots).toBe('noindex, follow, max-image-preview:large');
  });
});

describe('resolveSeo: open graph and twitter', () => {
  it('image falls back og_image -> image_field -> featured image -> site default', () => {
    expect(resolveSeo(site, { image_field: 'fields.hero' }, page(), { og_image: 'https://cdn.example/og.jpg' }, 'en', ['en']).open_graph.image).toBe('https://cdn.example/og.jpg');
    expect(resolveSeo(site, { image_field: 'fields.hero' }, page(), null, 'en', ['en']).open_graph.image).toBe('https://cdn.example/hero.jpg');
    expect(resolveSeo(site, null, post(), null, 'en', ['en']).open_graph.image).toBe('https://cdn.example/post.jpg');
    expect(resolveSeo(site, null, page(), null, 'en', ['en']).open_graph.image).toBe('https://cdn.example/og-default.jpg');
    expect(resolveSeo({}, null, page(), null, 'en', ['en']).open_graph.image).toBeNull();
  });

  it('reads an image field holding a media object', () => {
    const item = page({ fields: { hero: { url: 'https://cdn.example/m.jpg', alt: 'Beans' } } });
    const seo = resolveSeo(site, { image_field: 'fields.hero' }, item, null, 'en', ['en']);
    expect(seo.open_graph.image).toBe('https://cdn.example/m.jpg');
    expect(seo.open_graph.image_alt).toBe('Beans');
  });

  it('fills open graph fields', () => {
    const seo = resolveSeo(site, null, post(), { og_title: 'Share title' }, 'en-US', ['en-US']);
    expect(seo.open_graph).toMatchObject({
      title: 'Share title',
      description: 'How to make cold brew.',
      type: 'article',
      image_alt: 'A glass of cold brew',
      site_name: 'Ember & Oak Coffee',
      locale: 'en_US',
    });
    expect(seo.open_graph.article).toEqual({
      published_time: '2026-02-01T00:00:00.000Z',
      modified_time: '2026-02-03T00:00:00.000Z',
      author: 'Jane Doe',
    });
  });

  it('chooses the twitter card from the image', () => {
    expect(resolveSeo(site, null, page(), null, 'en', ['en']).twitter.card).toBe('summary_large_image');
    expect(resolveSeo({}, null, page(), null, 'en', ['en']).twitter.card).toBe('summary');
    expect(resolveSeo(site, null, page(), { twitter_card: 'summary' }, 'en', ['en']).twitter.card).toBe('summary');
    expect(resolveSeo(site, null, page(), null, 'en', ['en']).twitter.site).toBe('@emberandoak');
  });
});

describe('resolveSeo: alternates', () => {
  it('lists every locale plus x-default', () => {
    const seo = resolveSeo(site, null, page(), null, 'en', ['en', 'fr']);
    expect(seo.alternates).toEqual([
      { hreflang: 'en', href: 'https://emberandoak.example/cold-brew' },
      { hreflang: 'fr', href: 'https://emberandoak.example/fr/cold-brew' },
      { hreflang: 'x-default', href: 'https://emberandoak.example/cold-brew' },
    ]);
  });

  it('is empty without a url', () => {
    expect(resolveSeo(site, null, page({ kind: 'collection_item' }), null, 'en', ['en', 'fr']).alternates).toEqual([]);
  });
});

describe('resolveSeo: JSON-LD', () => {
  it('every node has @context and @type', () => {
    const seo = resolveSeo(site, null, post(), { faq: [{ question: 'Q?', answer: 'A.' }] }, 'en', ['en']);
    for (const n of seo.json_ld) {
      expect(n['@context']).toBe('https://schema.org');
      expect(typeof n['@type']).toBe('string');
    }
  });

  it('includes WebSite and Organization on every item', () => {
    const seo = resolveSeo(site, null, page(), null, 'en', ['en']);
    expect(node(seo, 'WebSite')).toMatchObject({ name: 'Ember & Oak Coffee', url: 'https://emberandoak.example/' });
    expect(node(seo, 'WebSite')!.potentialAction).toBeUndefined();
    expect(node(seo, 'Organization')).toMatchObject({
      name: 'Ember & Oak Coffee',
      logo: 'https://cdn.example/logo.png',
      sameAs: ['https://instagram.com/emberandoak'],
    });
  });

  it('adds a SearchAction when search is enabled', () => {
    const seo = resolveSeo({ ...site, search_url_template: 'https://emberandoak.example/search?q={search_term_string}' }, null, page(), null, 'en', ['en']);
    expect(node(seo, 'WebSite')!.potentialAction).toEqual({
      '@type': 'SearchAction',
      target: { '@type': 'EntryPoint', urlTemplate: 'https://emberandoak.example/search?q={search_term_string}' },
      'query-input': 'required name=search_term_string',
    });
  });

  it('uses the site organization type with local business details', () => {
    const seo = resolveSeo({
      ...site,
      organization: {
        name: 'Ember & Oak', type: 'Restaurant', telephone: '+1 555 0100', price_range: '$$',
        address: { street: '1 Main St', locality: 'Portland', region: 'OR', postal_code: '97201', country: 'US' },
        geo: { latitude: 45.5, longitude: -122.6 },
        opening_hours: ['Mo-Fr 07:00-18:00'],
      },
    }, null, page(), null, 'en', ['en']);
    const org = node(seo, 'Restaurant')!;
    expect(org).toMatchObject({
      telephone: '+1 555 0100',
      priceRange: '$$',
      address: { '@type': 'PostalAddress', streetAddress: '1 Main St', addressLocality: 'Portland', addressRegion: 'OR', postalCode: '97201', addressCountry: 'US' },
      geo: { '@type': 'GeoCoordinates', latitude: 45.5, longitude: -122.6 },
      openingHours: ['Mo-Fr 07:00-18:00'],
    });
  });

  it('builds a BreadcrumbList from the url path', () => {
    const seo = resolveSeo(site, { url_pattern: '/guides/brewing/{slug}' }, page(), null, 'en', ['en']);
    const crumbs = node(seo, 'BreadcrumbList')!.itemListElement as Array<Record<string, unknown>>;
    expect(crumbs.map((c) => [c.position, c.name, c.item])).toEqual([
      [1, 'Home', 'https://emberandoak.example/'],
      [2, 'Guides', 'https://emberandoak.example/guides'],
      [3, 'Brewing', 'https://emberandoak.example/guides/brewing'],
      [4, 'Cold brew at home', 'https://emberandoak.example/guides/brewing/cold-brew'],
    ]);
  });

  it('has no BreadcrumbList for the home page', () => {
    const seo = resolveSeo(site, { url_pattern: '/' }, page(), null, 'en', ['en']);
    expect(node(seo, 'BreadcrumbList')).toBeUndefined();
  });

  it('builds a WebPage main node for pages by default', () => {
    const seo = resolveSeo(site, null, page(), null, 'en', ['en']);
    expect(node(seo, 'WebPage')).toMatchObject({ name: 'Cold brew at home', url: 'https://emberandoak.example/cold-brew', inLanguage: 'en' });
  });

  it('builds BlogPosting with the required article properties', () => {
    const seo = resolveSeo(site, null, post(), null, 'en', ['en']);
    const bp = node(seo, 'BlogPosting')!;
    expect(bp).toMatchObject({
      headline: 'Cold brew at home',
      datePublished: '2026-02-01T00:00:00.000Z',
      dateModified: '2026-02-03T00:00:00.000Z',
      image: ['https://cdn.example/post.jpg'],
      author: { '@type': 'Person', name: 'Jane Doe', sameAs: ['https://twitter.com/jane'] },
      publisher: { '@type': 'Organization', name: 'Ember & Oak Coffee', logo: { '@type': 'ImageObject', url: 'https://cdn.example/logo.png' } },
      mainEntityOfPage: 'https://emberandoak.example/blog/cold-brew',
    });
  });

  it('caps the article headline at 110 characters', () => {
    const seo = resolveSeo(site, null, post({ title: 'x'.repeat(200) }), null, 'en', ['en']);
    expect((node(seo, 'BlogPosting')!.headline as string).length).toBeLessThanOrEqual(110);
  });

  it('lets seo.schema_type override the type schema type', () => {
    const seo = resolveSeo(site, { schema_type: 'Product' }, page(), { schema_type: 'Event' }, 'en', ['en']);
    expect(node(seo, 'Event')).toBeDefined();
    expect(node(seo, 'Product')).toBeUndefined();
  });

  it('maps properties with json_ld_map, paths or literals', () => {
    const type: TypeSeoConfig = {
      schema_type: 'Event',
      json_ld_map: { startDate: 'fields.starts_at', image: 'fields.hero', eventStatus: 'https://schema.org/EventScheduled', missing: 'fields.nope' },
    };
    const seo = resolveSeo(site, type, page({ fields: { starts_at: '2026-05-01T18:00', hero: 'https://cdn.example/e.jpg' } }), null, 'en', ['en']);
    const ev = node(seo, 'Event')!;
    expect(ev.startDate).toBe('2026-05-01T18:00');
    expect(ev.image).toBe('https://cdn.example/e.jpg');
    expect(ev.eventStatus).toBe('https://schema.org/EventScheduled');
    expect('missing' in ev).toBe(false);
  });

  it('has no main node for a collection item without a schema type', () => {
    const seo = resolveSeo(site, null, page({ kind: 'collection_item' }), null, 'en', ['en']);
    expect(seo.json_ld.map((n) => n['@type'])).toEqual(['WebSite', 'Organization']);
  });

  it('emits FAQPage from seo.faq', () => {
    const seo = resolveSeo(site, null, page(), { faq: [{ question: 'How long?', answer: '12 hours.' }] }, 'en', ['en']);
    expect(node(seo, 'FAQPage')).toEqual({
      '@context': 'https://schema.org',
      '@type': 'FAQPage',
      mainEntity: [{ '@type': 'Question', name: 'How long?', acceptedAnswer: { '@type': 'Answer', text: '12 hours.' } }],
    });
  });

  it('skips an empty FAQ', () => {
    expect(node(resolveSeo(site, null, page(), { faq: [] }, 'en', ['en']), 'FAQPage')).toBeUndefined();
  });

  it('emits HowTo from seo.howto', () => {
    const seo = resolveSeo(site, null, page(), {
      howto: { name: 'Make cold brew', total_time: 'PT12H', steps: [{ name: 'Grind', text: 'Grind coarse.' }, { text: 'Steep.', image: 'https://cdn.example/s.jpg' }] },
    }, 'en', ['en']);
    expect(node(seo, 'HowTo')).toEqual({
      '@context': 'https://schema.org',
      '@type': 'HowTo',
      name: 'Make cold brew',
      totalTime: 'PT12H',
      step: [
        { '@type': 'HowToStep', position: 1, name: 'Grind', text: 'Grind coarse.' },
        { '@type': 'HowToStep', position: 2, text: 'Steep.', image: 'https://cdn.example/s.jpg' },
      ],
    });
  });

  it('appends json_ld_extra as given (object or list)', () => {
    const one = resolveSeo(site, null, page(), { json_ld_extra: { '@context': 'https://schema.org', '@type': 'VideoObject', name: 'v' } }, 'en', ['en']);
    expect(one.json_ld.at(-1)).toEqual({ '@context': 'https://schema.org', '@type': 'VideoObject', name: 'v' });
    const many = resolveSeo(site, null, page(), { json_ld_extra: [{ '@type': 'A' }, { '@type': 'B' }] }, 'en', ['en']);
    expect(many.json_ld.slice(-2).map((n) => n['@type'])).toEqual(['A', 'B']);
  });
});

describe('resolveSeo: answer and tags', () => {
  it('exposes the answer but never the focus keyword', () => {
    const seo = resolveSeo(site, null, page(), { answer: 'Cold brew is...', focus_keyword: 'cold brew' }, 'en', ['en']);
    expect(seo.answer).toBe('Cold brew is...');
    expect(JSON.stringify(seo)).not.toContain('focus_keyword');
  });

  it('produces ready-to-render meta and link tags', () => {
    const seo = resolveSeo(site, null, post(), null, 'en', ['en', 'fr']);
    expect(seo.meta_tags).toEqual(expect.arrayContaining([
      { name: 'description', content: 'How to make cold brew.' },
      { name: 'robots', content: 'index, follow, max-image-preview:large' },
      { property: 'og:title', content: 'Cold brew at home' },
      { property: 'og:type', content: 'article' },
      { property: 'og:image', content: 'https://cdn.example/post.jpg' },
      { property: 'og:image:alt', content: 'A glass of cold brew' },
      { property: 'article:published_time', content: '2026-02-01T00:00:00.000Z' },
      { name: 'twitter:card', content: 'summary_large_image' },
      { name: 'twitter:site', content: '@emberandoak' },
    ]));
    expect(seo.meta_tags.every((t) => t.content !== '')).toBe(true);
    expect(seo.link_tags).toEqual([
      { rel: 'canonical', href: 'https://emberandoak.example/blog/cold-brew' },
      { rel: 'alternate', hreflang: 'en', href: 'https://emberandoak.example/blog/cold-brew' },
      { rel: 'alternate', hreflang: 'fr', href: 'https://emberandoak.example/fr/blog/cold-brew' },
      { rel: 'alternate', hreflang: 'x-default', href: 'https://emberandoak.example/blog/cold-brew' },
    ]);
  });
});
