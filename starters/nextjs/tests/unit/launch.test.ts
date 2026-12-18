/**
 * Launch features in the shared core (spec 052/053): demo notices, CMS forms (state machine, markup, submit
 * proxy), analytics providers and consent, and the privacy page. Identical in the Next.js and Astro starters.
 */
import { describe, expect, it, vi } from 'vitest';
import type { FormDefinition } from '@loomwork-cms/forms';
import {
  applyDemo,
  DEMO_NOTICE,
  DEMO_PATH,
  demoBanner,
  demoBannerText,
  demoCards,
  demoFooterLinks,
  demoPanelHtml,
  moreDemos,
  SHOWCASE_DEMO_INFO,
  withoutSite,
  parseDemoLinks,
  SAMPLE_BADGE,
  SHOWCASE_DEMOS,
  demoLink,
  demoSeo,
  demoTitle,
  footerLinks,
  isDemo,
  sectionNeedsNotice,
} from '@/lib/loomwork/demo';
import { siteChrome } from '@/lib/loomwork/site-pages';
import {
  calculations,
  currentStep,
  FALLBACK_CONTACT,
  fieldErrors,
  goBack,
  goNext,
  handleEvent,
  handleFormDefinition,
  handleSubmit,
  hiddenFromQuery,
  initialState,
  isLastStep,
  loadForm,
  mapSubmitError,
  progress,
  setAnswer,
  shownOnStep,
  submission,
  withServerErrors,
  forwardHeaders,
  type FormsClient,
  type FormState,
} from '@/lib/loomwork/forms';
import { fieldHtml, formHtml } from '@/lib/loomwork/form-html';
import {
  allowedProviders,
  analyticsConfig,
  CONSENT_DEFAULTS,
  consentCookie,
  createTracker,
  enabledProviders,
  googleBootstrap,
  needsConsent,
  posthogOptions,
  providerScripts,
  readConsent,
  siteConfig,
} from '@/lib/loomwork/analytics';
import { demoDoc, privacyDoc, type SiteDoc } from '@/lib/loomwork/privacy';
import { buildPageModel } from '@/lib/loomwork/page-model';
import { resolveRoute } from '@/lib/loomwork/routing';
import { itemPath } from '@/lib/loomwork/site-index';
import { fixture } from '../fixtures';

// =============================================================================
// Demo notices
// =============================================================================

describe('demo notices', () => {
  it('reads LOOMWORK_DEMO', () => {
    expect(isDemo('true')).toBe(true);
    expect(isDemo('1')).toBe(true);
    expect(isDemo('false')).toBe(false);
    expect(isDemo(undefined)).toBe(false);
    expect(isDemo('')).toBe(false);
  });

  it('has the exact demo bar wording and the sample pill', () => {
    expect(demoBannerText('Ember & Oak')).toBe('DEMO · Ember & Oak is a fictional business. Nothing here is real or for sale. · Built with Loomwork →');
    expect(demoBanner('Ember & Oak').link).toEqual({ href: 'https://www.loomwork.link', label: 'Built with Loomwork →' });
    expect(SAMPLE_BADGE).toEqual({ href: 'https://www.loomwork.link', label: 'SAMPLE SITE' });
    expect(DEMO_NOTICE).toBe('Fictitious, for demonstration only');
  });

  it('links demo footers to loomwork.link, the demo gallery, the source and the project page', () => {
    expect(demoFooterLinks().map((l) => l.href)).toEqual([
      'https://www.loomwork.link',
      'https://www.loomwork.link/demos/',
      'https://github.com/sirforce/loomwork',
      'https://brentferree.com/loomwork',
    ]);
  });

  it('parses LOOMWORK_DEMO_LINKS and falls back to the seven showcase demos, without the current site', () => {
    expect(parseDemoLinks(undefined)).toBeNull();
    expect(parseDemoLinks('  ')).toBeNull();
    expect(parseDemoLinks('Coffee|https://coffee.example, Bad entry ,NoUrl|, Js|javascript:alert(1),Travel|http://travel.example/x')).toEqual([
      { label: 'Coffee', href: 'https://coffee.example' },
      { label: 'Travel', href: 'http://travel.example/x' },
    ]);
    expect(SHOWCASE_DEMOS).toHaveLength(7);
    expect(SHOWCASE_DEMOS.map((l) => new URL(l.href).host)).toEqual([
      'coffee.loomwork.link',
      'travel.loomwork.link',
      'restaurant.loomwork.link',
      'saas.loomwork.link',
      'agency.loomwork.link',
      'dj.loomwork.link',
      'launch.loomwork.link',
    ]);
    const others = moreDemos(undefined, 'https://launch.loomwork.link/');
    expect(others).toHaveLength(6);
    expect(others.some((l) => l.href.includes('launch.'))).toBe(false);
    expect(moreDemos('A|https://a.example,B|https://b.example', 'https://a.example')).toEqual([{ label: 'B', href: 'https://b.example' }]);
    expect(moreDemos(undefined, 'not a url')).toHaveLength(7);
  });

  it('"More demos" leaves out this site whatever SITE_URL is: by LOOMWORK_SITE_ID or by the site name', async () => {
    // A local copy (SITE_URL is localhost): the id is the demo's subdomain
    expect(moreDemos(undefined, 'http://localhost:4509', { siteId: 'coffee' }).map((l) => l.href)).not.toContain('https://coffee.loomwork.link');
    expect(moreDemos('A|https://a.example.com,B|https://b.example.com', 'http://localhost:1', { siteId: 'a' })).toEqual([{ label: 'B', href: 'https://b.example.com' }]);
    // The name: "Ember & Oak Coffee" is "Ember & Oak (coffee)", "Volta" is "Volta One (product launch)"
    expect(withoutSite(SHOWCASE_DEMOS, { siteName: 'Ember & Oak Coffee' }).map((l) => l.label)).not.toContain('Ember & Oak (coffee)');
    expect(withoutSite(SHOWCASE_DEMOS, { siteName: 'Volta' }).map((l) => l.label)).not.toContain('Volta One (product launch)');
    expect(withoutSite(SHOWCASE_DEMOS, { siteName: 'Relay' })).toHaveLength(6);
    expect(withoutSite(SHOWCASE_DEMOS, { siteName: 'Loomwork' })).toHaveLength(7);
    // Page models and site pages use the CMS site name
    const f = fixture('ember-and-oak');
    const page = applyDemo((await buildPageModel(f.index, resolveRoute(f.index, '/about')!, f.ds))!, f.index);
    expect(page.chrome.moreDemos?.map((l) => l.label)).not.toContain('Ember & Oak (coffee)');
    expect(page.chrome.moreDemos).toHaveLength(6);
    expect(siteChrome(f.index, '/contact', true).moreDemos).toHaveLength(6);
  });

  it('links the footer to Loomwork, the source, the author, contact and privacy', () => {
    expect(footerLinks().map((l) => [l.label, l.href])).toEqual([
      ['Built with Loomwork', 'https://www.loomwork.link'],
      ['Source code (AGPL-3.0)', 'https://github.com/sirforce/loomwork'],
      ['Made by Brent Ferree', 'https://brentferree.com/loomwork'],
      ['Contact', '/contact'],
      ['Privacy', '/privacy'],
    ]);
  });

  it('moves the Loomwork links out of demo footers (they are in the Loomwork panel)', () => {
    expect(footerLinks({ demo: true }).map((l) => l.href)).toEqual(['/contact', '/privacy']);
  });

  it('describes every showcase demo for the "More demos" cards, matched by subdomain or by name', () => {
    expect(SHOWCASE_DEMO_INFO.map((d) => d.id)).toEqual(SHOWCASE_DEMOS.map((l) => new URL(l.href).host.split('.')[0]));
    for (const d of SHOWCASE_DEMO_INFO) for (const c of d.colors) expect(c).toMatch(/^#[0-9A-F]{6}$/i);
    expect(demoCards(SHOWCASE_DEMOS.slice(0, 1))).toEqual([
      { href: 'https://coffee.loomwork.link', name: 'Ember & Oak', description: 'Coffee roaster · Next.js', colors: ['#6B2A1A', '#E39B3C'] },
    ]);
    // local and preview links (LOOMWORK_DEMO_LINKS) are matched by name
    expect(demoCards([{ label: 'Volta', href: 'http://localhost:4507' }])[0]).toMatchObject({ href: 'http://localhost:4507', name: 'Volta One', description: 'Product launch · Astro' });
    expect(demoCards([{ label: 'Elsewhere (shop)', href: 'https://shop.example.com' }])).toEqual([{ href: 'https://shop.example.com', name: 'Elsewhere', description: null, colors: null }]);
  });

  it('escapes names and links in the panel markup', () => {
    const html = demoPanelHtml('<b>A & B</b>', [{ label: '"><script>', href: 'https://x.example/?a="b"' }]);
    expect(html).toContain('&lt;b&gt;A &amp; B&lt;/b&gt; is fictitious.');
    expect(html).not.toContain('<script>');
    expect(html).toContain('href="https://x.example/?a=&quot;b&quot;"');
    expect(demoPanelHtml('A', [])).not.toContain('More demos');
  });

  it('suffixes titles once and marks organizations in JSON-LD as fictitious', () => {
    expect(demoTitle('Shop | Ember & Oak')).toBe('Shop | Ember & Oak (Loomwork demo)');
    expect(demoTitle(demoTitle('A'))).toBe('A (Loomwork demo)');
    const seo = demoSeo(
      {
        title: 'Shop',
        open_graph: { title: 'Shop' },
        twitter: { title: 'Shop' },
        meta_tags: [{ property: 'og:title', content: 'Shop' }, { name: 'description', content: 'd' }],
        json_ld: [
          { '@type': 'CafeOrCoffeeShop', '@id': 'https://x/#organization', name: 'Ember & Oak' },
          { '@type': 'BlogPosting', publisher: { '@type': 'Organization', name: 'Ember & Oak' } },
          { '@type': 'WebSite', name: 'Ember & Oak' },
        ],
      },
      'Ember & Oak'
    );
    expect(seo.title).toBe('Shop (Loomwork demo)');
    expect(seo.open_graph?.title).toBe('Shop (Loomwork demo)');
    expect(seo.twitter?.title).toBe('Shop (Loomwork demo)');
    expect(seo.meta_tags?.[0]?.content).toBe('Shop (Loomwork demo)');
    expect(seo.meta_tags?.[1]?.content).toBe('d');
    expect(String(seo.json_ld?.[0]?.description)).toMatch(/fictitious business, shown as a demo of Loomwork/);
    expect(String((seo.json_ld?.[1]?.publisher as Record<string, unknown>).description)).toMatch(/fictitious/);
    expect(seo.json_ld?.[2]?.description).toBeUndefined();
  });

  it('sends buy, book and sign-up buttons to the demo page unless they lead to a real page of the site', () => {
    const f = fixture('ember-and-oak');
    expect(demoLink({ href: '/subscriptions/start', label: 'Start a subscription' }, f.index).href).toBe(DEMO_PATH);
    expect(demoLink({ href: 'https://shop.example/cart', label: 'Buy now' }, f.index).href).toBe(DEMO_PATH);
    expect(demoLink({ href: '/subscriptions', label: 'Subscribe and save 10%' }, f.index).href).toBe('/subscriptions');
    expect(demoLink({ href: '/contact', label: 'Book a tasting' }, f.index).href).toBe('/contact');
    expect(demoLink({ href: '/about', label: 'Our story' }, f.index).href).toBe('/about');
  });

  it('flags product, price, menu, plan and sign-up sections', () => {
    expect(sectionNeedsNotice({ type: 'generic', component: 'product_highlight', fields: [] })).toBe(true);
    expect(sectionNeedsNotice({ type: 'generic', component: 'signup_form', fields: [] })).toBe(true);
    expect(sectionNeedsNotice({ type: 'stats', heading: 'Minimums and pricing', items: [{ value: 'From $13.50', label: 'per kg' }] })).toBe(true);
    expect(sectionNeedsNotice({ type: 'cta_banner', heading: 'Never run out', button: { href: '/subscriptions', label: 'Start a subscription' } })).toBe(true);
    expect(sectionNeedsNotice({ type: 'quote', quote: 'Lovely people', attribution: 'A' })).toBe(false);
    expect(sectionNeedsNotice({ type: 'rich_text', heading: 'Our story', html: '<p>Since 2014.</p>' })).toBe(false);
  });

  it('applies to whole page models: banner flag, notices, titles and rewritten buttons', async () => {
    const f = fixture('ember-and-oak');
    const shop = await buildPageModel(f.index, resolveRoute(f.index, '/subscriptions')!, f.ds);
    const demo = applyDemo(shop!, f.index);
    expect(demo.chrome.demo).toBe(true);
    expect(demo.seo.title).toMatch(/\(Loomwork demo\)$/);
    if (demo.view !== 'landing') throw new Error('landing expected');
    expect(demo.hero.primary?.href).toBe(DEMO_PATH);
    expect(demo.sections.some((s) => s.demoNotice)).toBe(true);
    // the original is untouched
    expect(shop!.chrome.demo).toBeUndefined();

    const product = f.index.collections.find((c) => c.key === 'products')!.items[0]!;
    const detail = applyDemo((await buildPageModel(f.index, resolveRoute(f.index, itemPath(product, f.index.baseUrl)!)!, f.ds))!, f.index);
    expect(detail.view === 'detail' && detail.detail.demoNotice).toBe(true);

    const about = applyDemo((await buildPageModel(f.index, resolveRoute(f.index, '/about')!, f.ds))!, f.index);
    expect(about.view === 'landing' && about.sections.filter((s) => s.demoNotice).length).toBeLessThan(about.view === 'landing' ? about.sections.length : 1);
  });

  it('flags the travel magazine’s newsletter sign-up', async () => {
    const f = fixture('wayfarer-journal');
    const page = applyDemo((await buildPageModel(f.index, resolveRoute(f.index, '/newsletter')!, f.ds))!, f.index);
    expect(page.view === 'landing' && page.sections.find((s) => s.type === 'generic' && s.component === 'signup_form')?.demoNotice).toBe(true);
  });
});

// =============================================================================
// Forms: state machine
// =============================================================================

const quote: FormDefinition = {
  version: 1,
  layout: 'steps',
  fields: [
    { key: 'name', type: 'short_text', label: 'Your name', required: true },
    { key: 'email', type: 'email', label: 'Email', required: true },
    {
      key: 'topic',
      type: 'single_choice',
      label: 'Topic',
      required: true,
      options: [
        { value: 'catering', label: 'Catering' },
        { value: 'other', label: 'Something else' },
      ],
    },
    { key: 'guests', type: 'number', label: 'Guests', required: true, validation: { min: 1, max: 500 }, show_if: { all: [{ field: 'topic', op: 'eq', value: 'catering' }] } },
    { key: 'total', type: 'calculation', label: 'Estimate', formula: '{guests} * 45', decimals: 0 },
    { key: 'details', type: 'long_text', label: 'Details' },
    { key: 'utm_source', type: 'hidden', source: 'query' },
  ],
  steps: [
    { id: 'who', title: 'About you', fields: ['name', 'email'] },
    { id: 'what', fields: ['topic', 'guests', 'total'], next: [{ when: { all: [{ field: 'topic', op: 'eq', value: 'other' }] }, goto: 'end-general' }] },
    { id: 'more', fields: ['details'] },
  ],
  endings: [
    { id: 'end-catering', title: 'Thanks!', message: 'Our events team replies within a day.', when: { all: [{ field: 'topic', op: 'eq', value: 'catering' }] } },
    { id: 'end-general', title: 'Thanks!', message: "We'll be in touch." },
  ],
};

describe('form state machine', () => {
  it('starts on the first step with hidden values from the query string', () => {
    const s = initialState(quote, hiddenFromQuery(quote, '?utm_source=ads&other=x'));
    expect(currentStep(s)).toBe('who');
    expect(s.hidden).toEqual({ utm_source: 'ads' });
    expect(progress(s)).toEqual({ current: 1, total: 3 });
  });

  it('validates each step before moving on', () => {
    let s = initialState(quote);
    let r = goNext(s);
    expect(r.done).toBe(false);
    expect(Object.keys(r.state.errors).sort()).toEqual(['email', 'name']);
    expect(currentStep(r.state)).toBe('who');
    s = setAnswer(setAnswer(r.state, 'name', 'Ada'), 'email', 'not-an-email');
    expect(s.errors.name).toBeUndefined();
    r = goNext(s);
    expect(r.state.errors.email).toMatch(/valid email/);
    r = goNext(setAnswer(r.state, 'email', 'ada@example.com'));
    expect(currentStep(r.state)).toBe('what');
    expect(r.state.history).toEqual(['who', 'what']);
  });

  it('shows conditional fields and calculations', () => {
    let s = initialState(quote);
    s = { ...s, history: ['who', 'what'], answers: { name: 'Ada', email: 'ada@example.com' } };
    // calculations show (as "–") until their inputs are answered
    expect(shownOnStep(s)).toEqual(['topic', 'total']);
    s = setAnswer(s, 'topic', 'catering');
    expect(shownOnStep(s)).toEqual(['topic', 'guests', 'total']);
    s = setAnswer(s, 'guests', '12');
    expect(calculations(s)).toEqual({ total: 540 });
    expect(goNext(setAnswer(s, 'guests', '0')).state.errors.guests).toMatch(/at least 1/);
  });

  it('follows jump rules to an ending and knows the last step', () => {
    let s: FormState = { ...initialState(quote), history: ['who', 'what'], answers: { name: 'Ada', email: 'ada@example.com', topic: 'other' } };
    expect(isLastStep(s)).toBe(true);
    expect(progress(s)).toEqual({ current: 2, total: 2 });
    const r = goNext(s);
    expect(r.done).toBe(true);
    s = setAnswer(s, 'topic', 'catering');
    s = setAnswer(s, 'guests', 20);
    expect(isLastStep(s)).toBe(false);
    const n = goNext(s);
    expect(n.done).toBe(false);
    expect(currentStep(n.state)).toBe('more');
    expect(goBack(n.state).history).toEqual(['who', 'what']);
    expect(goBack(initialState(quote)).history).toEqual(['who']);
  });

  it('builds the submission without calculated, hidden-by-logic or unknown answers', () => {
    const s = { ...initialState(quote, { utm_source: 'ads' }), answers: { name: ' Ada ', email: 'ada@example.com', topic: 'other', guests: 9, junk: 'x' } };
    expect(submission(s, { page_url: 'https://x/contact', started_token: 't', turnstile_token: 'tt', website: '' })).toEqual({
      answers: { name: 'Ada', email: 'ada@example.com', topic: 'other' },
      hidden: { utm_source: 'ads' },
      page_url: 'https://x/contact',
      started_token: 't',
      turnstile_token: 'tt',
      website: '',
    });
  });

  it('goes back to the step with server-side errors', () => {
    const s = { ...initialState(quote), history: ['who', 'what', 'more'], answers: { name: 'Ada', email: 'a@b.co', topic: 'catering', guests: 3 } };
    const back = withServerErrors(s, { email: 'Already registered' });
    expect(currentStep(back)).toBe('who');
    expect(back.errors).toEqual({ email: 'Already registered' });
  });

  it('runs the built-in contact form as one page', () => {
    const s = initialState(FALLBACK_CONTACT);
    expect(isLastStep(s)).toBe(true);
    const r = goNext(s);
    expect(Object.keys(r.state.errors).sort()).toEqual(['email', 'message']);
    const ok = goNext(setAnswer(setAnswer(s, 'email', 'a@b.co'), 'message', 'Hello'));
    expect(ok.done).toBe(true);
    expect(submission(ok.state, { legacy: true }).legacy).toBe(true);
  });
});

// =============================================================================
// Forms: markup
// =============================================================================

describe('form markup', () => {
  const all: FormDefinition = {
    layout: 'single',
    fields: [
      { key: 'h', type: 'heading', text: 'Heading <b>' },
      { key: 's', type: 'statement', text: 'Statement' },
      { key: 'sec', type: 'section', label: 'Section' },
      { key: 'a', type: 'short_text', label: 'Short "text"', help: 'Help', required: true, placeholder: '<x>' },
      { key: 'b', type: 'long_text', label: 'Long' },
      { key: 'c', type: 'email', label: 'Email' },
      { key: 'd', type: 'phone', label: 'Phone' },
      { key: 'e', type: 'url', label: 'URL' },
      { key: 'f', type: 'number', label: 'Number' },
      { key: 'g', type: 'date', label: 'Date' },
      { key: 'i', type: 'time', label: 'Time' },
      { key: 'j', type: 'single_choice', label: 'One', options: [{ value: 'x', label: 'X' }] },
      { key: 'k', type: 'multi_choice', label: 'Many', options: [{ value: 'x', label: 'X' }, { value: 'y', label: 'Y' }] },
      { key: 'l', type: 'dropdown', label: 'Pick', options: [{ value: 'x', label: 'X' }] },
      { key: 'm', type: 'yes_no', label: 'Yes?' },
      { key: 'n', type: 'rating', label: 'Rate', max: 5 },
      { key: 'o', type: 'nps', label: 'NPS' },
      { key: 'p', type: 'scale', label: 'Scale', min: 1, max: 7, labels: { min: 'Low', max: 'High' } },
      { key: 'q', type: 'consent', label: 'I agree', required: true },
      { key: 'r', type: 'name', label: 'Name' },
      { key: 't', type: 'address', label: 'Address', parts: ['line1', 'city'] },
      { key: 'u', type: 'calculation', label: 'Total', formula: '{f} * 2' },
      { key: 'v', type: 'hidden', source: 'query' },
      { key: 'w', type: 'file', label: 'Upload' },
      { key: 'z', type: 'short_text', label: 'Secret', admin_only: true },
    ],
  };
  const html = formHtml({ key: 'all', name: 'All', definition: all, settings: {}, started_token: null, legacy: false });

  it('renders every field type as a native control with its label', () => {
    for (const t of ['type="text"', 'type="email"', 'type="tel"', 'type="url"', 'inputmode="decimal"', 'type="date"', 'type="time"', 'type="radio"', 'type="checkbox"', '<select', '<textarea', '<output', '<legend>']) expect(html).toContain(t);
    expect(html.match(/name="o"/g)?.length).toBe(11);
    expect(html.match(/name="n"/g)?.length).toBe(5);
    expect(html).toContain('autocomplete="given-name"');
    expect(html).toContain('autocomplete="address-line1"');
    expect(html).not.toContain('address-line2');
    expect(html).toContain('File uploads are not available');
    expect(html).not.toContain('data-lw-field="v"');
    expect(html).not.toContain('Secret');
    expect(html).toContain('name="website"');
  });

  it('escapes the definition and links help and errors with aria-describedby', () => {
    expect(html).toContain('Heading &lt;b&gt;');
    expect(html).toContain('Short &quot;text&quot;');
    expect(html).toContain('placeholder="&lt;x&gt;"');
    expect(html).toContain('aria-describedby="lw-all-a-help lw-all-a-error"');
    expect(html).toContain('id="lw-all-a-error"');
    expect(fieldHtml({ key: 'x', type: 'short_text', label: '<script>' })).not.toContain('<script>');
  });

  it('renders steps with progress and only the first one visible', () => {
    const steps = formHtml({ key: 'quote', name: 'Q', definition: quote, settings: {}, started_token: null, legacy: false });
    expect(steps).toContain('data-lw-step="who"');
    expect(steps).toMatch(/data-lw-step="what"[^>]* hidden/);
    expect(steps).toContain('Step 1 of 3');
    expect(steps).toContain('data-lw-back');
    expect(steps).toContain('data-lw-turnstile');
  });

  it('a single-step form has no Back button (multi-step forms hide it on the first step)', () => {
    expect(html).not.toContain('data-lw-back');
    expect(html).not.toContain('>Back<');
  });

  it('shows the closed message for a closed form', () => {
    const closed = formHtml({ key: 'c', name: 'C', definition: quote, settings: { closed: true, closed_message: 'Entries closed' }, started_token: null, legacy: false });
    expect(closed).toContain('Entries closed');
    expect(closed).not.toContain('data-lw-next');
  });
});

// =============================================================================
// Forms: server routes
// =============================================================================

class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string | undefined,
    readonly body: unknown
  ) {
    super(code);
  }
}

function fakeClient(over: Record<string, unknown> = {}) {
  const forms = {
    getOrNull: vi.fn(async () => ({ key: 'quote', name: 'Quote', definition: quote, settings: { turnstile: true }, started_token: 'st' })),
    submit: vi.fn(async () => ({ received: true, ending: { id: 'end-general', title: 'Thanks!', message: "We'll be in touch." } })),
    event: vi.fn(async () => undefined),
    ...over,
  };
  return { forms } as unknown as FormsClient & { forms: { getOrNull: ReturnType<typeof vi.fn>; submit: ReturnType<typeof vi.fn>; event: ReturnType<typeof vi.fn> } };
}

describe('form routes', () => {
  it('proxies a builder submission with the server-held client', async () => {
    const c = fakeClient();
    const res = await handleSubmit(c, 'quote', {
      answers: { name: 'Ada' },
      hidden: { utm_source: 'ads', bad: 1 },
      page_url: 'https://x/forms/quote',
      started_token: 'st',
      turnstile_token: 'tt',
      website: '',
      auth_token: 'ignored',
    });
    expect(res).toEqual({ status: 200, body: { ok: true, ending: { id: 'end-general', title: 'Thanks!', message: "We'll be in touch." } } });
    expect(c.forms.submit).toHaveBeenCalledWith('quote', {
      answers: { name: 'Ada' },
      hidden: { utm_source: 'ads' },
      started_token: 'st',
      page_url: 'https://x/forms/quote',
      turnstile_token: 'tt',
      website: '',
    });
  });

  it('passes the honeypot through untouched', async () => {
    const c = fakeClient();
    await handleSubmit(c, 'quote', { answers: {}, website: 'http://spam.example' });
    expect(c.forms.submit.mock.calls[0]![1]).toMatchObject({ website: 'http://spam.example' });
  });

  it('sends the spec 052 body for the built-in contact form', async () => {
    const c = fakeClient();
    await handleSubmit(c, 'contact', { legacy: true, answers: { name: 'Ada', email: 'ada@example.com', message: 'Hi' }, page_url: 'https://x/contact', turnstile_token: 'tt', website: '' });
    expect(c.forms.submit).toHaveBeenCalledWith('contact', { name: 'Ada', email: 'ada@example.com', message: 'Hi', page_url: 'https://x/contact', turnstile_token: 'tt', website: '' });
    expect((await handleSubmit(c, 'quote', { legacy: true, answers: {} })).status).toBe(404);
  });

  it('rejects bad keys and bodies before calling the API', async () => {
    const c = fakeClient();
    expect((await handleSubmit(c, 'Bad Key', { answers: {} })).status).toBe(404);
    expect((await handleSubmit(c, 'quote', null)).status).toBe(400);
    expect((await handleSubmit(c, 'quote', { answers: [] })).status).toBe(400);
    expect(c.forms.submit).not.toHaveBeenCalled();
  });

  it('maps API errors to friendly messages and field errors', async () => {
    const fail = (e: unknown) => handleSubmit(fakeClient({ submit: vi.fn(async () => Promise.reject(e)) }), 'quote', { answers: {} });
    const v = await fail(new ApiError(422, 'VALIDATION_ERROR', { code: 'VALIDATION_ERROR', details: { errors: { email: ['Please enter a valid email address'] } } }));
    expect(v.status).toBe(422);
    expect(v.body.errors).toEqual({ email: 'Please enter a valid email address' });
    expect((await fail(new ApiError(403, 'TURNSTILE_FAILED', {}))).body).toMatchObject({ code: 'TURNSTILE_FAILED', message: expect.stringMatching(/spam check/) });
    expect((await fail(new ApiError(409, 'FORM_CLOSED', { message: 'Entries closed on Friday.' }))).body.message).toBe('Entries closed on Friday.');
    expect((await fail(new ApiError(429, 'RATE_LIMITED', {}))).body.message).toMatch(/wait a few minutes/);
    const down = await fail(new TypeError('fetch failed'));
    expect(down.status).toBe(502);
    expect(JSON.stringify(down.body)).not.toMatch(/fetch failed/);
    expect(mapSubmitError(new ApiError(500, 'INTERNAL', {})).status).toBe(502);
    expect(fieldErrors({ details: { errors: { a: 'x', b: ['y', 'z'], c: [] } } })).toEqual({ a: 'x', b: 'y' });
  });

  it('loads CMS forms and falls back to the built-in contact form', async () => {
    expect((await loadForm(fakeClient(), 'quote'))?.legacy).toBe(false);
    const missing = fakeClient({ getOrNull: vi.fn(async () => null) });
    expect(await loadForm(missing, 'quote')).toBeNull();
    expect((await loadForm(missing, 'contact'))?.legacy).toBe(true);
    const down = fakeClient({ getOrNull: vi.fn(async () => Promise.reject(new ApiError(500, 'X', {}))) });
    expect((await loadForm(down, 'contact'))?.definition).toBe(FALLBACK_CONTACT);
    expect((await handleFormDefinition(down, 'quote')).status).toBe(502);
    expect((await handleFormDefinition(missing, 'quote')).status).toBe(404);
    const withAdmin = fakeClient({
      getOrNull: vi.fn(async () => ({ key: 'q', name: 'Q', definition: { fields: [{ key: 'n', type: 'short_text', admin_only: true }] }, settings: {}, started_token: 's' })),
    });
    expect((await loadForm(withAdmin, 'q'))?.definition.fields).toEqual([]);
  });

  it('forwards view and start events and ignores failures', async () => {
    const c = fakeClient({ event: vi.fn(async () => Promise.reject(new Error('404'))) });
    expect((await handleEvent(c, 'quote', { type: 'view' })).status).toBe(202);
    expect(c.forms.event).toHaveBeenCalledWith('quote', 'view');
    expect((await handleEvent(c, 'quote', { type: 'submit' })).status).toBe(400);
  });

  it('forwards the visitor address and browser for rate limits and spam checks', () => {
    // Right-most XFF hop (default trusted hops = 1): not the client-spoofable left entry
    const h: Record<string, string> = { 'x-forwarded-for': '203.0.113.9, 10.0.0.1', 'user-agent': 'UA' };
    expect(forwardHeaders((k) => h[k])).toEqual({
      'X-Loomwork-Visitor-IP': '10.0.0.1',
      'X-Forwarded-For': '10.0.0.1',
      'User-Agent': 'UA',
      'X-Loomwork-Visitor-User-Agent': 'UA',
    });
    expect(forwardHeaders((k) => ({ 'x-forwarded-for': '<script>' })[k])).toEqual({});
    // CF-Connecting-IP is ignored unless LOOMWORK_TRUST_CF_CONNECTING_IP is set
    expect(forwardHeaders((k) => ({ 'cf-connecting-ip': '198.51.100.1', 'x-forwarded-for': '203.0.113.9' })[k])['X-Loomwork-Visitor-IP']).toBe(
      '203.0.113.9'
    );
  });
});

// =============================================================================
// Analytics
// =============================================================================

const ALL = {
  POSTHOG_KEY: 'phc_abcdefghijklmnopqrstuvwxyz0123456789ABCDEFG',
  POSTHOG_HOST: 'https://eu.i.posthog.com/',
  GA4_MEASUREMENT_ID: 'G-ABC123XYZ',
  GTM_CONTAINER_ID: 'GTM-ABCD123',
  PLAUSIBLE_DOMAIN: 'coffee.loomwork.link',
  LOOMWORK_SITE_ID: 'coffee',
};

describe('analytics providers', () => {
  it('turns on only the providers whose variables are set', () => {
    expect(enabledProviders(analyticsConfig({}))).toEqual([]);
    const c = analyticsConfig({ POSTHOG_KEY: ALL.POSTHOG_KEY, LOOMWORK_SITE_ID: 'coffee' });
    expect(c.posthog).toEqual({ key: ALL.POSTHOG_KEY, host: 'https://us.i.posthog.com' });
    expect(c.site).toBe('coffee');
    expect(enabledProviders(c).map((p) => p.id)).toEqual(['posthog']);
    const every = analyticsConfig(ALL);
    expect(enabledProviders(every).map((p) => p.id)).toEqual(['posthog', 'plausible', 'ga4', 'gtm']);
    expect(every.posthog?.host).toBe('https://eu.i.posthog.com');
    expect(every.plausible).toEqual({ domain: 'coffee.loomwork.link', src: 'https://plausible.io/js/script.js' });
  });

  it('ignores ids that would inject markup or point at insecure hosts', () => {
    const c = analyticsConfig({ GA4_MEASUREMENT_ID: 'G-1"><script>', GTM_CONTAINER_ID: 'nope', POSTHOG_KEY: 'phc_short', PLAUSIBLE_DOMAIN: 'a b', LOOMWORK_SITE_ID: '<x>' });
    expect(enabledProviders(c)).toEqual([]);
    expect(c.site).toBeNull();
    expect(analyticsConfig({ POSTHOG_KEY: ALL.POSTHOG_KEY, POSTHOG_HOST: 'http://evil.example' }).posthog?.host).toBe('https://us.i.posthog.com');
    expect(siteConfig({ TURNSTILE_SITE_KEY: '0x4AAAAAAAAbcdef' }).turnstileSiteKey).toBe('0x4AAAAAAAAbcdef');
    expect(siteConfig({ TURNSTILE_SITE_KEY: '"><' }).turnstileSiteKey).toBeNull();
  });

  it('asks for consent only for cookie-setting providers', () => {
    expect(needsConsent(analyticsConfig({ POSTHOG_KEY: ALL.POSTHOG_KEY, PLAUSIBLE_DOMAIN: 'a.example' }))).toBe(false);
    expect(needsConsent(analyticsConfig({ GA4_MEASUREMENT_ID: ALL.GA4_MEASUREMENT_ID }))).toBe(true);
    expect(needsConsent(analyticsConfig({ GTM_CONTAINER_ID: ALL.GTM_CONTAINER_ID }))).toBe(true);
  });

  it('never injects GA4 or GTM before consent, and sets Consent Mode defaults first', () => {
    const c = analyticsConfig(ALL);
    for (const consent of [null, 'denied'] as const) {
      const srcs = providerScripts(c, consent).map((s) => s.provider);
      expect(srcs).toEqual(['plausible']);
      expect(allowedProviders(c, consent)).toEqual(['posthog', 'plausible']);
    }
    expect(providerScripts(c, 'granted').map((s) => s.src)).toEqual([
      'https://plausible.io/js/script.js',
      'https://www.googletagmanager.com/gtag/js?id=G-ABC123XYZ',
      'https://www.googletagmanager.com/gtm.js?id=GTM-ABCD123',
    ]);
    const boot = googleBootstrap(c, null);
    expect(boot).toEqual([['consent', 'default', { ...CONSENT_DEFAULTS }]]);
    expect(CONSENT_DEFAULTS).toMatchObject({ ad_storage: 'denied', ad_user_data: 'denied', ad_personalization: 'denied', analytics_storage: 'denied' });
    expect(googleBootstrap(c, 'granted')[1]).toEqual(['consent', 'update', { analytics_storage: 'granted', functionality_storage: 'granted' }]);
    expect(googleBootstrap(analyticsConfig({ POSTHOG_KEY: ALL.POSTHOG_KEY }), null)).toEqual([]);
  });

  it('remembers consent in a first-party cookie', () => {
    expect(readConsent('a=1; loomwork_consent=granted; b=2')).toBe('granted');
    expect(readConsent('loomwork_consent=denied')).toBe('denied');
    expect(readConsent('loomwork_consent=maybe')).toBeNull();
    expect(readConsent(undefined)).toBeNull();
    expect(consentCookie('granted', true)).toBe('loomwork_consent=granted; Path=/; Max-Age=31536000; SameSite=Lax; Secure');
  });

  it('fans track() out to every provider, queueing until they are ready', () => {
    const t = createTracker();
    const a = vi.fn();
    const b = vi.fn(() => {
      throw new Error('broken provider');
    });
    const c = vi.fn();
    t.add('a', a);
    t.add('b', b);
    t.add('c', c);
    t.track('form_viewed', { form: 'contact' });
    expect(a).not.toHaveBeenCalled();
    t.ready();
    t.track('form_submitted', { form: 'contact' });
    expect(a.mock.calls).toEqual([
      ['form_viewed', { form: 'contact' }],
      ['form_submitted', { form: 'contact' }],
    ]);
    expect(c).toHaveBeenCalledTimes(2);
    expect(t.providers()).toEqual(['a', 'b', 'c']);
  });

  it('configures posthog-js in cookieless mode, with no person profiles and navigation page views', () => {
    const c = analyticsConfig(ALL).posthog!;
    expect(posthogOptions(c)).toEqual({
      api_host: 'https://eu.i.posthog.com',
      cookieless_mode: 'always',
      persistence: 'memory',
      person_profiles: 'identified_only',
      capture_pageview: 'history_change',
      disable_session_recording: true,
      autocapture: false,
    });
  });
});

// =============================================================================
// Privacy and demo pages
// =============================================================================

const text = (d: SiteDoc) =>
  [d.title, ...d.intro, ...d.sections.flatMap((s) => [s.heading, ...s.paragraphs.flat(), ...(s.list ?? []).flat()])]
    .map((r) => (typeof r === 'string' ? r : r.text))
    .join(' ');

describe('privacy page', () => {
  it('lists only the enabled providers, retention, contact and who runs the demo', () => {
    const t = text(privacyDoc({ siteName: 'Ember & Oak', demo: true, analytics: analyticsConfig({ POSTHOG_KEY: ALL.POSTHOG_KEY }), turnstile: true }));
    expect(t).toMatch(/PostHog/);
    expect(t).not.toMatch(/Google|Plausible/);
    expect(t).toMatch(/without cookies or browser storage/);
    expect(t).toMatch(/one-way hash of your IP address and browser string/);
    expect(t).toMatch(/salt that changes every day/);
    expect(t).toMatch(/No profile is created/);
    expect(t).toMatch(/Cloudflare Turnstile/);
    expect(t).toMatch(/emailed to the Loomwork team/);
    expect(t).toMatch(/No advertising trackers/);
    expect(t).toMatch(/never sold/);
    expect(t).toMatch(/up to 12 months/);
    expect(t).toMatch(/info@loomwork\.link/);
    expect(t).toMatch(/demo site, run by Brent Ferree for the\s+Loomwork\s+project/);
  });

  it('describes cookies and the cookie settings when Google tags are on', () => {
    const t = text(privacyDoc({ siteName: 'S', demo: false, analytics: analyticsConfig({ GA4_MEASUREMENT_ID: ALL.GA4_MEASUREMENT_ID }), turnstile: false }));
    expect(t).toMatch(/Google Analytics 4/);
    expect(t).toMatch(/Cookie settings/);
    expect(t).not.toMatch(/Turnstile/);
    expect(text(privacyDoc({ siteName: 'S', demo: false, analytics: analyticsConfig({}), turnstile: false }))).toMatch(/runs no analytics/);
  });

  it('explains the demo page', () => {
    expect(text(demoDoc('Ember & Oak'))).toMatch(/Ember & Oak is not a real business.*Nothing can be bought, booked or signed up for/s);
  });
});
