/** Menus chosen by editors (site setting `navigation`), with automatic menus as the fallback. Identical in the Next.js and Astro starters. */
import { describe, expect, it } from 'vitest';
import { collectionLinks, footerLinks, navigation } from '@/lib/loomwork/site';
import { fixture } from '../fixtures';

describe('editor-chosen navigation', () => {
  // A site without an editor-chosen menu (Ember & Oak's sample has one; strip it)
  const sample = fixture('ember-and-oak').index;
  const base = { ...sample, site: { ...sample.site, navigation: undefined } };

  it('uses site.navigation.main when set, in order, localizing site paths', () => {
    const index = { ...base, site: { ...base.site, navigation: { main: [{ label: 'About', path: '/about' }, { label: 'Loomwork', path: 'https://www.loomwork.link' }] } } };
    expect(navigation(index, index.defaultLocale)).toEqual([
      { href: '/about', label: 'About' },
      { href: 'https://www.loomwork.link', label: 'Loomwork' },
    ]);
  });

  it('falls back to the automatic menu when unset or empty', () => {
    const auto = navigation(base, base.defaultLocale);
    expect(auto.length).toBeGreaterThan(0);
    expect(navigation({ ...base, site: { ...base.site, navigation: { main: [] } } }, base.defaultLocale)).toEqual(auto);
  });

  it('drops unsafe links even if they reached the site', () => {
    const index = { ...base, site: { ...base.site, navigation: { main: [{ label: 'x', path: 'javascript:alert(1)' }, { label: 'ok', path: '/ok' }] } } };
    expect(navigation(index, index.defaultLocale)).toEqual([{ href: '/ok', label: 'ok' }]);
  });

  it('footerLinks returns site.navigation.footer, or nothing when unset', () => {
    expect(footerLinks(base, base.defaultLocale)).toEqual([]);
    const index = { ...base, site: { ...base.site, navigation: { footer: [{ label: 'Journal', path: '/journal' }] } } };
    expect(footerLinks(index, index.defaultLocale)).toEqual([{ href: '/journal', label: 'Journal' }]);
  });
});

describe('automatic footer collection links', () => {
  const base = fixture('ember-and-oak').index;

  it('with a shop, the commerce collections are left to /shop (no dead /shop/category link)', () => {
    const index = { ...base, commerce: true };
    const links = collectionLinks(index, index.defaultLocale);
    expect(links.length).toBeGreaterThan(0);
    expect(links.filter((l) => l.href === '/shop' || l.href.startsWith('/shop/'))).toEqual([]);
    expect(links.map((l) => l.label)).not.toContain('Product categories');
    expect(links.map((l) => l.label)).not.toContain('Products');
  });
});
