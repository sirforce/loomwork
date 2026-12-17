/**
 * Commerce (spec 057) in the shared core's site features: "Shop" in the navigation, demo buy buttons, the privacy
 * page and the site index probe. Identical in the Next.js and Astro starters.
 */
import { describe, expect, it } from 'vitest';
import { DEMO_PATH, demoLink } from '@/lib/loomwork/demo';
import { analyticsConfig } from '@/lib/loomwork/analytics';
import { privacyDoc, type SiteDoc } from '@/lib/loomwork/privacy';
import { navigation } from '@/lib/loomwork/site';
import { loadSiteIndex } from '@/lib/loomwork/site-index';
import { fixture } from '../fixtures';

const text = (doc: SiteDoc) =>
  JSON.stringify(doc.sections.flatMap((s) => [...s.paragraphs, ...(s.list ?? [])]).flat().map((r) => (typeof r === 'string' ? r : r.text)));

describe('commerce in the site', () => {
  const f = fixture('ember-and-oak');

  it('adds Shop to the navigation only when the CMS has a catalog', () => {
    const h = fixture('harbor-table').index;
    expect(navigation(h, h.defaultLocale).some((l) => l.href === '/shop')).toBe(false);
    expect(navigation({ ...h, commerce: true }, h.defaultLocale).filter((l) => l.href === '/shop')).toEqual([{ href: '/shop', label: 'Shop' }]);
    // a site whose navigation already links /shop gets no second link
    expect(navigation({ ...f.index, commerce: true }, f.index.defaultLocale).filter((l) => l.href === '/shop').length).toBeLessThanOrEqual(1);
  });

  it('lets demo buy buttons reach the shop when commerce is on', () => {
    expect(demoLink({ href: '/shop/ethiopia-guji', label: 'Buy now' }, { ...f.index, commerce: true }).href).toBe('/shop/ethiopia-guji');
    expect(demoLink({ href: 'https://elsewhere.example/buy', label: 'Buy now' }, { ...f.index, commerce: true }).href).toBe(DEMO_PATH);
  });

  it('mentions the cart in local storage and the payment providers on the privacy page', () => {
    const off = privacyDoc({ siteName: 'Ember & Oak', demo: true, analytics: analyticsConfig({}), turnstile: false });
    expect(text(off)).toContain('No cookies and no local storage.');
    expect(text(off)).not.toContain('local storage (strictly functional');
    const on = privacyDoc({ siteName: 'Ember & Oak', demo: true, analytics: analyticsConfig({}), turnstile: false, commerce: true });
    expect(text(on)).toContain('local storage (strictly functional');
    expect(text(on)).toContain('payment provider');
    expect(text(on)).not.toContain('No cookies and no local storage.');
    const cookies = privacyDoc({ siteName: 'X', demo: false, analytics: analyticsConfig({ GA4_MEASUREMENT_ID: 'G-ABC1234' }), turnstile: false, commerce: true });
    expect(text(cookies)).toContain('No local storage other than the shopping cart.');
  });

  it('records the commerce probe in the site index', async () => {
    const empty = { data: [], meta: { count: 0, next_page: null, previous_page: null } };
    const client = new Proxy({}, { get: () => new Proxy({}, { get: (_t, name) => async () => (name === 'sitemap' ? '' : name === 'site' ? {} : name === 'list' ? empty : []) }) }) as never;
    expect((await loadSiteIndex(client, { commerce: async () => true })).commerce).toBe(true);
    expect((await loadSiteIndex(client, { commerce: async () => false })).commerce).toBeUndefined();
    expect((await loadSiteIndex(client, { commerce: async () => Promise.reject(new Error('x')) })).commerce).toBeUndefined();
  });
});
