/**
 * Launch features (specs 052 and 053): demo notices, footer links, titles, analytics providers and consent,
 * built-in pages and privacy text, the form renderer's state, and the site's submit route.
 */
import { beforeAll, afterAll, describe, expect, it, vi } from 'vitest';
import type { FormDefinition } from '@loomwork-cms/forms';
import {
  analyticsConfig,
  analyticsHead,
  analyticsProviders,
  consentCookie,
  createTracker,
  needsConsent,
  pageView,
  posthogOptions,
  readConsent,
  sinksFor,
} from '../src/lib/loomwork/analytics';
import {
  DEMO_NOTICE,
  applyDemo,
  applySiteChrome,
  SHOWCASE_DEMOS,
  SHOWCASE_DEMO_INFO,
  demoCards,
  demoPanelHtml,
  demoBadge,
  demoBanner,
  demoLinks,
  withoutSite,
  demoSeo,
  demoTitle,
  footerLinks,
  isFictitiousHref,
  isTransactional,
  needsNotice,
} from '../src/lib/loomwork/demo';
import {
  advance,
  answer,
  back,
  calculations,
  endingToShow,
  fallbackContactForm,
  initialState,
  isLastStep,
  mapSubmitError,
  progress,
  stepFields,
  submission,
  submitForm,
  formVisitor,
  toFormPayload,
  withServerErrors,
} from '../src/lib/loomwork/forms';
import { builtinFor, privacySections, publicSiteConfig, resolvePage, demoSections } from '../src/lib/loomwork/site';
import { createLoader, type Loader } from '../src/lib/server/loomwork/loader';
import type { Chrome, View } from '../src/lib/loomwork/types';
import { API, TOKEN, fakeApi, loadPack } from './fixtures/samples';

const chrome: Chrome = {
  siteName: 'Harbor Table',
  locale: 'en',
  defaultLocale: 'en',
  nav: [],
  footer: [],
  locales: [],
  blogHref: '/news',
  preview: false,
  t: {},
};

// =============================================================================
// Demo notices
// =============================================================================

describe('demo banner and footer', () => {
  it('uses the exact demo bar wording and links to loomwork.link', () => {
    const b = demoBanner('Harbor Table');
    expect(`${b.lead} · ${b.text} · ${b.linkText}`).toBe(
      'DEMO · Harbor Table is a fictional business. Nothing here is real or for sale. · Built with Loomwork →'
    );
    expect(b.href).toBe('https://www.loomwork.link');
    expect(demoBadge()).toMatchObject({ text: 'SAMPLE SITE', href: 'https://www.loomwork.link' });
  });

  it('parses LOOMWORK_DEMO_LINKS and leaves out the current site', () => {
    expect(demoLinks('Coffee|https://coffee.loomwork.link, Bad|http://x.test,NoUrl|,|https://nolabel.test,DJ|https://dj.loomwork.link')).toEqual([
      { label: 'Coffee', href: 'https://coffee.loomwork.link' },
      { label: 'DJ', href: 'https://dj.loomwork.link' },
    ]);
    expect(demoLinks('Coffee|https://coffee.loomwork.link,DJ|https://dj.loomwork.link', 'https://dj.loomwork.link/')).toEqual([{ label: 'Coffee', href: 'https://coffee.loomwork.link' }]);
    // Unset: the seven showcase demos, without this one
    expect(SHOWCASE_DEMOS).toHaveLength(7);
    const others = demoLinks(undefined, 'https://dj.loomwork.link');
    expect(others).toHaveLength(6);
    expect(others.map((l) => l.href)).not.toContain('https://dj.loomwork.link');
    expect(others.map((l) => new URL(l.href).hostname)).toEqual(['coffee', 'travel', 'restaurant', 'saas', 'agency', 'launch'].map((s) => `${s}.loomwork.link`));
    expect(publicSiteConfig({ LOOMWORK_DEMO: 'true', SITE_URL: 'https://saas.loomwork.link' }).demoLinks?.map((l) => l.label)).not.toContain('Relay (SaaS)');
    expect(publicSiteConfig({}).demoLinks).toBeUndefined();
  });

  it('"More demos" leaves out this site whatever SITE_URL is: by LOOMWORK_SITE_ID or by the site name', () => {
    expect(publicSiteConfig({ LOOMWORK_DEMO: 'true', SITE_URL: 'http://localhost:4504', LOOMWORK_SITE_ID: 'saas' }).demoLinks?.map((l) => l.href)).not.toContain('https://saas.loomwork.link');
    expect(withoutSite(SHOWCASE_DEMOS, { siteName: 'Halcyon Hart' }).map((l) => l.label)).not.toContain('Halcyon Hart (DJ)');
    expect(withoutSite(SHOWCASE_DEMOS, { siteName: 'Volta' })).toHaveLength(6);
    expect(withoutSite(SHOWCASE_DEMOS, { siteName: 'Loomwork' })).toHaveLength(7);
    const chrome = applySiteChrome({ siteName: 'Relay', locale: 'en', defaultLocale: 'en' } as Parameters<typeof applySiteChrome>[0], { demo: true, demoLinks: SHOWCASE_DEMOS });
    expect(chrome.notices?.moreDemos?.map((l) => l.label)).not.toContain('Relay (SaaS)');
    expect(chrome.notices?.moreDemos).toHaveLength(6);
  });

  it('has the project, author, contact and privacy links', () => {
    expect(footerLinks()).toEqual([
      { href: 'https://www.loomwork.link', label: 'Built with Loomwork' },
      { href: 'https://github.com/sirforce/loomwork', label: 'Source code (AGPL-3.0)' },
      { href: 'https://brentferree.com/loomwork', label: 'Made by Brent Ferree' },
      { href: '/contact', label: 'Contact' },
      { href: '/privacy', label: 'Privacy' },
    ]);
    // on demos the project links are in the Loomwork panel
    expect(footerLinks({ demo: true }).map((l) => l.href)).toEqual(['/contact', '/privacy']);
  });

  it('describes every showcase demo for the "More demos" cards, matched by subdomain or by name', () => {
    expect(SHOWCASE_DEMO_INFO.map((d) => d.id)).toEqual(SHOWCASE_DEMOS.map((l) => new URL(l.href).host.split('.')[0]));
    expect(demoCards(SHOWCASE_DEMOS.slice(2, 3))).toEqual([
      { href: 'https://restaurant.loomwork.link', name: 'Harbor Table', description: 'Restaurant · Nuxt', colors: ['#1D3F55', '#E0844A'] },
    ]);
    expect(demoCards([{ label: 'Volta', href: 'http://localhost:4507' }])[0]).toMatchObject({ name: 'Volta One', description: 'Product launch · Astro' });
    expect(demoCards([{ label: 'Elsewhere', href: 'https://shop.example.com' }])[0]).toMatchObject({ name: 'Elsewhere', description: null, colors: null });
    const html = demoPanelHtml('<b>A & B</b>', [{ label: '"><script>', href: 'https://x.example/?a="b"' }]);
    expect(html).toContain('&lt;b&gt;A &amp; B&lt;/b&gt; is fictitious.');
    expect(html).not.toContain('<script>');
    expect(html).toContain('href="https://x.example/?a=&quot;b&quot;"');
  });

  it('adds the banner only on demos, footer links always, localized', () => {
    const demo = applySiteChrome(chrome, { demo: true });
    expect(demo.notices?.banner?.lead).toBe('DEMO');
    expect(demo.notices?.badge?.text).toBe('SAMPLE SITE');
    expect(demo.notices?.moreDemos).toHaveLength(6); // the showcase without this site
    expect(demo.notices?.panel).toMatch(/is fictitious\. Every page is managed in Loomwork/);
    expect(demo.notices?.panel?.match(/class="lw-demo-panel__card"/g)).toHaveLength(6);
    const real = applySiteChrome({ ...chrome, locale: 'fr' }, { demo: false, cookieSettings: true });
    expect(real.notices?.banner).toBeUndefined();
    expect(real.notices?.badge).toBeUndefined();
    expect(real.notices?.moreDemos).toBeUndefined();
    expect(real.notices?.panel).toBeUndefined();
    expect(real.notices?.footerLinks.map((l) => l.href)).toContain('/fr/privacy');
    expect(real.notices?.cookieSettings).toBe(true);
  });
});

describe('demo titles and JSON-LD', () => {
  it('suffixes titles once', () => {
    expect(demoTitle('Menu | Harbor Table')).toBe('Menu | Harbor Table (Loomwork demo)');
    expect(demoTitle(demoTitle('Menu'))).toBe('Menu (Loomwork demo)');
    expect(demoTitle(null)).toBeNull();
  });

  it('marks organization nodes as a fictitious demo business', () => {
    const seo = demoSeo(
      {
        title: 'Home | Harbor Table',
        description: 'x',
        canonical: 'https://harbortable.example/',
        robots: 'index, follow',
        open_graph: { title: 'Home', url: '/', type: 'website', image: null, image_alt: null, site_name: 'Harbor Table', locale: 'en' },
        twitter: { card: 'summary', site: null, title: 'Home', description: null, image: null },
        alternates: null,
        json_ld: [
          { '@type': 'WebSite', name: 'Harbor Table' },
          { '@type': 'Restaurant', '@id': 'https://harbortable.example/#organization', name: 'Harbor Table' },
          { '@graph': [{ '@type': 'Organization', name: 'Relay' }] },
        ],
      } as any,
      'Harbor Table'
    );
    expect(seo.title).toBe('Home | Harbor Table (Loomwork demo)');
    expect((seo.open_graph as any).title).toBe('Home (Loomwork demo)');
    expect((seo.twitter as any).title).toBe('Home (Loomwork demo)');
    const ld = seo.json_ld as any[];
    expect(ld[0].description).toBeUndefined();
    expect(ld[1].description).toMatch(/Harbor Table is a fictitious demo business/);
    expect(ld[2]['@graph'][0].description).toMatch(/Relay is a fictitious demo business/);
  });
});

describe('demo actions', () => {
  it('recognises made-up businesses and transactional buttons', () => {
    expect(isFictitiousHref('https://app.relayshifts.example/signup')).toBe(true);
    expect(isFictitiousHref('mailto:jobs@relayshifts.example')).toBe(true);
    expect(isFictitiousHref('https://www.loomwork.link')).toBe(false);
    expect(isFictitiousHref('/reservations')).toBe(false);
    expect(isTransactional('Book online', 'https://harbortable.example/reservations#book')).toBe(true);
    expect(isTransactional('Buy now', 'https://shop.real-store.com/buy')).toBe(true);
    expect(isTransactional('Reservations', '/reservations')).toBe(false);
    expect(isTransactional('Read the docs', 'https://docs.real.com')).toBe(false);
  });

  it('knows which content needs a notice', () => {
    for (const n of ['plans', 'dishes', 'menu-sections', 'events', 'pricing_table', 'reservation_widget', 'event_list', 'careers', 'products'])
      expect(needsNotice(n), n).toBe(true);
    for (const n of ['faqs', 'chefs', 'rich_text', 'quote', 'authors']) expect(needsNotice(n), n).toBe(false);
  });

  it('rewrites buy, book and sign-up links to /demo and adds notices', () => {
    const view: View = {
      kind: 'page',
      page: { slug: 'pricing' } as any,
      pageType: 'landing-page',
      hero: { title: 'Pricing', actions: [{ href: 'https://app.relayshifts.example/signup', label: 'Start free trial' }, { href: '/features', label: 'Features' }] },
      sections: [
        { type: 'pricing_table', core: false, fields: { heading: 'Plans', plans: [{ name: 'Team', cta_label: 'Start', cta_url: 'https://app.relayshifts.example/signup?plan=team' }] }, views: [] },
        { type: 'cta_banner', core: true, fields: { heading: 'Ready?', button_label: 'Sign up', button_url: 'https://app.relayshifts.example/signup' }, views: [] },
        { type: 'quote', core: true, fields: { quote: 'Great' }, views: [] },
      ],
      details: [{ type: 'link', key: 'booking_url', label: 'Booking', href: 'https://harbortable.example/book', text: 'Book' }],
      listings: [{ key: 'plans', title: 'Plans', mode: 'cards', cards: [{ href: 'https://x.example/', title: 'Team' }], inline: [] }],
      seo: { title: 'Pricing | Relay', json_ld: [] } as any,
    };
    const out = applyDemo(view, 'Relay') as Extract<View, { kind: 'page' }>;
    expect(out.hero.actions[0]!.href).toBe('/demo?action=Start%20free%20trial');
    expect(out.hero.actions[1]!.href).toBe('/features');
    expect(out.hero.notice).toBe(DEMO_NOTICE);
    expect(out.sections[0]!.notice).toBe(DEMO_NOTICE);
    expect(out.sections[0]!.fields.plans[0].cta_url).toBe('/demo?action=Start');
    expect(out.sections[1]!.fields.button_url).toBe('/demo?action=Sign%20up');
    expect(out.sections[1]!.notice).toBe(DEMO_NOTICE);
    expect(out.sections[2]!.notice).toBeUndefined();
    expect((out.details[0] as any).href).toBe('/demo?action=Book');
    expect(out.listings[0]!.notice).toBe(DEMO_NOTICE);
    expect(out.listings[0]!.cards[0]!.href).toBe('/demo?action=Team');
    expect(out.seo.title).toBe('Pricing | Relay (Loomwork demo)');
  });
});

// =============================================================================
// Analytics
// =============================================================================

describe('analytics providers', () => {
  it('enables only providers whose variables are set and valid', () => {
    expect(analyticsConfig({})).toEqual({});
    const all = analyticsConfig({
      POSTHOG_KEY: 'phc_abcdefgh123',
      LOOMWORK_SITE_ID: 'restaurant',
      GA4_MEASUREMENT_ID: 'g-abc1234',
      GTM_CONTAINER_ID: 'GTM-ABC123',
      PLAUSIBLE_DOMAIN: 'restaurant.loomwork.link',
      PLAUSIBLE_SRC: 'https://stats.example.org/js/script.js',
    });
    expect(all).toEqual({
      site: 'restaurant',
      posthog: { key: 'phc_abcdefgh123', host: 'https://us.i.posthog.com' },
      plausible: { domain: 'restaurant.loomwork.link', src: 'https://stats.example.org/js/script.js' },
      ga4: { id: 'G-ABC1234' },
      gtm: { id: 'GTM-ABC123' },
    });
    expect(analyticsConfig({ POSTHOG_KEY: 'phc_abcdefgh123', POSTHOG_HOST: 'https://eu.i.posthog.com/' }).posthog?.host).toBe('https://eu.i.posthog.com');
    // Values that could break out of a script are ignored.
    expect(analyticsConfig({ GA4_MEASUREMENT_ID: "G-1');alert(1)//", GTM_CONTAINER_ID: 'x', PLAUSIBLE_DOMAIN: '"><script>', POSTHOG_KEY: 'a b' })).toEqual({});
    expect(analyticsConfig({ POSTHOG_KEY: 'phc_abcdefgh123', POSTHOG_HOST: 'javascript:alert(1)' }).posthog?.host).toBe('https://us.i.posthog.com');
  });

  it('needs consent only for GA4 and GTM', () => {
    expect(needsConsent(analyticsConfig({ POSTHOG_KEY: 'phc_abcdefgh123', PLAUSIBLE_DOMAIN: 'a.example.com' }))).toBe(false);
    expect(needsConsent(analyticsConfig({ GA4_MEASUREMENT_ID: 'G-ABC1234' }))).toBe(true);
    expect(needsConsent(analyticsConfig({ GTM_CONTAINER_ID: 'GTM-ABC123' }))).toBe(true);
  });

  it('PostHog runs cookieless with a site property', () => {
    expect(posthogOptions({})).toBeNull();
    const ph = posthogOptions(analyticsConfig({ POSTHOG_KEY: 'phc_abcdefgh123', LOOMWORK_SITE_ID: 'saas' }))!;
    expect(ph.key).toBe('phc_abcdefgh123');
    expect(ph.options).toMatchObject({
      api_host: 'https://us.i.posthog.com',
      cookieless_mode: 'always',
      persistence: 'memory',
      person_profiles: 'identified_only',
      capture_pageview: 'history_change',
      disable_session_recording: true,
      autocapture: false,
    });
    expect(ph.superProperties).toEqual({ site: 'saas' });
  });
});

describe('consent', () => {
  const google = analyticsConfig({ GA4_MEASUREMENT_ID: 'G-ABC1234', GTM_CONTAINER_ID: 'GTM-ABC123' });

  it('reads and writes the consent cookie', () => {
    expect(readConsent('a=1; lw_consent=granted; b=2')).toBe('granted');
    expect(readConsent('lw_consent=denied')).toBe('denied');
    expect(readConsent('lw_consent=maybe')).toBe('unset');
    expect(readConsent(undefined)).toBe('unset');
    expect(consentCookie('granted')).toMatch(/^lw_consent=granted; Path=\/; Max-Age=\d+; SameSite=Lax; Secure$/);
  });

  it('puts Consent Mode defaults (denied) first and no Google scripts before consent', () => {
    for (const consent of ['unset', 'denied'] as const) {
      const { scripts, gtmNoscript } = analyticsHead(google, consent);
      expect(scripts.map((s) => s.id)).toEqual(['lw-consent-default']);
      const inline = scripts[0]!.inline!;
      expect(inline).toContain("gtag('consent','default'");
      for (const k of ['ad_storage', 'analytics_storage', 'ad_user_data', 'ad_personalization']) expect(inline).toContain(`"${k}":"denied"`);
      expect(inline).not.toContain("'update'");
      expect(JSON.stringify(scripts)).not.toContain('googletagmanager.com');
      expect(gtmNoscript).toBeUndefined();
    }
  });

  it('loads GA4 and GTM after consent', () => {
    const { scripts, gtmNoscript } = analyticsHead({ ...google, site: 'coffee' }, 'granted');
    expect(scripts.map((s) => s.id)).toEqual(['lw-consent-default', 'lw-ga4', 'lw-ga4-config', 'lw-gtm']);
    expect(scripts[0]!.inline).toContain("gtag('consent','update'");
    expect(scripts[1]!.src).toBe('https://www.googletagmanager.com/gtag/js?id=G-ABC1234');
    expect(scripts[2]!.inline).toContain('"send_page_view":false');
    expect(scripts[2]!.inline).toContain('"site":"coffee"');
    expect(scripts[3]!.inline).toContain("'GTM-ABC123'");
    expect(gtmNoscript).toBe('https://www.googletagmanager.com/ns.html?id=GTM-ABC123');
  });

  it('cookieless providers need no consent defaults', () => {
    const { scripts } = analyticsHead(analyticsConfig({ PLAUSIBLE_DOMAIN: 'a.example.com', POSTHOG_KEY: 'phc_abcdefgh123' }), 'unset');
    expect(scripts.map((s) => s.id)).toEqual(['lw-plausible', 'lw-plausible-queue']);
    expect(scripts[0]).toMatchObject({ src: 'https://plausible.io/js/script.js', attrs: { 'data-domain': 'a.example.com' } });
    expect(analyticsHead({}, 'granted').scripts).toEqual([]);
  });
});

describe('track()', () => {
  it('fans out to every enabled provider with the site property', () => {
    const cfg = analyticsConfig({ POSTHOG_KEY: 'phc_abcdefgh123', PLAUSIBLE_DOMAIN: 'a.example.com', GA4_MEASUREMENT_ID: 'G-ABC1234', GTM_CONTAINER_ID: 'GTM-ABC123', LOOMWORK_SITE_ID: 'coffee' });
    const posthog = { capture: vi.fn() };
    const win = { gtag: vi.fn(), plausible: vi.fn(), dataLayer: [] as unknown[] };
    const track = createTracker(sinksFor(cfg, win, posthog), cfg.site);
    track('form_submit', { form: 'contact' });
    expect(posthog.capture).toHaveBeenCalledWith('form_submit', { site: 'coffee', form: 'contact' });
    expect(win.plausible).toHaveBeenCalledWith('form_submit', { props: { site: 'coffee', form: 'contact' } });
    expect(win.gtag).toHaveBeenCalledWith('event', 'form_submit', { site: 'coffee', form: 'contact' });
    expect(win.dataLayer).toEqual([{ event: 'form_submit', site: 'coffee', form: 'contact' }]);
  });

  it('sends to nothing when nothing is enabled, and survives a failing provider', () => {
    expect(sinksFor({}, { gtag: vi.fn() })).toEqual([]);
    const ok = vi.fn();
    createTracker([() => { throw new Error('blocked'); }, ok])('x');
    expect(ok).toHaveBeenCalled();
  });

  it('pushes page views for GA4 and GTM on client-side navigation', () => {
    const win = { gtag: vi.fn(), dataLayer: [] as unknown[] };
    pageView(analyticsConfig({ GA4_MEASUREMENT_ID: 'G-ABC1234', GTM_CONTAINER_ID: 'GTM-ABC123' }), win, 'https://a.example.com/menu?x=1', 'Menu');
    expect(win.gtag).toHaveBeenCalledWith('event', 'page_view', expect.objectContaining({ page_path: '/menu', page_title: 'Menu' }));
    expect(win.dataLayer[0]).toMatchObject({ event: 'page_view', page_path: '/menu' });
  });
});

// =============================================================================
// Built-in pages and privacy
// =============================================================================

describe('site settings and built-in pages', () => {
  it('reads public settings from the environment', () => {
    expect(publicSiteConfig({})).toEqual({ demo: false, analytics: {} });
    expect(publicSiteConfig({ LOOMWORK_DEMO: 'true', TURNSTILE_SITE_KEY: '0x4AAAAAAA_test' })).toMatchObject({ demo: true, turnstileSiteKey: '0x4AAAAAAA_test' });
  });

  it('maps paths to built-in pages', () => {
    expect(builtinFor('/contact', false)).toEqual({ page: 'contact', formKey: 'contact' });
    expect(builtinFor('/privacy/', false)).toEqual({ page: 'privacy' });
    expect(builtinFor('/demo', false)).toBeNull();
    expect(builtinFor('/demo', true)).toEqual({ page: 'demo' });
    expect(builtinFor('/forms/catering-inquiry', false)).toEqual({ page: 'form', formKey: 'catering-inquiry' });
    expect(builtinFor('/forms/Bad_Key!', false)).toBeNull();
    expect(builtinFor('/menu', true)).toBeNull();
  });

  it('privacy lists only enabled providers', () => {
    const text = (s: ReturnType<typeof privacySections>) => JSON.stringify(s);
    const none = text(privacySections({ siteName: 'X', demo: false, analytics: {}, turnstile: false }));
    expect(none).not.toMatch(/PostHog|Plausible|Google|Turnstile/);
    expect(none).toContain('No cookies');
    expect(none).toContain('12 months');
    expect(none).toContain('info@loomwork.link');
    const ph = privacySections({ siteName: 'Harbor Table', demo: true, analytics: analyticsConfig({ POSTHOG_KEY: 'phc_abcdefgh123' }), turnstile: true });
    expect(text(ph)).toContain('PostHog');
    expect(text(ph)).toContain('without cookies or browser storage');
    expect(text(ph)).toContain('one-way hash of your IP address and browser string');
    expect(text(ph)).toContain('salt that changes every day');
    expect(text(ph)).toContain('No profile is created');
    expect(text(ph)).toContain('Cloudflare Turnstile');
    expect(text(ph)).toContain('run by Brent Ferree for the Loomwork project');
    expect(text(ph)).toContain('emailed to the Loomwork team');
    expect(text(ph)).toContain('not sold');
    expect(text(ph)).not.toMatch(/Google|Plausible/);
    const g = text(privacySections({ siteName: 'X', demo: false, analytics: analyticsConfig({ GA4_MEASUREMENT_ID: 'G-ABC1234' }), turnstile: false }));
    expect(g).toContain('Google Analytics');
    expect(g).toContain('No cookies without your consent');
    expect(analyticsProviders(analyticsConfig({ GTM_CONTAINER_ID: 'GTM-ABC123' })).map((p) => p.name)).toEqual(['Google Tag Manager']);
  });

  it('the demo page names the action', () => {
    expect(demoSections('Relay', 'Start free trial')[0]!.paragraphs[0]).toContain('"Start free trial" would take you');
  });
});

describe('resolvePage against the Harbor Table sample', () => {
  const pack = loadPack('harbor-table');
  let loader: Loader;
  beforeAll(() => {
    vi.stubGlobal('fetch', fakeApi(pack).fetch);
    loader = createLoader({ apiUrl: API, readToken: TOKEN });
  });
  afterAll(() => vi.unstubAllGlobals());
  const catering = toFormPayload({
    key: 'catering-inquiry',
    name: 'Catering inquiry',
    definition: { fields: [{ key: 'email', type: 'email' }, { key: 'note', type: 'long_text', admin_only: true }] },
    settings: { turnstile: true, closed: false },
    started_token: 'tok',
  });
  const getForm = async (key: string) => (key === 'catering-inquiry' ? catering : null);
  const demo = publicSiteConfig({ LOOMWORK_DEMO: 'true' });

  it('renders the CMS contact page with the fallback contact form', async () => {
    const r = await resolvePage('/contact', { load: (p) => loader.load(p), getForm, config: demo });
    expect(r.view.kind).toBe('page');
    expect(r.forms.contact?.legacy).toBe(true);
    expect(r.chrome.notices?.banner).toBeDefined();
    expect('seo' in r.view && r.view.seo.title).toMatch(/\(Loomwork demo\)$/);
  });

  it('adds /privacy, /demo and /forms/<key> when the CMS has no such page', async () => {
    const privacy = await resolvePage('/privacy', { load: (p) => loader.load(p), getForm, config: demo });
    expect(privacy.view).toMatchObject({ kind: 'builtin', page: 'privacy' });
    const demoPage = await resolvePage('/demo', { load: (p) => loader.load(p), getForm, config: demo });
    expect(demoPage.view).toMatchObject({ kind: 'builtin', page: 'demo' });
    expect((demoPage.view as any).seo.robots).toMatch(/noindex/);
    const form = await resolvePage('/forms/catering-inquiry', { load: (p) => loader.load(p), getForm, config: demo });
    expect(form.view).toMatchObject({ kind: 'builtin', page: 'form', formKey: 'catering-inquiry' });
    expect(form.forms['catering-inquiry']?.definition.fields.map((f) => f.key)).toEqual(['email']);
    const missing = await resolvePage('/forms/nope', { load: (p) => loader.load(p), getForm, config: demo });
    expect(missing.view.kind).toBe('notfound');
    const notDemo = await resolvePage('/demo', { load: (p) => loader.load(p), getForm, config: publicSiteConfig({}) });
    expect(notDemo.view.kind).toBe('notfound');
  });

  it('links the catering inquiry from events and private dining, when it exists', async () => {
    const events = await resolvePage('/events', { load: (p) => loader.load(p), getForm, config: demo });
    expect(events.formLinks).toEqual([{ key: 'catering-inquiry', name: 'Catering inquiry', href: '/forms/catering-inquiry' }]);
    const none = await resolvePage('/events', { load: (p) => loader.load(p), getForm: async () => null, config: demo });
    expect(none.formLinks).toEqual([]);
  });

  it('marks menus and booking calls to action on demos only', async () => {
    const res = await resolvePage('/reservations', { load: (p) => loader.load(p), getForm, config: demo });
    const v = res.view as Extract<View, { kind: 'page' }>;
    expect(v.hero.actions.find((a) => a.label === 'Book online')?.href).toMatch(/^\/demo\?action=/);
    expect(v.sections.find((s) => s.type === 'reservation_widget')?.notice).toBe(DEMO_NOTICE);
    const real = await resolvePage('/reservations', { load: (p) => loader.load(p), getForm, config: publicSiteConfig({}) });
    const rv = real.view as Extract<View, { kind: 'page' }>;
    expect(rv.hero.actions.find((a) => a.label === 'Book online')?.href).toBe('https://harbortable.example/reservations#book');
    expect(rv.sections.some((s) => s.notice)).toBe(false);
    expect(rv.seo.title).not.toMatch(/Loomwork demo/);
  });

  it('survives a forms API that is down', async () => {
    const r = await resolvePage('/contact', { load: (p) => loader.load(p), getForm: async () => { throw new Error('down'); }, config: demo });
    expect(r.forms.contact?.legacy).toBe(true);
  });
});

// =============================================================================
// Form renderer state
// =============================================================================

const catering: FormDefinition = {
  version: 1,
  layout: 'steps',
  fields: [
    { key: 'name', type: 'short_text', label: 'Name', required: true },
    { key: 'email', type: 'email', label: 'Email', required: true },
    {
      key: 'topic', type: 'single_choice', label: 'Topic', required: true,
      options: [{ value: 'catering', label: 'Catering' }, { value: 'other', label: 'Something else' }],
    },
    { key: 'guests', type: 'number', label: 'Guests', required: true, validation: { min: 1, max: 500 }, show_if: { all: [{ field: 'topic', op: 'eq', value: 'catering' }] } },
    { key: 'extras', type: 'number', label: 'Extras' },
    { key: 'estimate', type: 'calculation', formula: 'round({guests} * 45 + {extras}, 0)' },
    { key: 'cv', type: 'file', label: 'Menu', required: true },
    { key: 'utm_source', type: 'hidden', source: 'query' },
    { key: 'details', type: 'long_text', label: 'Details' },
  ],
  steps: [
    { id: 'who', fields: ['name', 'email'] },
    { id: 'what', fields: ['topic', 'guests', 'extras', 'cv'], next: [{ when: { all: [{ field: 'topic', op: 'eq', value: 'other' }] }, goto: 'end-general' }] },
    { id: 'more', fields: ['details'] },
  ],
  endings: [
    { id: 'end-catering', title: 'Thanks!', message: 'Our events team replies within a day.', when: { all: [{ field: 'topic', op: 'eq', value: 'catering' }] } },
    { id: 'end-general', title: 'Thanks!', message: "We'll be in touch." },
  ],
};

describe('form renderer state', () => {
  it('starts on the first step, with hidden fields from the query and prefill of choices', () => {
    const s = initialState(catering, new URLSearchParams('utm_source=ads&topic=Something%20else'));
    expect(s.step).toBe('who');
    expect(s.hidden).toEqual({ utm_source: 'ads' });
    expect(s.answers.topic).toBe('other');
    expect(stepFields(catering, s).map((f) => f.key)).toEqual(['name', 'email']);
    expect(progress(catering, s)).toEqual({ index: 1, total: 2 });
  });

  it('validates a step before moving on, and reports the first error to focus', () => {
    let s = initialState(catering);
    const r = advance(catering, s);
    expect(r.type).toBe('invalid');
    if (r.type !== 'invalid') return;
    expect(r.focus).toBe('name');
    expect(Object.keys(r.state.errors)).toEqual(['name', 'email']);
    s = answer(r.state, 'name', 'Ada');
    expect(s.errors.name).toBeUndefined();
    expect(s.started).toBe(true);
    s = answer(s, 'email', 'not-an-email');
    const r2 = advance(catering, s);
    expect(r2.type === 'invalid' && r2.focus).toBe('email');
  });

  it('shows conditional fields, computes calculations and skips file fields in validation', () => {
    let s = answer(answer(initialState(catering), 'name', 'Ada'), 'email', 'ada@example.com');
    const r = advance(catering, s);
    expect(r.type).toBe('step');
    s = r.state;
    expect(s.step).toBe('what');
    expect(stepFields(catering, s).map((f) => f.key)).toEqual(['topic', 'extras', 'cv']);
    s = answer(s, 'topic', 'catering');
    expect(stepFields(catering, s).map((f) => f.key)).toEqual(['topic', 'guests', 'extras', 'cv']);
    s = answer(answer(s, 'guests', 20), 'extras', 50);
    expect(calculations(catering, s).estimate).toBe(950);
    expect(progress(catering, s)).toEqual({ index: 2, total: 3 });
    expect(isLastStep(catering, s)).toBe(false);
    const r2 = advance(catering, s);
    expect(r2.type).toBe('step');
    expect(r2.state.step).toBe('more');
    expect(isLastStep(catering, r2.state)).toBe(true);
    expect(advance(catering, r2.state).type).toBe('submit');
    expect(back(r2.state).step).toBe('what');
    expect(back(back(r2.state)).step).toBe('who');
  });

  it('follows jump rules to an ending', () => {
    let s = answer(answer(initialState(catering), 'name', 'Ada'), 'email', 'ada@example.com');
    s = advance(catering, s).state;
    s = answer(s, 'topic', 'other');
    expect(isLastStep(catering, s)).toBe(true);
    const r = advance(catering, s);
    expect(r).toMatchObject({ type: 'submit', ending: 'end-general' });
    expect(endingToShow(catering, s).message).toBe("We'll be in touch.");
    expect(endingToShow(catering, s, { id: 'x', title: 'From the API' }).title).toBe('From the API');
  });

  it('builds the payload: visible answers only, hidden values, extras', () => {
    let s = initialState(catering, { utm_source: 'news' });
    s = answer(answer(answer(answer(s, 'name', 'Ada'), 'email', 'ada@example.com'), 'topic', 'other'), 'guests', 99);
    const body = submission(catering, s, { page_url: 'https://x.example/contact', website: '' });
    expect(body.answers).toEqual({ name: 'Ada', email: 'ada@example.com', topic: 'other' });
    expect(body.hidden).toEqual({ utm_source: 'news' });
    expect(body.page_url).toBe('https://x.example/contact');
  });

  it('moves to the step holding the first server error', () => {
    let s = answer(answer(initialState(catering), 'name', 'Ada'), 'email', 'ada@example.com');
    s = advance(catering, s).state;
    s = advance(catering, answer(answer(s, 'topic', 'catering'), 'guests', 3)).state;
    const { state, focus } = withServerErrors(catering, s, { email: 'Address bounced' });
    expect(state.step).toBe('who');
    expect(state.history).toEqual([]);
    expect(focus).toBe('email');
    expect(state.errors.email).toBe('Address bounced');
  });

  it('the fallback contact form is a single page with name, email and message', () => {
    const f = fallbackContactForm(['Private dining', 'Press']);
    expect(f.legacy).toBe(true);
    expect(f.definition.layout).toBe('single');
    expect(f.definition.fields.map((x) => x.key)).toEqual(['name', 'email', 'topic', 'message']);
    const s = initialState(f.definition, { topic: 'private-dining' });
    expect(s.answers.topic).toBe('private-dining');
    expect(isLastStep(f.definition, s)).toBe(true);
    const r = advance(f.definition, s);
    expect(r.type === 'invalid' && Object.keys(r.state.errors)).toEqual(['name', 'email', 'message']);
  });
});

// =============================================================================
// The site's submit route
// =============================================================================

class ApiError extends Error {
  constructor(readonly status: number, readonly code: string | undefined, readonly body: unknown) {
    super(code);
  }
}

describe('submit route', () => {
  it('forwards builder answers with the server-held client and returns the ending', async () => {
    const submit = vi.fn(async () => ({ received: true, ending: { id: 'e', title: 'Thanks!', message: 'Soon.' } }));
    const r = await submitForm({ submit }, 'catering-inquiry', {
      answers: { name: 'Ada' }, hidden: { utm_source: 'ads', bad: 3 }, page_url: 'https://x.example/', started_token: 'st', turnstile_token: 'tt', website: '', extra: 'ignored',
    });
    expect(r).toEqual({ status: 200, body: { ok: true, ending: { id: 'e', title: 'Thanks!', message: 'Soon.' } } });
    expect(submit).toHaveBeenCalledWith('catering-inquiry', {
      answers: { name: 'Ada' }, hidden: { utm_source: 'ads' }, started_token: 'st', page_url: 'https://x.example/', turnstile_token: 'tt', website: '',
    });
  });

  it('passes the honeypot through untouched', async () => {
    const submit = vi.fn(async (_key: string, _body: unknown) => ({ received: true }));
    const r = await submitForm({ submit }, 'contact', { answers: { name: 'Bot' }, website: 'http://spam.example' });
    expect(r.status).toBe(200);
    expect(submit.mock.calls[0]![1]).toMatchObject({ website: 'http://spam.example' });
  });

  it('sends the legacy body for the built-in contact form', async () => {
    const submit = vi.fn(async () => ({ received: true }));
    await submitForm({ submit }, 'contact', {
      legacy: true, answers: { name: 'Ada', email: 'ada@example.com', message: 'Hello', topic: 'press' }, page_url: 'https://x.example/contact', turnstile_token: 'tt', website: '',
    });
    expect(submit).toHaveBeenCalledWith('contact', {
      name: 'Ada', email: 'ada@example.com', message: 'Hello', fields: { topic: 'press' }, page_url: 'https://x.example/contact', turnstile_token: 'tt', website: '',
    });
  });

  it('passes on the visitor (address and browser), so the API rate-limits and records them, not the site server', async () => {
    const submit = vi.fn(async (_key: string, _body: unknown, _visitor?: unknown) => ({ received: true }));
    // Right-most XFF hop (default trusted proxy hops = 1); the left-most is client-controlled and must not win.
    const h: Record<string, string> = { 'x-forwarded-for': '198.51.100.1, 203.0.113.9', 'user-agent': 'Mozilla/5.0 Firefox/128.0' };
    const visitor = formVisitor((k) => h[k]);
    expect(visitor).toEqual({ visitorIp: '203.0.113.9', visitorUserAgent: 'Mozilla/5.0 Firefox/128.0' });
    await submitForm({ submit }, 'contact', { answers: { name: 'Ada' } }, visitor);
    expect(submit.mock.calls[0]![2]).toEqual(visitor);
    expect(formVisitor((k) => ({ 'x-forwarded-for': '<script>' })[k])).toEqual({});
    expect(formVisitor((k) => ({ 'cf-connecting-ip': '198.51.100.9', 'x-forwarded-for': '203.0.113.9' })[k])).toEqual({
      visitorIp: '203.0.113.9',
    });
  });

  it('rejects bad keys and bodies without calling the API', async () => {
    const submit = vi.fn();
    expect((await submitForm({ submit }, '../admin', { answers: {} })).status).toBe(404);
    expect((await submitForm({ submit }, 'contact', null)).status).toBe(400);
    expect((await submitForm({ submit }, 'contact', { answers: [] })).status).toBe(400);
    expect(submit).not.toHaveBeenCalled();
  });

  it('maps API errors to field errors and friendly messages', async () => {
    const fails = (e: unknown) => submitForm({ submit: async () => { throw e; } }, 'contact', { answers: {} });
    const v = await fails(new ApiError(422, 'VALIDATION_ERROR', { code: 'VALIDATION_ERROR', details: { errors: { email: ['Please enter a valid email address'], guests: 'Must be at least 1' } } }));
    expect(v).toEqual({ status: 422, body: { ok: false, code: 'VALIDATION_ERROR', message: 'Please check the highlighted fields.', errors: { email: 'Please enter a valid email address', guests: 'Must be at least 1' } } });
    expect((await fails(new ApiError(403, 'TURNSTILE_FAILED', {}))).body).toMatchObject({ code: 'TURNSTILE_FAILED', message: expect.stringMatching(/spam check/) });
    expect((await fails(new ApiError(409, 'FORM_CLOSED', {}))).body).toMatchObject({ code: 'FORM_CLOSED', message: expect.stringMatching(/closed/) });
    expect((await fails(new ApiError(429, 'RATE_LIMITED', {}))).status).toBe(429);
    expect((await fails(new Error('ECONNREFUSED'))).status).toBe(502);
    expect(mapSubmitError(new ApiError(404, 'NOT_FOUND', {})).status).toBe(404);
  });
});
