/**
 * Social links and sharing on www (spec 062): footer profiles from the CMS site settings (none until the owner adds
 * them), and the share bar on blog posts for the canonical URL, with the post's article:* tags.
 */
import { experimental_AstroContainer as AstroContainer } from 'astro/container';
import { beforeAll, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({ site: { name: 'Loomwork' } as Record<string, unknown>, fail: false }));
vi.mock('../../src/lib/cms', () => ({
  getSiteSettings: async () => {
    if (state.fail) throw new Error('CMS down');
    return state.site;
  },
}));
vi.mock('../../src/lib/cms/site', () => ({
  loadPost: async (slug: string) =>
    slug === 'hello'
      ? {
          slug, path: '/blog/hello/', title: 'Hello, Loomwork', description: 'Why we built an open-source headless CMS, and what it does today.',
          html: '<p>Body text.</p>', published: new Date('2026-12-01T00:00:00Z'), updated: new Date('2026-12-02T00:00:00Z'),
          author: 'The Loomwork team', categories: ['Releases'], tags: ['launch', 'open source'], image: null,
        }
      : null,
  loadPostNav: async () => ({ previous: null, next: null }),
}));

import Base from '../../src/layouts/Base.astro';
import Post from '../../src/pages/blog/[slug].astro';
import { GET } from '../../src/pages/lw-share.js';
import { SHARE_SCRIPT } from '../../src/lib/loomwork/social';

let container: AstroContainer;
beforeAll(async () => {
  container = await AstroContainer.create();
});

// Requested through a tunnel: the page must still share www's canonical URL
const request = (path: string) => new Request(`https://random-words.trycloudflare.com${path}`);
const renderBase = () => container.renderToString(Base, { props: { title: 'Features', description: 'd' }, slots: { default: '<h1>Hi</h1>' }, request: request('/features/') });
const renderPost = () => container.renderToString(Post, { params: { slug: 'hello' }, request: request('/blog/hello/') });

const meta = (html: string, key: string) => [...html.matchAll(new RegExp(`<meta (?:property|name)="${key}" content="([^"]*)"`, 'g'))].map((m) => m[1]);

function safe(html: string) {
  expect(html).not.toMatch(/<script[^>]+src="(https?:)?\/\//i);
  expect(html).not.toMatch(/\son[a-z]+=/i);
}

describe('footer social links', () => {
  it('lists the profiles from the site settings with accessible names and rel="me noopener"', async () => {
    state.fail = false;
    state.site = { name: 'Loomwork', social: [{ network: 'github', url: 'https://github.com/loomwork-example' }, { network: 'bluesky', url: 'https://bsky.app/profile/loomwork.example', label: 'Loomwork on Bluesky' }] };
    const html = await renderBase();
    const nav = html.indexOf('<nav class="lw-social lw-social--footer" aria-label="Social media">');
    expect(nav).toBeGreaterThan(html.indexOf('<footer'));
    expect(nav).toBeLessThan(html.indexOf('</footer>'));
    expect(html).toContain('href="https://github.com/loomwork-example" rel="me noopener"');
    expect(html).toContain('<span class="lw-social__label">Loomwork on Bluesky</span>');
    safe(html);
  });

  it('renders nothing while www has no profiles, or without the CMS', async () => {
    state.site = { name: 'Loomwork' };
    expect(await renderBase()).not.toContain('lw-social');
    state.fail = true;
    expect(await renderBase()).not.toContain('lw-social');
    state.fail = false;
  });
});

describe('blog post', () => {
  it("has a share bar after the body for the canonical URL (not the request's host), loading /lw-share.js", async () => {
    state.site = { name: 'Loomwork', sharing: { via: '@loomwork' } };
    const html = await renderPost();
    const canonical = 'https://www.loomwork.link/blog/hello/';
    expect(html).toContain(`<link rel="canonical" href="${canonical}">`);
    expect(html.indexOf('<section class="lw-share"')).toBeGreaterThan(html.indexOf('Body text.'));
    expect(html).toContain(`data-url="${canonical}"`);
    expect(html).toContain(`https://x.com/intent/post?url=${encodeURIComponent(canonical)}&amp;text=Hello%2C%20Loomwork&amp;via=loomwork`);
    expect(html).toContain('aria-label="Share on LinkedIn (opens in a new tab)"');
    expect(html).toMatch(/<script src="\/lw-share\.js" defer><\/script>/);
    expect(html).not.toContain('trycloudflare');
    safe(html);
  });

  it('has its own complete Open Graph and X card set, with article author, section and tags', async () => {
    state.site = { name: 'Loomwork' };
    const html = await renderPost();
    expect(meta(html, 'og:type')).toEqual(['article']);
    expect(meta(html, 'og:title')).toEqual(['Hello, Loomwork']);
    expect(meta(html, 'og:description')).toEqual(['Why we built an open-source headless CMS, and what it does today.']);
    expect(meta(html, 'og:url')).toEqual(['https://www.loomwork.link/blog/hello/']);
    expect(meta(html, 'og:image')).toEqual(['https://www.loomwork.link/og/blog/hello.png']);
    expect(meta(html, 'og:image:alt')[0]).toContain('Hello, Loomwork');
    expect(meta(html, 'article:published_time')).toEqual(['2026-12-01T00:00:00.000Z']);
    expect(meta(html, 'article:modified_time')).toEqual(['2026-12-02T00:00:00.000Z']);
    expect(meta(html, 'article:author')).toEqual(['The Loomwork team']);
    expect(meta(html, 'article:section')).toEqual(['Releases']);
    expect(meta(html, 'article:tag')).toEqual(['launch', 'open source']);
    expect(meta(html, 'twitter:card')).toEqual(['summary_large_image']);
    expect(meta(html, 'twitter:title')).toEqual(['Hello, Loomwork']);
    expect(meta(html, 'twitter:image')).toEqual(['https://www.loomwork.link/og/blog/hello.png']);
    expect(meta(html, 'twitter:image:alt')).toHaveLength(1);
  });

  it('has no share bar when the editor turned sharing off for posts', async () => {
    state.site = { name: 'Loomwork', sharing: { enabled_on: [] } };
    const html = await renderPost();
    expect(html).not.toContain('lw-share');
  });

  it('serves the shared script', async () => {
    expect(await GET().text()).toBe(SHARE_SCRIPT);
  });
});
