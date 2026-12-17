/**
 * Structural JSON-LD checks: @context, @type and the properties Google's rich
 * results require for each type we emit.
 */
import { describe, it, expect } from 'vitest';
import { resolveSeo } from '../../../src/modules/seo/resolve-seo.js';
import { validateJsonLd } from '../../../src/modules/seo/json-ld-validate.js';
import type { SeoItem, SiteSettings } from '../../../src/modules/seo/seo.types.js';

const site: SiteSettings = {
  name: 'Ember & Oak', base_url: 'https://e.example', default_og_image: 'https://cdn.example/og.jpg',
  organization: { name: 'Ember & Oak', logo: 'https://cdn.example/logo.png', type: 'CafeOrCoffeeShop', address: { street: '1 Main', locality: 'Portland' } },
  search_url_template: 'https://e.example/search?q={search_term_string}',
};
const post: SeoItem = {
  kind: 'post', slug: 'cold-brew', title: 'Cold brew', fields: {}, body: '<p>Steep it.</p>', summary: 'How to.',
  featured_image: 'https://cdn.example/p.jpg', published: '2026-02-01T00:00:00.000Z', updated: '2026-02-02T00:00:00.000Z',
  author: { name: 'Jane Doe', same_as: ['https://x.com/jane'] },
};

describe('validateJsonLd', () => {
  it('accepts every node resolveSeo emits for a full post', () => {
    const seo = resolveSeo(site, null, post, {
      faq: [{ question: 'How long?', answer: '12 hours.' }],
      howto: { name: 'Make it', total_time: 'PT12H', steps: [{ text: 'Grind.' }, { text: 'Steep.' }] },
    }, 'en', ['en']);
    const types = seo.json_ld.map((n) => n['@type']);
    expect(types).toEqual(['WebSite', 'CafeOrCoffeeShop', 'BreadcrumbList', 'BlogPosting', 'FAQPage', 'HowTo']);
    for (const node of seo.json_ld) expect(validateJsonLd(node), String(node['@type'])).toEqual([]);
  });

  it('puts the FAQ into the main node when the page itself is an FAQPage (one FAQPage node, not two)', () => {
    const page: SeoItem = { kind: 'page', slug: 'faq', title: 'FAQ', fields: {} };
    const seo = resolveSeo(site, { schema_type: 'FAQPage' }, page, { faq: [{ question: 'Decaf?', answer: 'Yes.' }] }, 'en', ['en']);
    const faqs = seo.json_ld.filter((n) => n['@type'] === 'FAQPage');
    expect(faqs).toHaveLength(1);
    expect(faqs[0]).toMatchObject({ name: 'FAQ', mainEntity: [{ '@type': 'Question', name: 'Decaf?' }] });
    expect(validateJsonLd(faqs[0]!)).toEqual([]);
  });

  it('accepts page, product and event nodes', () => {
    for (const schema_type of ['WebPage', 'Product', 'Event', 'Article']) {
      const seo = resolveSeo(site, { schema_type, json_ld_map: { startDate: 'fields.starts', location: 'fields.place' } },
        { kind: 'page', slug: 'x', title: 'X', fields: { starts: '2026-05-01', place: 'Portland' }, published: '2026-01-01T00:00:00.000Z' }, null, 'en', ['en']);
      for (const node of seo.json_ld) expect(validateJsonLd(node), `${schema_type}/${String(node['@type'])}`).toEqual([]);
    }
  });

  it('reports what is missing', () => {
    expect(validateJsonLd({ '@type': 'Thing' })).toContain('missing @context');
    expect(validateJsonLd({ '@context': 'https://schema.org' })).toContain('missing @type');
    expect(validateJsonLd({ '@context': 'https://schema.org', '@type': 'BlogPosting', headline: 'x' })).toEqual(
      expect.arrayContaining(['BlogPosting: missing datePublished', 'BlogPosting: missing author', 'BlogPosting: missing image'])
    );
    expect(validateJsonLd({ '@context': 'https://schema.org', '@type': 'FAQPage', mainEntity: [{ '@type': 'Question', name: 'Q' }] }))
      .toContain('FAQPage: question 1 has no acceptedAnswer.text');
    expect(validateJsonLd({ '@context': 'https://schema.org', '@type': 'HowTo', name: 'x', step: [] })).toContain('HowTo: missing step');
    expect(validateJsonLd({ '@context': 'https://schema.org', '@type': 'Event', name: 'x' })).toEqual(
      expect.arrayContaining(['Event: missing startDate', 'Event: missing location'])
    );
  });
});
