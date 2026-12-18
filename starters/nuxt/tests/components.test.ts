/**
 * Launch components rendered on the server: the demo banner and footer, notices, the form renderer with
 * every field type, and the built-in pages.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createSSRApp, h } from 'vue';
import { renderToString } from 'vue/server-renderer';
import { describe, expect, it } from 'vitest';
import type { FormDefinition } from '@loomwork-cms/forms';
import BuiltinPage from '../app/components/BuiltinPage.vue';
import ContentView from '../app/components/ContentView.vue';
import LoomworkForm from '../app/components/LoomworkForm.vue';
import SiteFooter from '../app/components/SiteFooter.vue';
import SiteHeader from '../app/components/SiteHeader.vue';
import { analyticsConfig } from '../shared/loomwork/analytics';
import { applyDemo, applySiteChrome } from '../shared/loomwork/demo';
import { fallbackContactForm, type FormPayload } from '../shared/loomwork/forms';
import { builtinView, publicSiteConfig } from '../shared/loomwork/site';
import type { Chrome, View } from '../shared/loomwork/types';

async function render(component: any, props: Record<string, unknown>) {
  const app = createSSRApp({ render: () => h(component, props) });
  app.component('NuxtLink', { props: ['to'], setup: (p: any, { slots, attrs }: any) => () => h('a', { ...attrs, href: p.to }, slots.default?.()) });
  return (await renderToString(app)).replace(/<!--[\s\S]*?-->/g, '');
}

const base: Chrome = { siteName: 'Relay', locale: 'en', defaultLocale: 'en', nav: [{ href: '/', label: 'Home' }], footer: [], locales: [], blogHref: '/blog', preview: false, t: { skip: 'Skip', menu: 'Menu', rss: 'RSS' } };

describe('responsive header', () => {
  const nine = ['About us', 'Brew guides', 'Coffee subscriptions', 'Our cafés', 'Shop coffee', 'Wholesale', 'Journal', 'Frequently asked questions', 'Contact us'].map((label, i) => ({ label, href: `/p${i}` }));

  it('renders one nav, controlled by a closed menu button placed before it', async () => {
    const html = await render(SiteHeader, { chrome: { ...base, nav: nine, commerce: true }, currentPath: '/p1' });
    expect(html.match(/<nav /g)).toHaveLength(1);
    expect(html).toMatch(/<button type="button" class="nav-toggle" data-lw-nav-toggle(="[^"]*")? aria-expanded="false" aria-controls="site-menu">/);
    expect(html).toMatch(/<nav class="site-nav" aria-label="Menu" id="site-menu" data-lw-nav-menu(="")?>/);
    expect(html.indexOf('nav-toggle')).toBeLessThan(html.indexOf('id="site-menu"'));
    expect(html.indexOf('id="site-menu"')).toBeLessThan(html.indexOf('cart-link'));
    expect(html).toMatch(/aria-current="page"[^>]*>Brew guides</);
    expect(html).toMatch(/data-nav-fit="(2xl|3xl)"/);
  });

  it('a short menu fits one row on tablets; no button without links', async () => {
    expect(await render(SiteHeader, { chrome: base, currentPath: '/' })).toMatch(/data-nav-fit="sm"/);
    const none = await render(SiteHeader, { chrome: { ...base, nav: [] }, currentPath: '/' });
    expect(none).not.toContain('nav-toggle');
    expect(none).not.toContain('<nav');
  });
});

describe('menu without JavaScript', () => {
  const nine = ['About us', 'Brew guides', 'Coffee subscriptions'].map((label, i) => ({ label, href: `/p${i}` }));
  it('links stand in for the button: one to the header (opens the menu as the :target), one to the menu (closes it), named in the page language', async () => {
    const html = await render(SiteHeader, { chrome: { ...base, nav: nine, t: { ...base.t, closeMenu: 'Fermer le menu' } }, currentPath: '/p1' });
    expect(html).toMatch(/<a class="nav-toggle" href="#site-header" data-lw-nav-fallback="open"><span class="nav-toggle-icon" aria-hidden="true"><\/span>\s*<span class="nav-toggle-label">Menu<\/span><\/a>/);
    expect(html).toMatch(/<a class="nav-toggle" href="#site-menu" data-lw-nav-fallback="close" aria-label="Fermer le menu"><span class="nav-toggle-icon" aria-hidden="true"><\/span>\s*<span class="nav-toggle-label">Menu<\/span><\/a>/);
    expect(html.indexOf('data-lw-nav-fallback="close"')).toBeLessThan(html.indexOf('data-lw-nav-toggle'));
    expect(html).toMatch(/<header id="site-header" class="site-header" data-lw-nav/);
  });

  it('CSS shows the links until the script marks the header, and opens the panel for :target', () => {
    const css = readFileSync(resolve(__dirname, '..', 'app', 'assets', 'site.css'), 'utf8');
    const theme = readFileSync(resolve(__dirname, '..', 'app', 'assets', 'theme.css'), 'utf8');
    expect(css).toMatch(/\.site-header:not\(\[data-nav-enhanced\]\) \[data-lw-nav-toggle\],\s*\.site-header\[data-nav-enhanced\] \.nav-toggle\[data-lw-nav-fallback\],\s*\.nav-toggle\[data-lw-nav-fallback='close'\] \{\s*display: none;/);
    expect(css).toContain(".site-header:not([data-nav-enhanced]):target .nav-toggle[data-lw-nav-fallback='close'] {\n  display: var(--nav-toggle-display);");
    expect(css).toContain('.site-header:is(:where(:not([data-nav-enhanced]):target), [data-nav-open]) .site-nav {');
    for (const sheet of [css, theme]) expect(sheet).not.toMatch(/\.site-header\[data-nav-open\]/);
  });
});

describe('banner and footer', () => {
  it('shows the demo banner as a note on demos only', async () => {
    const demo = await render(SiteHeader, { chrome: applySiteChrome(base, { demo: true }), currentPath: '/' });
    expect(demo).toContain('role="note"');
    expect(demo).toContain('class="demo-bar" role="note"');
    expect(demo.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ')).toContain('DEMO · Relay is a fictional business. Nothing here is real or for sale. · Built with Loomwork →');
    expect(demo).toContain('href="https://www.loomwork.link"');
    expect(demo.match(/<div class="demo-bar"[\s\S]*?<\/div>/)?.[0]).not.toMatch(/<button/);
    const real = await render(SiteHeader, { chrome: applySiteChrome(base, { demo: false }), currentPath: '/' });
    expect(real).not.toContain('demo-bar');
  });

  it('links to Loomwork, the source, the author, contact and privacy', async () => {
    const html = await render(SiteFooter, { chrome: applySiteChrome(base, { demo: true, cookieSettings: true }) });
    for (const s of ['>Explore Loomwork <', 'href="https://github.com/sirforce/loomwork"', 'Source code (AGPL-3.0)', 'href="https://brentferree.com/loomwork"', 'Made by Brent Ferree', 'href="/contact"', 'href="/privacy"', 'Cookie settings', 'is fictitious'])
      expect(html).toContain(s);
    const real = await render(SiteFooter, { chrome: applySiteChrome(base, { demo: false }) });
    expect(real).not.toContain('Cookie settings');
    expect(real).toContain('>Built with Loomwork<');
  });

  it('adds the demo gallery, More demos and the SAMPLE SITE pill after the footer on demos only', async () => {
    const links = [{ label: 'Harbor Table (restaurant)', href: 'https://restaurant.loomwork.link' }];
    const html = await render(SiteFooter, { chrome: applySiteChrome(base, { demo: true, demoLinks: links }) });
    expect(html).toContain('href="https://www.loomwork.link/demos/"');
    expect(html).toContain('More demos');
    expect(html).toContain('href="https://restaurant.loomwork.link"');
    // The pill comes after the footer (after main content in tab order) and links to loomwork.link
    expect(html).toMatch(
      /<\/section>\s*(<!--[^>]*-->\s*)*<aside class="sample-badge-region"[^>]*>\s*<a class="sample-badge" href="https:\/\/www\.loomwork\.link"[^>]*>SAMPLE SITE<\/a>\s*<button type="button" class="sample-badge__dismiss"[^>]*>×<\/button>\s*<\/aside>/
    );
    // The Loomwork panel: its own labelled region after the footer, a card per other demo, the project links, no theme styles
    const panel = html.slice(html.indexOf('<section class="lw-demo-panel"'), html.lastIndexOf('</section>') + 10);
    expect(html.indexOf('<section class="lw-demo-panel"')).toBeGreaterThan(html.indexOf('</footer>'));
    expect(panel).toContain('aria-labelledby="lw-demo-panel-title"');
    expect(panel).toContain('id="lw-demo-panel-title">This is a Loomwork demo</h2>');
    expect(panel).toContain('<a class="lw-demo-panel__cta" href="https://www.loomwork.link">Explore Loomwork');
    expect(panel).toContain('<span class="lw-demo-panel__name">Harbor Table</span><span class="lw-demo-panel__desc">Restaurant · Nuxt</span>');
    expect(panel).toContain('fill="#1D3F55"');
    expect(panel).not.toContain('style=');
    const footer = html.slice(0, html.indexOf('</footer>'));
    expect(footer).not.toContain('Source code (AGPL-3.0)');
    const real = await render(SiteFooter, { chrome: applySiteChrome(base, { demo: false }) });
    for (const s of ['sample-badge', 'More demos', '/demos/', 'lw-demo-panel']) expect(real).not.toContain(s);
  });
});

describe('notices', () => {
  it('renders the inline notice on sections, listings and the hero', async () => {
    const view = applyDemo(
      {
        kind: 'page',
        page: { slug: 'pricing' } as any,
        pageType: 'landing-page',
        hero: { title: 'Pricing', actions: [{ href: 'https://app.relay.example/signup', label: 'Start free trial' }] },
        sections: [{ type: 'pricing_table', core: false, fields: { heading: 'Plans' }, views: [] }],
        details: [],
        listings: [{ key: 'plans', title: 'Plans', mode: 'cards', cards: [{ href: null, title: 'Team' }], inline: [] }],
        seo: { title: 'Pricing', json_ld: [] } as any,
      },
      'Relay'
    );
    const html = await render(ContentView, { view, chrome: base });
    expect(html.match(/Fictitious, for demonstration only/g)?.length).toBe(3);
    expect(html).toContain('href="/demo?action=Start%20free%20trial"');
  });
});

const everything: FormDefinition = {
  layout: 'single',
  fields: [
    { key: 'intro', type: 'heading', label: 'About you', text: 'A few details' },
    { key: 'note', type: 'statement', text: 'We reply within a day.' },
    { key: 'name', type: 'short_text', label: 'Name', required: true, help: 'As on your booking' },
    { key: 'details', type: 'long_text', label: 'Details' },
    { key: 'email', type: 'email', label: 'Email', required: true },
    { key: 'phone', type: 'phone', label: 'Phone' },
    { key: 'site', type: 'url', label: 'Website' },
    { key: 'guests', type: 'number', label: 'Guests', validation: { min: 1, max: 50 } },
    { key: 'day', type: 'date', label: 'Day' },
    { key: 'at', type: 'time', label: 'Time' },
    { key: 'kind', type: 'single_choice', label: 'Kind', options: [{ value: 'a', label: 'A' }, { value: 'b', label: 'B' }] },
    { key: 'extras', type: 'multi_choice', label: 'Extras', options: [{ value: 'x', label: 'X' }] },
    { key: 'room', type: 'dropdown', label: 'Room', options: [{ value: 'loft', label: 'Net Loft' }] },
    { key: 'first', type: 'yes_no', label: 'First visit?' },
    { key: 'stars', type: 'rating', label: 'Rating', max: 5 },
    { key: 'nps', type: 'nps', label: 'Recommend?' },
    { key: 'feel', type: 'scale', label: 'Feel', min: 1, max: 7, labels: { min: 'Calm', max: 'Busy' } },
    { key: 'ok', type: 'consent', label: 'I agree', required: true },
    { key: 'who', type: 'name', label: 'Full name' },
    { key: 'where', type: 'address', label: 'Address', parts: ['line1', 'city'] },
    { key: 'total', type: 'calculation', label: 'Estimate', formula: '{guests} * 45' },
    { key: 'cv', type: 'file', label: 'Menu' },
    { key: 'utm', type: 'hidden', source: 'query' },
  ],
};

const payload = (definition: FormDefinition, extra: Partial<FormPayload> = {}): FormPayload => ({ key: 'test', name: 'Test', definition, settings: { turnstile: true, closed: false }, ...extra });

describe('form renderer', () => {
  it('renders every field type as a labelled native control', async () => {
    const html = await render(LoomworkForm, { form: payload(everything), query: { guests: '2' } });
    expect(html).toContain('<h3 class="form-heading">About you</h3>');
    expect(html).toContain('We reply within a day.');
    expect(html).toMatch(/<label for="lwf-test-name"[^>]*>/);
    expect(html).toMatch(/<input id="lwf-test-name"[^>]*aria-describedby="lwf-test-name-help"/);
    expect(html).toContain('<textarea id="lwf-test-details"');
    for (const [key, type] of [['email', 'email'], ['phone', 'tel'], ['site', 'url'], ['guests', 'number'], ['day', 'date'], ['at', 'time']])
      expect(html).toMatch(new RegExp(`<input id="lwf-test-${key}"[^>]*type="${type}"`));
    expect(html).toMatch(/<fieldset id="lwf-test-kind"[^>]*><legend class="form-label">Kind/);
    expect(html.match(/type="radio" name="test-kind"/g)?.length).toBe(2);
    expect(html).toContain('type="checkbox" name="test-extras"');
    expect(html).toContain('<select id="lwf-test-room"');
    expect(html).toContain('>Yes<');
    expect(html.match(/name="test-nps"/g)?.length).toBe(11);
    expect(html).toContain('Calm');
    expect(html).toMatch(/<input id="lwf-test-ok" type="checkbox"/);
    expect(html).toContain('autocomplete="given-name"');
    expect(html).toContain('autocomplete="address-line1"');
    expect(html).toContain('<output id="lwf-test-total"');
    expect(html).toContain('File uploads aren');
    expect(html).not.toContain('lwf-test-utm');
    expect(html).toMatch(/class="lw-hp" aria-hidden="true"/);
    expect(html).toContain('name="website" tabindex="-1" autocomplete="off"');
    expect(html).toContain('>Send<');
    expect(html).not.toContain('form-progress');
    // No Turnstile without a site key.
    expect(html).not.toContain('class="turnstile"');
  });

  it('shows the first step with progress, and the Turnstile slot only on the last step', async () => {
    const def: FormDefinition = {
      layout: 'steps',
      fields: [{ key: 'name', type: 'short_text', label: 'Name' }, { key: 'email', type: 'email', label: 'Email' }],
      steps: [{ id: 'who', title: 'About you', fields: ['name'] }, { id: 'how', fields: ['email'] }],
    };
    const html = await render(LoomworkForm, { form: payload(def), turnstileSiteKey: '0x4AAA_test' });
    expect(html).toContain('Step 1 of 2');
    expect(html).toContain('<progress value="1" max="2" aria-hidden="true">');
    expect(html).toContain('About you');
    expect(html).toContain('lwf-test-name');
    expect(html).not.toContain('lwf-test-email');
    expect(html).toContain('>Next<');
    expect(html).not.toContain('class="turnstile"');
    const one = await render(LoomworkForm, { form: payload({ layout: 'single', fields: def.fields }), turnstileSiteKey: '0x4AAA_test' });
    expect(one).toContain('class="turnstile"');
  });

  it('shows a closed form message', async () => {
    const html = await render(LoomworkForm, { form: payload(everything, { settings: { turnstile: false, closed: true, closed_message: 'Bookings are full.' } }) });
    expect(html).toContain('Bookings are full.');
    expect(html).not.toContain('<form');
  });
});

describe('built-in pages', () => {
  const chrome = applySiteChrome(base, { demo: true });
  it('privacy lists what is enabled', async () => {
    const site = { ...publicSiteConfig({ LOOMWORK_DEMO: 'true', TURNSTILE_SITE_KEY: '0x4AAA_test' }), analytics: analyticsConfig({ POSTHOG_KEY: 'phc_abcdefgh123' }) };
    const view = builtinView({ page: 'privacy' }, chrome, { path: '/privacy', demo: true }) as Extract<View, { kind: 'builtin' }>;
    const html = await render(BuiltinPage, { view, chrome, site, forms: {} });
    for (const s of ['<h1>Privacy</h1>', 'PostHog', 'Cloudflare Turnstile', 'info@loomwork.link', '12 months', 'Brent Ferree']) expect(html).toContain(s);
    expect(html).not.toContain('Google');
  });

  it('contact says messages go to the Loomwork team on demos', async () => {
    const view = builtinView({ page: 'contact', formKey: 'contact' }, chrome, { path: '/contact', demo: true }) as Extract<View, { kind: 'builtin' }>;
    const html = await render(BuiltinPage, { view, chrome, site: publicSiteConfig({ LOOMWORK_DEMO: 'true' }), forms: { contact: fallbackContactForm() } });
    expect(html).toContain('go to the Loomwork team, not to Relay');
    expect(html).toContain('lwf-contact-message');
  });

  it('the demo page explains and links back', async () => {
    const view = builtinView({ page: 'demo' }, chrome, { path: '/demo', demo: true }) as Extract<View, { kind: 'builtin' }>;
    const html = await render(BuiltinPage, { view, chrome, site: publicSiteConfig({ LOOMWORK_DEMO: 'true' }), forms: {}, query: { action: 'Start free trial' } });
    expect(html).toMatch(/(&quot;|")Start free trial(&quot;|") would take you/);
    expect(html).toContain('href="https://www.loomwork.link"');
  });
});
