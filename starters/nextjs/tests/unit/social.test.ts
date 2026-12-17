import { describe, expect, it } from 'vitest';
import {
  DEFAULT_SHARING,
  ICONS,
  NETWORK_NAMES,
  SHARE_SCRIPT,
  SOCIAL_NETWORKS,
  iconSvg,
  resolveSharing,
  shareBarHtml,
  shareEnabled,
  shareLinks,
  shareUrl,
  socialLinks,
  socialLinksHtml,
} from '../../src/lib/loomwork/social';

describe('socialLinks (spec 062)', () => {
  it('keeps known networks, safe URLs and defaults the label to the network name', () => {
    const links = socialLinks([
      { network: 'instagram', url: 'https://instagram.example/halcyonhart', handle: '@halcyonhart' },
      { network: 'email', url: 'mailto:hello@halcyonhart.example' },
      { network: 'myspace', url: 'https://myspace.example/x', label: 'Old page' },
      { network: 'x', url: 'http://x.com/insecure' },
      { network: 'other', url: 'javascript:alert(1)' },
      { network: 'email', url: 'https://not-mail.example' },
      { network: 'linkedin', url: '/about' },
    ]);
    expect(links).toEqual([
      { network: 'instagram', url: 'https://instagram.example/halcyonhart', label: 'Instagram', handle: '@halcyonhart' },
      { network: 'email', url: 'mailto:hello@halcyonhart.example', label: 'Email', handle: null },
      { network: 'other', url: 'https://myspace.example/x', label: 'Old page', handle: null },
    ]);
  });

  it('reads the older `platform` field and allows site paths in a section list', () => {
    const links = socialLinks([{ platform: 'mixcloud', label: 'Mixes', url: 'https://mixcloud.example/hh' }, { platform: 'newsletter', label: 'Newsletter', url: '/forms/newsletter' }], { allowPaths: true });
    expect(links.map((l) => [l.network, l.url])).toEqual([['mixcloud', 'https://mixcloud.example/hh'], ['other', '/forms/newsletter']]);
    expect(socialLinks([{ platform: 'other', label: 'x', url: '//evil.example' }], { allowPaths: true })).toEqual([]);
  });

  it('caps the list at 12 and ignores anything that is not a list', () => {
    expect(socialLinks(Array.from({ length: 20 }, (_, i) => ({ network: 'other', url: `https://a.example/${i}` })))).toHaveLength(12);
    expect(socialLinks(null)).toEqual([]);
    expect(socialLinks({ network: 'x' })).toEqual([]);
  });

  it('has a name and an icon for every network', () => {
    for (const n of SOCIAL_NETWORKS) {
      expect(NETWORK_NAMES[n], n).toBeTruthy();
      if (n !== 'other') expect(ICONS[n], n).toBeTruthy();
    }
  });
});

describe('socialLinksHtml', () => {
  const links = socialLinks([
    { network: 'instagram', url: 'https://instagram.example/a?b=1&c=2', handle: '@a<b' },
    { network: 'other', url: '/forms/newsletter', label: 'Newsletter' },
  ], { allowPaths: true });

  it('renders a labelled nav with icon-and-label links, rel="me noopener" on profiles', () => {
    const html = socialLinksHtml(links, { className: 'lw-social--footer' });
    expect(html).toMatch(/^<nav class="lw-social lw-social--footer" aria-label="Social media">/);
    expect(html).toContain('href="https://instagram.example/a?b=1&amp;c=2" rel="me noopener"');
    expect(html).toContain('<span class="lw-social__label">Instagram</span>');
    expect(html).toContain('<span class="lw-social__handle">@a&lt;b</span>');
    expect(html).toContain('<a class="lw-social__link" href="/forms/newsletter" data-lw-network="other">');
    expect(html).toContain('aria-hidden="true"');
    expect(html).not.toContain('<script');
  });

  it('renders nothing for an empty list', () => {
    expect(socialLinksHtml([])).toBe('');
  });
});

describe('sharing', () => {
  it('fills defaults and drops unknown values', () => {
    expect(resolveSharing(undefined)).toEqual(DEFAULT_SHARING);
    expect(resolveSharing({ networks: ['bluesky', 'myspace', 'bluesky'], enabled_on: ['posts', 'items', 'all'], via: '@halcyonhart' })).toEqual({
      networks: ['bluesky'],
      enabled_on: ['posts', 'items'],
      via: 'halcyonhart',
    });
    expect(resolveSharing({ via: 'not a handle' }).via).toBeNull();
  });

  it('enables the bar per page kind', () => {
    expect(shareEnabled(resolveSharing(null), 'posts')).toBe(true);
    expect(shareEnabled(resolveSharing(null), 'items')).toBe(false);
    expect(shareEnabled(resolveSharing({ enabled_on: ['items'] }), 'items')).toBe(true);
  });

  it('shares the canonical URL, else base_url plus the path, never the request URL', () => {
    expect(shareUrl({ canonical: 'https://dj.example/blog/a' }, { base_url: 'https://other.example' }, '/blog/a')).toBe('https://dj.example/blog/a');
    expect(shareUrl({ canonical: null, url: null }, { base_url: 'https://dj.example/' }, '/blog/a')).toBe('https://dj.example/blog/a');
    expect(shareUrl(null, { base_url: 'https://dj.example' }, '/')).toBe('https://dj.example/');
    expect(shareUrl({ canonical: '/blog/a' }, {}, '/blog/a')).toBeNull();
  });

  it('builds share links server-side for each network', () => {
    const url = 'https://dj.example/blog/a b?x=1&y=2';
    const links = shareLinks({ url, title: 'Mixes & more', via: 'halcyonhart', networks: ['x', 'linkedin', 'facebook', 'bluesky', 'threads', 'whatsapp', 'reddit', 'email'] });
    const e = encodeURIComponent;
    expect(links.map((l) => l.href)).toEqual([
      `https://x.com/intent/post?url=${e(url)}&text=${e('Mixes & more')}&via=halcyonhart`,
      `https://www.linkedin.com/sharing/share-offsite/?url=${e(url)}`,
      `https://www.facebook.com/sharer/sharer.php?u=${e(url)}`,
      `https://bsky.app/intent/compose?text=${e(`Mixes & more ${url}`)}`,
      `https://www.threads.net/intent/post?text=${e(`Mixes & more ${url}`)}`,
      `https://wa.me/?text=${e(`Mixes & more ${url}`)}`,
      `https://www.reddit.com/submit?url=${e(url)}&title=${e('Mixes & more')}`,
      `mailto:?subject=${e('Mixes & more')}&body=${e(`Mixes & more\n\n${url}`)}`,
    ]);
    expect(links.map((l) => l.label)).toEqual(['X', 'LinkedIn', 'Facebook', 'Bluesky', 'Threads', 'WhatsApp', 'Reddit', 'Email']);
  });
});

describe('shareBarHtml', () => {
  const html = shareBarHtml({ url: 'https://dj.example/blog/a', title: 'A "quoted" <title>', networks: ['x', 'email'] });

  it('is a labelled section with named links that open in a new tab (email does not)', () => {
    expect(html).toContain('<section class="lw-share" aria-labelledby="lw-share-title" data-lw-share data-url="https://dj.example/blog/a" data-title="A &quot;quoted&quot; &lt;title&gt;">');
    expect(html).toContain('<h2 class="lw-share__title" id="lw-share-title">Share</h2>');
    expect(html).toContain('target="_blank" rel="noopener noreferrer" aria-label="Share on X (opens in a new tab)"');
    expect(html).toMatch(/<a class="lw-share__link" href="mailto:[^"]+" aria-label="Share by email"/);
    expect(html).toContain('role="status"');
  });

  it('hides copy and native share until the script finds support; no inline script or handlers', () => {
    expect(html).toContain('<li data-lw-share-copy-item hidden><button type="button" class="lw-share__link" data-lw-share-copy>');
    expect(html).toContain('<li data-lw-share-native-item hidden>');
    expect(html).not.toMatch(/<script|\son[a-z]+=/i);
  });

  it('only links to the share endpoints and the canonical URL', () => {
    const hrefs = [...html.matchAll(/href="([^"]+)"/g)].map((m) => m[1]!);
    expect(hrefs.every((h) => /^(https:\/\/x\.com\/intent\/post\?|mailto:\?)/.test(h))).toBe(true);
  });
});

describe('SHARE_SCRIPT', () => {
  it('parses, reports share events through the analytics adapter and guards against loading twice', () => {
    expect(() => new Function(SHARE_SCRIPT)).not.toThrow();
    expect(SHARE_SCRIPT).toContain("track('share'");
    expect(SHARE_SCRIPT).toContain('lw:share');
    expect(SHARE_SCRIPT).toContain('__lwShare');
    expect(SHARE_SCRIPT).not.toMatch(/https?:\/\//);
  });
});

describe('iconSvg', () => {
  it('is decorative inline SVG in currentColor', () => {
    expect(iconSvg('x')).toMatch(/^<svg class="lw-icon" viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" focusable="false"><path fill="currentColor" d="M/);
    expect(iconSvg('email')).toContain('stroke="currentColor"');
    expect(iconSvg('unknown')).toBe(iconSvg('link'));
  });
});
