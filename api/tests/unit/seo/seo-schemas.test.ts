import { describe, it, expect } from 'vitest';
import { seoFieldsSchema, siteSettingsSchema, redirectInputSchema, redirectUpdateSchema, mergeSeo } from '../../../src/modules/seo/seo.schemas.js';

describe('seoFieldsSchema', () => {
  it('accepts a full seo object', () => {
    const r = seoFieldsSchema.safeParse({
      title: 'Cold brew at home',
      description: 'A 12-hour recipe',
      canonical_url: null,
      noindex: false,
      nofollow: false,
      focus_keyword: 'cold brew',
      og_image: 'https://cdn.example/x.jpg',
      og_image_alt: 'Glass',
      twitter_card: 'summary_large_image',
      answer: 'Cold brew is coffee steeped cold.',
      faq: [{ question: 'Q?', answer: 'A.' }],
      howto: { name: 'Make it', total_time: 'PT12H', steps: [{ name: 'Grind', text: 'Grind coarse.', image: null }] },
      schema_type: 'Recipe',
      json_ld_extra: { '@type': 'VideoObject' },
    });
    expect(r.success).toBe(true);
  });

  it('enforces length limits (title 255, description 500)', () => {
    expect(seoFieldsSchema.safeParse({ title: 'x'.repeat(256) }).success).toBe(false);
    expect(seoFieldsSchema.safeParse({ title: 'x'.repeat(255) }).success).toBe(true);
    expect(seoFieldsSchema.safeParse({ description: 'x'.repeat(501) }).success).toBe(false);
    expect(seoFieldsSchema.safeParse({ og_description: 'x'.repeat(501) }).success).toBe(false);
  });

  it('limits the FAQ to 50 entries', () => {
    const faq = Array.from({ length: 51 }, (_, i) => ({ question: `Q${i}`, answer: 'A' }));
    expect(seoFieldsSchema.safeParse({ faq }).success).toBe(false);
    expect(seoFieldsSchema.safeParse({ faq: faq.slice(0, 50) }).success).toBe(true);
  });

  it('requires valid URLs', () => {
    expect(seoFieldsSchema.safeParse({ og_image: 'not a url' }).success).toBe(false);
    expect(seoFieldsSchema.safeParse({ canonical_url: 'ftp//x' }).success).toBe(false);
    expect(seoFieldsSchema.safeParse({ canonical_url: 'https://example.com/a' }).success).toBe(true);
  });

  it('rejects unknown keys and bad twitter cards', () => {
    expect(seoFieldsSchema.safeParse({ nonsense: 1 }).success).toBe(false);
    expect(seoFieldsSchema.safeParse({ twitter_card: 'player' }).success).toBe(false);
  });
});

describe('mergeSeo', () => {
  it('merges, and null clears a key', () => {
    expect(mergeSeo({ title: 'a', description: 'b' }, { description: null, noindex: true })).toEqual({ title: 'a', noindex: true });
  });

  it('keeps the existing value when no update is given', () => {
    expect(mergeSeo({ title: 'a' }, undefined)).toEqual({ title: 'a' });
    expect(mergeSeo(null, undefined)).toBeNull();
  });

  it('returns null for an empty result', () => {
    expect(mergeSeo({ title: 'a' }, { title: null })).toBeNull();
  });
});

describe('siteSettingsSchema', () => {
  it('accepts the documented site settings', () => {
    const r = siteSettingsSchema.safeParse({
      name: 'Ember & Oak Coffee',
      base_url: 'https://emberandoak.example',
      default_locale: 'en',
      title_separator: ' | ',
      default_og_image: 'https://cdn.example/og.jpg',
      twitter_site: '@emberandoak',
      organization: { name: 'Ember & Oak', logo: 'https://cdn.example/logo.png', same_as: ['https://instagram.com/x'], type: 'Organization' },
      noindex: false,
      ai_crawlers: { GPTBot: 'allow', CCBot: 'disallow' },
      llms: { summary: 'We roast coffee.', include_types: ['pages', 'posts'] },
      posts: { url_pattern: '/blog/{slug}' },
    });
    expect(r.success).toBe(true);
  });

  it('rejects a bad base_url and crawler rule', () => {
    expect(siteSettingsSchema.safeParse({ base_url: 'emberandoak' }).success).toBe(false);
    expect(siteSettingsSchema.safeParse({ ai_crawlers: { GPTBot: 'maybe' } }).success).toBe(false);
  });
});

describe('redirectInputSchema', () => {
  it('accepts paths, wildcards and allowed statuses', () => {
    expect(redirectInputSchema.safeParse({ from: '/old', to: '/new' }).data).toMatchObject({ status: 301, is_active: true });
    expect(redirectInputSchema.safeParse({ from: '/blog/*', to: '/journal/*', status: 308 }).success).toBe(true);
    expect(redirectInputSchema.safeParse({ from: '/a/*/b/*', to: '/x/*/y/*', status: 301 }).success).toBe(true);
    expect(redirectInputSchema.safeParse({ from: '/gone', to: '', status: 410 }).success).toBe(true);
  });

  it('refuses more than two wildcards and unsafe destinations', () => {
    expect(redirectInputSchema.safeParse({ from: '/a*b*c*d', to: '/x' }).success).toBe(false);
    expect(redirectInputSchema.safeParse({ from: '/old', to: 'javascript:alert(1)' }).success).toBe(false);
    expect(redirectInputSchema.safeParse({ from: '/old', to: '//evil.example/' }).success).toBe(false);
  });

  it('rejects bad input', () => {
    expect(redirectInputSchema.safeParse({ from: 'old', to: '/new' }).success).toBe(false);
    expect(redirectInputSchema.safeParse({ from: '/old', to: '/new', status: 200 }).success).toBe(false);
    expect(redirectInputSchema.safeParse({ from: '/old', to: '/old' }).success).toBe(false);
    expect(redirectInputSchema.safeParse({ from: '/old', to: '' }).success).toBe(false);
  });
});

describe('redirectUpdateSchema', () => {
  it('applies the same destination checks as create', () => {
    expect(redirectUpdateSchema.safeParse({ to: 'javascript:alert(1)' }).success).toBe(false);
    expect(redirectUpdateSchema.safeParse({ to: '//evil.example/' }).success).toBe(false);
    expect(redirectUpdateSchema.safeParse({ to: 'https://ok.example/x' }).success).toBe(true);
    expect(redirectUpdateSchema.safeParse({ to: '/new' }).success).toBe(true);
    expect(redirectUpdateSchema.safeParse({ from: '/a*b*c*d' }).success).toBe(false);
    expect(redirectUpdateSchema.safeParse({ is_active: false }).success).toBe(true);
  });
});

describe('site robots rules (spec 052)', () => {
  it('accepts path rules and extra lines', () => {
    const r = siteSettingsSchema.safeParse({
      robots: { rules: [{ user_agent: '*', disallow: ['/drafts/', '/search?q=*'] }], extra: 'Crawl-delay: 5' },
    });
    expect(r.success).toBe(true);
    if (r.success) expect(r.data.robots?.rules?.[0]?.allow).toEqual([]);
  });

  it('rejects paths without a leading slash or with spaces, and odd user agents', () => {
    expect(siteSettingsSchema.safeParse({ robots: { rules: [{ user_agent: '*', disallow: ['drafts'] }] } }).success).toBe(false);
    expect(siteSettingsSchema.safeParse({ robots: { rules: [{ user_agent: '*', disallow: ['/a b'] }] } }).success).toBe(false);
    expect(siteSettingsSchema.safeParse({ robots: { rules: [{ user_agent: 'Bad Bot\nDisallow: /', disallow: [] }] } }).success).toBe(false);
  });
});

describe('site navigation (menus chosen by editors)', () => {
  it('accepts main and footer link lists with site paths or https URLs', () => {
    const r = siteSettingsSchema.safeParse({
      navigation: {
        main: [{ label: 'Design', path: '/design' }, { label: 'Pre-order', path: '/pre-order' }],
        footer: [{ label: 'Loomwork', path: 'https://www.loomwork.link' }],
      },
    });
    expect(r.success).toBe(true);
  });

  it('rejects unsafe or malformed links and too many items', () => {
    expect(siteSettingsSchema.safeParse({ navigation: { main: [{ label: 'x', path: 'javascript:alert(1)' }] } }).success).toBe(false);
    expect(siteSettingsSchema.safeParse({ navigation: { main: [{ label: '', path: '/a' }] } }).success).toBe(false);
    expect(siteSettingsSchema.safeParse({ navigation: { main: Array.from({ length: 13 }, (_, i) => ({ label: `L${i}`, path: `/p${i}` })) } }).success).toBe(false);
  });
});

describe('site theme (look and feel chosen in the CMS)', () => {
  const theme = {
    mode: 'light',
    colors: { background: '#F6EFE6', surface: '#FFFFFF', text: '#2B1A12', muted: '#6B5A4E', primary: '#C8551F', accent: '#5E7B5A', border: '#E4D8CA' },
    dark: { background: '#1A120D', text: '#F6EFE6', primary: '#E07A45' },
    fonts: { heading: 'fraunces', body: 'inter' },
    radius: 'soft',
    header: 'centered',
    hero: 'split',
    cards: 'elevated',
    buttons: 'pill',
    density: 'comfortable',
  };

  it('accepts a full theme', () => {
    expect(siteSettingsSchema.safeParse({ theme }).success).toBe(true);
  });

  it('rejects non-hex colours, unknown fonts and unknown variants', () => {
    expect(siteSettingsSchema.safeParse({ theme: { colors: { primary: 'red; background:url(x)' } } }).success).toBe(false);
    expect(siteSettingsSchema.safeParse({ theme: { fonts: { heading: 'Comic Sans' } } }).success).toBe(false);
    expect(siteSettingsSchema.safeParse({ theme: { header: 'sideways' } }).success).toBe(false);
  });
});
