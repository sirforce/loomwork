import { describe, it, expect } from 'vitest';
import { headTags, renderHeadTags, type SeoBlock } from '../src/index.js';

const seo: SeoBlock = {
  title: 'Cold brew at home | Ember & Oak',
  description: 'A 12-hour recipe for smooth cold brew.',
  canonical: 'https://emberandoak.example/blog/cold-brew',
  robots: 'index,follow,max-image-preview:large',
  open_graph: {
    title: 'Cold brew at home',
    description: 'A 12-hour recipe.',
    url: 'https://emberandoak.example/blog/cold-brew',
    type: 'article',
    image: 'https://cdn.example/cold-brew.jpg',
    image_alt: 'A glass of cold brew',
    site_name: 'Ember & Oak',
    locale: 'en',
  },
  twitter: { card: 'summary_large_image', site: '@emberandoak', title: 'Cold brew', description: 'Recipe', image: 'https://cdn.example/cold-brew.jpg', image_alt: 'A glass of cold brew' },
  alternates: [
    { hreflang: 'en', href: 'https://emberandoak.example/blog/cold-brew' },
    { hreflang: 'fr', href: 'https://emberandoak.example/fr/blog/cold-brew' },
  ],
  json_ld: [{ '@context': 'https://schema.org', '@type': 'BlogPosting', headline: 'Cold brew </script><script>alert(1)</script>' }],
};

describe('headTags', () => {
  it('produces title, meta, link and JSON-LD tags', () => {
    const tags = headTags(seo);
    expect(tags[0]).toEqual({ tag: 'title', children: 'Cold brew at home | Ember & Oak' });
    expect(tags).toContainEqual({ tag: 'meta', attrs: { name: 'description', content: 'A 12-hour recipe for smooth cold brew.' } });
    expect(tags).toContainEqual({ tag: 'link', attrs: { rel: 'canonical', href: 'https://emberandoak.example/blog/cold-brew' } });
    expect(tags).toContainEqual({ tag: 'meta', attrs: { property: 'og:image', content: 'https://cdn.example/cold-brew.jpg' } });
    expect(tags).toContainEqual({ tag: 'meta', attrs: { name: 'twitter:card', content: 'summary_large_image' } });
    expect(tags).toContainEqual({ tag: 'meta', attrs: { name: 'twitter:image:alt', content: 'A glass of cold brew' } });
    expect(tags).toContainEqual({ tag: 'link', attrs: { rel: 'alternate', hreflang: 'fr', href: 'https://emberandoak.example/fr/blog/cold-brew' } });
    expect(tags.filter((t) => t.tag === 'script')).toHaveLength(1);
  });

  it('builds article and product tags from the structured fields (spec 062)', () => {
    const article = headTags({
      ...seo,
      open_graph: { ...seo.open_graph, article: { published_time: '2026-12-01T00:00:00Z', author: 'Jane', section: 'Guides', tags: ['Coffee', 'Cold'] } },
    });
    const props = article.filter((t) => t.tag === 'meta').map((t) => (t as { attrs: Record<string, string> }).attrs);
    expect(props).toContainEqual({ property: 'article:section', content: 'Guides' });
    expect(props.filter((a) => a.property === 'article:tag').map((a) => a.content)).toEqual(['Coffee', 'Cold']);
    const product = headTags({ ...seo, open_graph: { ...seo.open_graph, type: 'product', product: { price_amount: '18.00', price_currency: 'USD' } } });
    expect(product).toContainEqual({ tag: 'meta', attrs: { property: 'product:price:amount', content: '18.00' } });
    expect(product).toContainEqual({ tag: 'meta', attrs: { property: 'product:price:currency', content: 'USD' } });
  });

  it('skips empty values', () => {
    const tags = headTags({ title: 'Only a title' } as SeoBlock);
    expect(tags).toEqual([{ tag: 'title', children: 'Only a title' }]);
  });
});

describe('renderHeadTags', () => {
  it('escapes attribute and text content', () => {
    const html = renderHeadTags({ title: 'A & B <c>', description: 'say "hi"' } as SeoBlock);
    expect(html).toContain('<title>A &amp; B &lt;c&gt;</title>');
    expect(html).toContain('content="say &quot;hi&quot;"');
  });

  it('cannot break out of the JSON-LD script', () => {
    const html = renderHeadTags(seo);
    expect(html).not.toContain('</script><script>alert(1)');
    expect(html).toContain('\\u003c/script\\u003e');
    // Still valid JSON once parsed
    const json = html.match(/<script type="application\/ld\+json">(.*?)<\/script>/s)![1]!;
    expect(JSON.parse(json)).toMatchObject({ '@type': 'BlogPosting' });
  });
});

describe('headTags with the API-rendered tag lists', () => {
  it("uses the API's meta_tags and link_tags (they include article:* and twitter:image:alt)", () => {
    const tags = headTags({
      title: 'Cold brew',
      meta_tags: [
        { name: 'description', content: 'Recipe' },
        { property: 'article:published_time', content: '2026-01-01T00:00:00.000Z' },
        { name: 'twitter:image:alt', content: 'A glass' },
      ],
      link_tags: [
        { rel: 'canonical', href: 'https://x.example/blog/cold-brew' },
        { rel: 'alternate', hreflang: 'fr', href: 'https://x.example/fr/blog/cold-brew' },
      ],
      json_ld: [{ '@context': 'https://schema.org', '@type': 'BlogPosting' }],
    } as SeoBlock);

    expect(tags).toEqual([
      { tag: 'title', children: 'Cold brew' },
      { tag: 'meta', attrs: { name: 'description', content: 'Recipe' } },
      { tag: 'meta', attrs: { property: 'article:published_time', content: '2026-01-01T00:00:00.000Z' } },
      { tag: 'meta', attrs: { name: 'twitter:image:alt', content: 'A glass' } },
      { tag: 'link', attrs: { rel: 'canonical', href: 'https://x.example/blog/cold-brew' } },
      { tag: 'link', attrs: { rel: 'alternate', hreflang: 'fr', href: 'https://x.example/fr/blog/cold-brew' } },
      { tag: 'script', attrs: { type: 'application/ld+json' }, children: '{"@context":"https://schema.org","@type":"BlogPosting"}' },
    ]);
  });
});
