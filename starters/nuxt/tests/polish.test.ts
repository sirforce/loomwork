/**
 * Pages of the sample sets that once read as unfinished: the plan grid and the comparison table of `relay`, years
 * printed with a thousands separator, in-page links with no target, editor hints in labels, and made-up social
 * profiles on demo sites.
 */
import { createSSRApp, h } from 'vue';
import { renderToString } from 'vue/server-renderer';
import { afterEach, describe, expect, it, vi } from 'vitest';
import ContentView from '../app/components/ContentView.vue';
import SiteFooter from '../app/components/SiteFooter.vue';
import { describeFields, sectionIds } from '../shared/loomwork/content';
import { notFoundTitle, publicSiteConfig, resolvePage } from '../shared/loomwork/site';
import { createLoader } from '../shared/loomwork/loader';
import { API, TOKEN, fakeApi, loadPack } from './fixtures/samples';
import { withCommerce } from './fixtures/commerce';

vi.stubGlobal('defineEventHandler', (h: unknown) => h);
const { default: faviconRoute } = await import('../server/routes/favicon.ico');

async function render(component: any, props: Record<string, unknown>) {
  const app = createSSRApp({ render: () => h(component, props) });
  // NuxtLink outside Nuxt: a plain anchor.
  app.component('NuxtLink', { props: ['to'], setup: (p: any, { slots, attrs }: any) => () => h('a', { ...attrs, href: p.to }, slots.default?.()) });
  return (await renderToString(app)).replace(/<!--.*?-->/g, '');
}

function site(set: string, demo = false) {
  const fake = withCommerce(fakeApi(loadPack(set)).fetch as (input: any, init?: any) => Promise<Response>, {});
  vi.stubGlobal('fetch', fake.fetch);
  const loader = createLoader({ apiUrl: API, readToken: TOKEN });
  const resolve = (path: string) =>
    resolvePage(path, {
      load: (p) => loader.load(p),
      shop: (p) => loader.shop(p, { demo, query: {} }),
      getForm: async () => null,
      config: publicSiteConfig(demo ? { LOOMWORK_DEMO: 'true' } : {}),
    });
  const html = async (path: string) => {
    const { view, chrome } = await resolve(path);
    return render(ContentView, { view, chrome });
  };
  return { loader, resolve, html };
}
const lookup = { locale: 'en', defaultLocale: 'en', locales: ['en'], media: () => undefined } as any;

afterEach(() => vi.unstubAllGlobals());

describe('relay: pricing', () => {
  it('lists every plan in the grid, with its price, features and button', async () => {
    const html = await site('relay').html('/pricing');
    const grid = /<ul class="package-grid pricing-grid"[^>]*>([\s\S]*?)<\/ul>\s*(<p class="muted pricing-note"|<\/section>)/.exec(html)?.[1] ?? '';
    for (const name of ['Free', 'Team', 'Business', 'Enterprise']) expect(grid).toContain(`<h3>${name}</h3>`);
    expect(grid).toContain('$4 per active user per month');
    expect(grid).toContain('Custom pricing');
    expect(grid).toContain('Shift swaps and open shifts with approval');
    expect(grid).toContain('Try Team free for 14 days');
    expect(grid).toMatch(/id="team"[^>]*class="[^"]*package-featured/);
    expect(html).toContain('Annual plans are billed up front.');
  });

  it('does not repeat the plans as a list of fields', async () => {
    const html = await site('relay').html('/pricing');
    expect(html).not.toContain('Seat limit');
    expect(html).not.toContain('ISO 4217');
    expect(html).not.toContain('<dt>Highlighted</dt>');
    expect(html.match(/<h3>Team<\/h3>/g)).toHaveLength(1);
  });

  it('sends plan buttons to the demo notice on a demo site', async () => {
    const html = await site('relay', true).html('/pricing');
    expect(html).not.toContain('relayshifts.example');
    expect(html).toContain('/demo?action=Try%20Team%20free%20for%2014%20days');
  });
});

describe('relay: comparison', () => {
  it('renders a table with a column per product and a row per capability', async () => {
    const html = await site('relay').html('/compare');
    expect(html).toContain('<table class="comparison-table">');
    expect(html).toMatch(/<th scope="col" class="comparison-us[^"]*">Relay<\/th>/);
    expect(html).toContain('<th scope="col">Spreadsheets</th>');
    expect(html).toMatch(/<th scope="row">Build a weekly schedule/);
    expect(html).toMatch(/<td class="comparison-us[^"]*">Yes, with templates and auto-fill<\/td><td>Yes, by hand<\/td>/);
    expect(html).toContain('Spreadsheets are fast for a small, stable team.');
    expect(html).not.toContain('first is us');
    expect(html).not.toContain('one per column');
  });
});

describe('generic fields', () => {
  it('shows a year without a thousands separator, and other numbers with one', () => {
    const views = describeFields(
      { since_year: 2018, year: 2025, joined_year: 2015, founded: 1987, team_size: 2300, year_count: 12 },
      ['since_year', 'year', 'joined_year', 'founded', 'team_size', 'year_count'].map((key) => ({ key, type: 'number' as const })),
      lookup
    );
    const text = Object.fromEntries(views.map((v) => [v.key, (v as any).text]));
    expect(text).toMatchObject({ since_year: '2018', year: '2025', joined_year: '2015', founded: '1987', team_size: '2,300', year_count: '12' });
  });

  it('prints the year a supplier joined as a year', async () => {
    const html = await site('harbor-table').html('/suppliers');
    expect(html).toMatch(/<dt>Working with us since<\/dt>\s*<dd>2017<\/dd>/);
    expect(html).not.toMatch(/2,01\d/);
  });

  it('drops editor hints in brackets from labels', () => {
    const views = describeFields({ joined: 'Spring', seats: 4 }, [
      { key: 'joined', name: 'Joined (season)', type: 'short_text' },
      { key: 'seats', name: 'Seat limit (0 means no limit)', type: 'number' },
    ], lookup);
    expect(views.map((v) => v.label)).toEqual(['Joined', 'Seat limit']);
  });

  it('formats every price beside a currency and leaves the currency code out', () => {
    const views = describeFields({ monthly_price: 7, annual_price_per_month: 5.6, currency: 'USD', highlighted: false }, [
      { key: 'monthly_price', name: 'Monthly price per user (billed monthly)', type: 'number' },
      { key: 'annual_price_per_month', name: 'Price per user per month (billed annually)', type: 'number' },
      { key: 'currency', name: 'Currency (ISO 4217)', type: 'short_text' },
      { key: 'highlighted', name: 'Highlighted', type: 'boolean' },
    ], lookup);
    expect(views.map((v) => [v.key, (v as any).text])).toEqual([['monthly_price', '$7'], ['annual_price_per_month', '$5.60']]);
  });

  it('joins a role to the person it belongs to, and a result to its label', () => {
    const views = describeFields(
      { quote_person: 'Renata Oduya', quote_role: 'Clinic operations manager', result_metric: '6 h → 50 min', result_label: 'weekly time spent building the schedule' },
      [
        { key: 'quote_person', name: 'Quote by', type: 'short_text' },
        { key: 'quote_role', name: 'Quote by (role)', type: 'short_text' },
        { key: 'result_metric', name: 'Result metric', type: 'short_text' },
        { key: 'result_label', name: 'Result label', type: 'short_text' },
      ],
      lookup
    );
    expect(views.map((v) => [v.label, (v as any).text])).toEqual([
      ['Quote by', 'Renata Oduya, Clinic operations manager'],
      ['Weekly time spent building the schedule', '6 h → 50 min'],
    ]);
  });

  it('leaves form settings out of the facts', () => {
    const views = describeFields({ frequency: 'Fortnightly', placeholder: 'you@example.com', button_label: 'Subscribe free' }, [
      { key: 'frequency', type: 'short_text' },
      { key: 'placeholder', type: 'short_text' },
      { key: 'button_label', type: 'short_text' },
    ], lookup);
    expect(views.map((v) => v.key)).toEqual(['frequency']);
  });

  it('shows the customers of relay without editor labels', async () => {
    const html = await site('relay').html('/customers');
    expect(html).not.toContain('(role)');
    expect(html).not.toContain('Result label');
    expect(html).toContain('Renata Oduya, Clinic operations manager');
  });
});

describe('in-page links', () => {
  it('gives a section its anchor, or else an id from its heading, never the same id twice', () => {
    const s = (fields: Record<string, unknown>) => ({ type: 'rich_text', core: true, fields, views: [] });
    expect(sectionIds([s({ heading: 'Careers' }), s({ heading: 'Meet Halcyon' }), s({ anchor: 'mixes', heading: 'Mixes' }), s({ heading: 'Mixes' }), s({}), s({ heading: '2026' }), s({ heading: 'Careers' })])).toEqual([
      'careers',
      'meet-halcyon',
      'mixes',
      undefined,
      undefined,
      undefined,
      undefined,
    ]);
  });

  const targets: Array<[string, string, string]> = [
    ['relay', '/about', 'careers'],
    ['harbor-table', '/contact', 'get-our-newsletter'],
    ['halcyon-hart', '/', 'meet-halcyon'],
  ];
  it.each(targets)('%s %s has the section #%s that its links point at', async (set, path, id) => {
    const html = await site(set).html(path);
    expect(html).toContain(`id="${id}"`);
    for (const m of html.matchAll(/href="(?:[^"#]*)#([^"]+)"/g)) {
      const own = html.match(new RegExp(`href="(${path === '/' ? '' : path})#${m[1]}"`));
      if (own) expect(html, `#${m[1]}`).toContain(`id="${m[1]}"`);
    }
  });

  it('harbor-table /events links to the newsletter section that exists', async () => {
    const html = await site('harbor-table').html('/events');
    expect(html).toContain('href="/contact#get-our-newsletter"');
    expect(html).not.toContain('#newsletter"');
  });
});

describe('localized sites', () => {
  it.each(['/fr/privacy', '/fr/demo', '/fr/contact', '/fr/shop'])('ember-and-oak serves %s', async (path) => {
    const { view, chrome } = await site('ember-and-oak', true).resolve(path);
    expect(view.kind).not.toBe('notfound');
    expect(chrome.locale).toBe('fr');
  });

  it('offers no language switcher on the shop, which is served in the default locale only', async () => {
    const s = site('ember-and-oak', true);
    for (const path of ['/shop/cart', '/shop/gift-card']) {
      const { view, chrome } = await s.resolve(path);
      expect(view.kind, path).toBe('shop');
      expect(chrome.locales, path).toEqual([]);
    }
    expect((await s.resolve('/about')).chrome.locales.map((l) => l.href)).toContain('/fr/about');
  });

  it('every language link of a page leads to a page', async () => {
    const s = site('ember-and-oak', true);
    for (const path of ['/', '/shop', '/shop/cart', '/shop/gift-card', '/privacy', '/demo', '/contact', '/journal', '/cafes/millrace']) {
      for (const l of (await s.resolve(path)).chrome.locales) expect((await s.resolve(l.href)).view.kind, `${path} → ${l.href}`).not.toBe('notfound');
    }
  });
});

describe('demo sites', () => {
  it('sends made-up social profiles to the demo notice, and leaves them alone on a real site', async () => {
    const demo = await site('halcyon-hart', true).resolve('/');
    const footer = await render(SiteFooter, { chrome: demo.chrome });
    expect(footer).not.toMatch(/https:\/\/[a-z]+\.example\//);
    expect(footer).toContain('/demo?action=');
    const real = await site('halcyon-hart').resolve('/');
    expect(await render(SiteFooter, { chrome: real.chrome })).toMatch(/https:\/\/[a-z]+\.example\//);
  });

  it('shows a package type in sentence case', async () => {
    const html = await site('halcyon-hart').html('/packages');
    expect(html).toContain('>Private party<');
    expect(html).not.toContain('>private party<');
  });
});

describe('pages that are not there', () => {
  it('names the site in the title of a page that was not found', async () => {
    const { view, chrome } = await site('relay', true).resolve('/zz-not-here');
    expect(view.kind).toBe('notfound');
    expect(notFoundTitle(chrome)).toBe('Page not found | Relay');
    expect(notFoundTitle({ siteName: '', t: chrome.t })).toBe('Page not found');
  });

  it('answers /favicon.ico with the site icon', () => {
    const sendRedirect = vi.fn(() => 'redirected');
    vi.stubGlobal('setResponseHeader', vi.fn());
    vi.stubGlobal('sendRedirect', sendRedirect);
    expect((faviconRoute as (e: unknown) => unknown)({})).toBe('redirected');
    expect(sendRedirect).toHaveBeenCalledWith({}, '/favicon.svg', 308);
  });

  it('takes X-Powered-By off the pages Nuxt renders', async () => {
    let hook: ((response: { headers: Record<string, string> }) => void) | undefined;
    vi.stubGlobal('defineNitroPlugin', (plugin: unknown) => plugin);
    const { default: plugin } = await import('../server/plugins/no-powered-by');
    (plugin as (nitro: unknown) => void)({ hooks: { hook: (name: string, fn: typeof hook) => name === 'render:response' && (hook = fn) } });
    const response = { headers: { 'content-type': 'text/html;charset=utf-8', 'x-powered-by': 'Nuxt' } };
    hook!(response);
    expect(response.headers).toEqual({ 'content-type': 'text/html;charset=utf-8' });
  });
});
