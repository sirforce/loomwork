import { describe, it, expect } from 'vitest';
import {
  htmlToMarkdown,
  itemToMarkdown,
  buildRobotsTxt,
  buildLlmsTxt,
  buildLlmsFullTxt,
  buildSitemapIndex,
  buildSitemap,
  matchRedirect,
} from '../../../src/modules/seo/seo.output.js';

describe('htmlToMarkdown', () => {
  it('converts common elements', () => {
    const html = [
      '<h1>Title</h1>',
      '<h2>Sub &amp; more</h2>',
      '<p>Some <strong>bold</strong>, <em>italic</em> and <a href="https://x.example/a">a link</a>.<br>Next line</p>',
      '<ul><li>One</li><li>Two</li></ul>',
      '<ol><li>First</li><li>Second</li></ol>',
      '<blockquote><p>Quoted</p></blockquote>',
      '<pre><code>const a = 1;</code></pre>',
      '<p>Inline <code>x</code></p>',
      '<img src="https://cdn.example/i.jpg" alt="Beans">',
      '<hr>',
      '<script>alert(1)</script><div>Plain div</div>',
    ].join('');
    expect(htmlToMarkdown(html)).toBe(
      [
        '# Title',
        '## Sub & more',
        'Some **bold**, *italic* and [a link](https://x.example/a).  \nNext line',
        '- One\n- Two',
        '1. First\n2. Second',
        '> Quoted',
        '```\nconst a = 1;\n```',
        'Inline `x`',
        '![Beans](https://cdn.example/i.jpg)',
        '---',
        'Plain div',
      ].join('\n\n')
    );
  });

  it('passes plain text through', () => {
    expect(htmlToMarkdown('Just text')).toBe('Just text');
  });
});

describe('itemToMarkdown', () => {
  it('renders a title, url, description, body and FAQ', () => {
    const md = itemToMarkdown({
      title: 'Cold brew',
      url: 'https://e.example/blog/cold-brew',
      description: 'How to.',
      body: '<p>Steep it.</p>',
      fields: {},
      faq: [{ question: 'How long?', answer: '12 hours.' }],
    });
    expect(md).toBe('# Cold brew\n\nURL: https://e.example/blog/cold-brew\n\n> How to.\n\nSteep it.\n\n## FAQ\n\n### How long?\n\n12 hours.\n');
  });

  it('renders page fields in order, skipping urls and references', () => {
    const md = itemToMarkdown({
      title: 'About',
      url: null,
      description: null,
      fields: { title: 'About', headline: 'We roast', hero: 'https://cdn.example/x.jpg', body: '<p>Since 2010.</p>', ref: '/v2/pages/x/y/', items: [{ text: 'A' }] },
    });
    expect(md).toBe('# About\n\nWe roast\n\nSince 2010.\n\nA\n');
  });
});

describe('buildRobotsTxt', () => {
  it('blocks everything when the site is noindex', () => {
    expect(buildRobotsTxt({ noindex: true, base_url: 'https://e.example' })).toBe('User-agent: *\nDisallow: /\n');
  });

  it('allows all, applies crawler rules and links the sitemap', () => {
    expect(buildRobotsTxt({ base_url: 'https://e.example/', ai_crawlers: { GPTBot: 'allow', CCBot: 'disallow' } })).toBe(
      'User-agent: *\nAllow: /\n\nUser-agent: CCBot\nDisallow: /\n\nUser-agent: GPTBot\nAllow: /\n\nSitemap: https://e.example/sitemap.xml\n'
    );
  });

  it('omits the sitemap without a base url', () => {
    expect(buildRobotsTxt({})).toBe('User-agent: *\nAllow: /\n');
  });

  it('adds path rules, merging them into the matching user-agent group', () => {
    const out = buildRobotsTxt({
      base_url: 'https://e.example',
      ai_crawlers: { GPTBot: 'allow' },
      robots: {
        rules: [
          { user_agent: '*', allow: ['/search/help'], disallow: ['/search', '/drafts/'] },
          { user_agent: 'GPTBot', allow: [], disallow: ['/members/'] },
          { user_agent: 'Bingbot', allow: [], disallow: ['/beta/'] },
        ],
      },
    });
    expect(out).toBe(
      'User-agent: *\nAllow: /\nAllow: /search/help\nDisallow: /search\nDisallow: /drafts/\n\n' +
        'User-agent: GPTBot\nAllow: /\nDisallow: /members/\n\n' +
        'User-agent: Bingbot\nDisallow: /beta/\n\n' +
        'Sitemap: https://e.example/sitemap.xml\n'
    );
  });

  it('appends extra lines before the sitemap, without control characters', () => {
    const out = buildRobotsTxt({ base_url: 'https://e.example', robots: { extra: 'Crawl-delay: 5\u0007\r\nHost: e.example' } });
    expect(out).toBe('User-agent: *\nAllow: /\n\nCrawl-delay: 5\nHost: e.example\n\nSitemap: https://e.example/sitemap.xml\n');
  });

  it('noindex still wins over rules', () => {
    expect(buildRobotsTxt({ noindex: true, robots: { rules: [{ user_agent: '*', allow: ['/'], disallow: [] }] } })).toBe('User-agent: *\nDisallow: /\n');
  });
});

describe('llms.txt', () => {
  const sections = [
    { title: 'Pages', entries: [{ title: 'About', url: 'https://e.example/about', description: 'Who we are' }] },
    { title: 'Posts', entries: [{ title: 'Cold brew', url: 'https://e.example/blog/cold-brew', description: null }] },
    { title: 'Empty', entries: [] },
  ];

  it('lists a summary and links', () => {
    expect(buildLlmsTxt({ name: 'Ember & Oak', llms: { summary: 'We roast coffee.' } }, sections)).toBe(
      '# Ember & Oak\n\n> We roast coffee.\n\n## Pages\n\n- [About](https://e.example/about): Who we are\n\n## Posts\n\n- [Cold brew](https://e.example/blog/cold-brew)\n'
    );
  });

  it('joins the full corpus', () => {
    expect(buildLlmsFullTxt({ name: 'E' }, ['# A\n', '# B\n'])).toBe('# E\n\n# A\n\n---\n\n# B\n');
  });
});

describe('sitemaps', () => {
  it('builds an index', () => {
    const xml = buildSitemapIndex([{ loc: 'https://e.example/sitemaps/pages.xml', lastmod: '2026-01-01T00:00:00.000Z' }]);
    expect(xml).toContain('<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">');
    expect(xml).toContain('<sitemap><loc>https://e.example/sitemaps/pages.xml</loc><lastmod>2026-01-01T00:00:00.000Z</lastmod></sitemap>');
  });

  it('builds a urlset with alternates and images, escaping XML', () => {
    const xml = buildSitemap([
      {
        loc: 'https://e.example/a?x=1&y=2',
        lastmod: '2026-01-01T00:00:00.000Z',
        changefreq: 'weekly',
        priority: 0.7,
        alternates: [{ hreflang: 'fr', href: 'https://e.example/fr/a' }],
        images: [{ loc: 'https://cdn.example/i.jpg', title: 'A & B' }],
      },
    ]);
    expect(xml).toContain('xmlns:xhtml="http://www.w3.org/1999/xhtml"');
    expect(xml).toContain('xmlns:image="http://www.google.com/schemas/sitemap-image/1.1"');
    expect(xml).toContain('<loc>https://e.example/a?x=1&amp;y=2</loc>');
    expect(xml).toContain('<changefreq>weekly</changefreq><priority>0.7</priority>');
    expect(xml).toContain('<xhtml:link rel="alternate" hreflang="fr" href="https://e.example/fr/a"/>');
    expect(xml).toContain('<image:image><image:loc>https://cdn.example/i.jpg</image:loc><image:title>A &amp; B</image:title></image:image>');
  });

  it('adds video entries with the video namespace (spec 063), and stays well-formed XML', () => {
    const xml = buildSitemap([
      {
        loc: 'https://e.example/work/barn',
        images: [{ loc: 'https://cdn.example/still.jpg' }],
        videos: [
          {
            thumbnail_loc: 'https://cdn.example/still.jpg',
            title: 'A barn wedding',
            description: 'String lights <and> a full floor',
            content_loc: 'https://cdn.example/clip.mp4?v=1&q=2',
            duration: 8.4,
            publication_date: '2026-11-02T08:00:00.000Z',
          },
        ],
      },
    ]);
    expect(xml).toContain('xmlns:video="http://www.google.com/schemas/sitemap-video/1.1"');
    expect(xml).toContain(
      '<video:video><video:thumbnail_loc>https://cdn.example/still.jpg</video:thumbnail_loc><video:title>A barn wedding</video:title>' +
        '<video:description>String lights &lt;and&gt; a full floor</video:description>' +
        '<video:content_loc>https://cdn.example/clip.mp4?v=1&amp;q=2</video:content_loc><video:duration>8</video:duration>' +
        '<video:publication_date>2026-11-02T08:00:00.000Z</video:publication_date></video:video>'
    );
    // Well-formed: every element closes, and the only prefixes used are declared
    const opened = [...xml.matchAll(/<([a-z:]+)[ >]/g)].map((m) => m[1]);
    const closed = [...xml.matchAll(/<\/([a-z:]+)>/g)].map((m) => m[1]);
    expect(opened.filter((t) => t !== 'xhtml:link').sort()).toEqual(closed.sort());
    for (const prefix of new Set(opened.filter((t) => t!.includes(':')).map((t) => t!.split(':')[0]))) expect(xml).toContain(`xmlns:${prefix}=`);
  });
});

describe('matchRedirect', () => {
  const redirects = [
    { id: '1', from: '/old', to: '/new', status: 301 },
    { id: '2', from: '/blog/*', to: '/journal/*', status: 308 },
    { id: '3', from: '/shop/*', to: '/store', status: 302 },
    { id: '4', from: '/gone', to: '', status: 410 },
  ];

  it('matches exact paths first, ignoring a trailing slash', () => {
    expect(matchRedirect(redirects, '/old')).toEqual({ id: '1', to: '/new', status: 301 });
    expect(matchRedirect(redirects, '/old/')).toEqual({ id: '1', to: '/new', status: 301 });
  });

  it('matches wildcards and substitutes the match', () => {
    expect(matchRedirect(redirects, '/blog/cold-brew')).toEqual({ id: '2', to: '/journal/cold-brew', status: 308 });
    expect(matchRedirect(redirects, '/shop/beans/1')).toEqual({ id: '3', to: '/store', status: 302 });
  });

  it('returns 410s and nothing for unknown paths', () => {
    expect(matchRedirect(redirects, '/gone')).toEqual({ id: '4', to: '', status: 410 });
    expect(matchRedirect(redirects, '/nope')).toBeNull();
  });

  it('prefers the most specific wildcard', () => {
    const r = [
      { id: 'a', from: '/*', to: '/home', status: 301 },
      { id: 'b', from: '/blog/*', to: '/j/*', status: 301 },
    ];
    expect(matchRedirect(r, '/blog/x')!.id).toBe('b');
  });

  it('matches two wildcards and ignores patterns with more', () => {
    expect(
      matchRedirect([{ id: '1', from: '/a/*/b/*', to: '/x/*/y/*', status: 301 }], '/a/1/b/2')
    ).toEqual({ id: '1', to: '/x/1/y/2', status: 301 });
    expect(
      matchRedirect([{ id: '1', from: '/a*a*a*a*a*a*a*a*a*a*a*a*b', to: '/x', status: 301 }], '/aaaaaaaaaaaaab')
    ).toBeNull();
  });

  it('finishes a pathological wildcard pattern quickly', () => {
    const from = `/a${'*a'.repeat(12)}b`; // 12 wildcards — refused, must not backtrack
    const path = `/${'a'.repeat(60)}`;
    const started = Date.now();
    expect(matchRedirect([{ id: '1', from, to: '/x', status: 301 }], path)).toBeNull();
    expect(Date.now() - started).toBeLessThan(50);
    // Even a two-wildcard pattern against a long non-matching path stays linear
    const started2 = Date.now();
    expect(
      matchRedirect([{ id: '2', from: `/a${'*a'.repeat(2)}b`, to: '/x', status: 301 }], `/${'a'.repeat(10_000)}c`)
    ).toBeNull();
    expect(Date.now() - started2).toBeLessThan(100);
  });

  it('matches two wildcards linearly and substitutes both captures', () => {
    const r = [{ id: '1', from: '/a/*/b/*', to: '/x/*/y/*', status: 301 }];
    expect(matchRedirect(r, '/a/one/b/two')).toEqual({ id: '1', to: '/x/one/y/two', status: 301 });
  });

  it('finishes quickly on a pathological multi-wildcard pattern and a long path', () => {
    // Old regex construction was catastrophic: 12 stars + ~30 chars took over a second.
    const from = '/a' + '*a'.repeat(20) + '*b';
    const path = '/a' + 'a'.repeat(60) + 'c';
    const started = Date.now();
    expect(matchRedirect([{ id: '1', from, to: '/x', status: 301 }], path)).toBeNull();
    expect(Date.now() - started).toBeLessThan(50);
  });

  it('ignores an overlong path', () => {
    expect(matchRedirect([{ id: '1', from: '/*', to: '/x', status: 301 }], '/' + 'a'.repeat(3000))).toBeNull();
  });
});
