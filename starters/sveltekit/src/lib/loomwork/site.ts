/**
 * Site-level features around the content (spec 052/053): settings from the environment, the pages every site
 * has even without CMS content (/contact, /privacy, /demo and /forms/<key>), privacy text generated from
 * what is actually enabled, and `resolvePage`, which puts it together for the framework's page route.
 * Framework-neutral; the framework passes in the loader and a forms lookup.
 */
import type { SeoBlock } from '@loomwork-cms/client';
import { analyticsConfig, analyticsProviders, embedProviders, needsConsent, type AnalyticsConfig, type Env } from './analytics';
import { CART_PRIVACY, CHECKOUT_PRIVACY } from './commerce';
import { DEMO_PATH, applyDemo, applySiteChrome, demoLinks } from './demo';
import { fallbackContactForm, FORM_KEY, type FormPayload } from './forms';
import { listingSeo } from './seo';
import type { BuiltinPage, Chrome, NavLink, View } from './types';

/** Settings the browser may see (no keys): passed from the server to the page. */
export interface PublicSiteConfig {
  demo: boolean;
  turnstileSiteKey?: string;
  analytics: AnalyticsConfig;
  /** Demo sites: "More demos" in the footer (LOOMWORK_DEMO_LINKS, or the showcase list without this site). */
  demoLinks?: NavLink[];
}

export function publicSiteConfig(env: Env): PublicSiteConfig {
  const turnstile = env.TURNSTILE_SITE_KEY?.trim();
  const demo = /^(1|true|yes|on)$/i.test(env.LOOMWORK_DEMO?.trim() ?? '');
  return {
    demo,
    ...(demo && { demoLinks: demoLinks(env.LOOMWORK_DEMO_LINKS, env.SITE_URL, { siteId: env.LOOMWORK_SITE_ID }) }),
    ...(turnstile && /^[A-Za-z0-9_-]{6,100}$/.test(turnstile) && { turnstileSiteKey: turnstile }),
    analytics: analyticsConfig(env),
  };
}

export const PRIVACY_EMAIL = 'info@loomwork.link';
export const TURNSTILE_SCRIPT = 'https://challenges.cloudflare.com/turnstile/v0/api.js';

// =============================================================================
// Built-in pages
// =============================================================================

/** Which built-in page a path is, once the locale prefix is removed. */
export function builtinFor(path: string, demo: boolean): { page: BuiltinPage; formKey?: string } | null {
  const p = path.replace(/\/+$/, '') || '/';
  if (p === '/contact') return { page: 'contact', formKey: 'contact' };
  if (p === '/privacy') return { page: 'privacy' };
  if (p === DEMO_PATH) return demo ? { page: 'demo' } : null;
  const m = /^\/forms\/([^/]+)$/.exec(p);
  if (m && FORM_KEY.test(m[1]!)) return { page: 'form', formKey: m[1]! };
  return null;
}

function stripLocale(path: string, chrome: Chrome): string {
  if (chrome.locale === chrome.defaultLocale) return path;
  const prefix = `/${chrome.locale}`;
  return path === prefix ? '/' : path.startsWith(`${prefix}/`) ? path.slice(prefix.length) : path;
}

const TITLES: Record<BuiltinPage, string> = { contact: 'Contact', privacy: 'Privacy', demo: 'This is a demo site', form: 'Form' };

function builtinSeo(chrome: Chrome, siteUrl: string | undefined, title: string, path: string, description: string, noindex: boolean): SeoBlock {
  const seo = listingSeo({ name: chrome.siteName, base_url: siteUrl ?? '', title_separator: ' | ' }, { title, path, locale: chrome.locale, description, noindex });
  return { ...seo, json_ld: (seo.json_ld ?? []).map((n: any) => (n['@type'] === 'CollectionPage' ? { ...n, '@type': n.name === 'Contact' ? 'ContactPage' : 'WebPage' } : n)) };
}

export function builtinView(
  b: { page: BuiltinPage; formKey?: string },
  chrome: Chrome,
  opts: { path: string; siteUrl?: string; demo: boolean; form?: FormPayload | null }
): View {
  const title = b.page === 'form' ? opts.form?.name ?? TITLES.form : TITLES[b.page];
  const subtitle =
    b.page === 'contact'
      ? opts.demo
        ? `Messages sent here go to the Loomwork team, not to ${chrome.siteName}, which is a fictitious business.`
        : `Send ${chrome.siteName} a message.`
      : b.page === 'privacy'
        ? 'What this site collects, and what it does not.'
        : b.page === 'demo'
          ? `${chrome.siteName} is not a real business. Nothing on this site can be bought, booked or signed up for.`
          : undefined;
  const description =
    b.page === 'privacy'
      ? `Privacy on ${chrome.siteName}: what is collected, what is not, and how long it is kept.`
      : b.page === 'demo'
        ? `${chrome.siteName} is a fictitious business on a Loomwork demo site.`
        : `${title}: ${chrome.siteName}.`;
  return {
    kind: 'builtin',
    page: b.page,
    hero: { title, ...(subtitle && { subtitle }), actions: [] },
    ...(b.formKey && { formKey: b.formKey }),
    seo: builtinSeo(chrome, opts.siteUrl, title, opts.path, description, b.page === 'demo' || b.page === 'form'),
  };
}

// =============================================================================
// Privacy and demo page text
// =============================================================================

export interface TextSection {
  heading: string;
  paragraphs: string[];
  list?: string[];
}

export function privacySections(opts: {
  siteName: string;
  demo: boolean;
  analytics: AnalyticsConfig;
  turnstile: boolean;
  commerce?: boolean;
  /** Embed providers the site can show (Spotify, Mixcloud): chrome.embeds. */
  embeds?: string[];
}): TextSection[] {
  const providers = analyticsProviders(opts.analytics);
  const players = embedProviders(opts.embeds ?? []);
  const cookieFree = !needsConsent(opts.analytics) && !players.length;
  const collected: string[] = [
    ...providers.map((p) => `${p.name}: ${p.text}`),
    `Form submissions: what you type into a form on this site (such as your name, email address and message) is stored in the Loomwork CMS and emailed to ${opts.demo ? 'the Loomwork team' : 'the people who run this site'}, so we can reply. The page you sent it from is recorded with it; your IP address is not stored.`,
    ...(opts.turnstile
      ? ['Spam check: forms are protected by Cloudflare Turnstile, which checks that a person, not a bot, is sending them. Cloudflare processes technical information about your browser for this check only.']
      : []),
    // The shop (spec 057): the cart in local storage, payments on the provider's page.
    ...(opts.commerce ? [CART_PRIVACY, CHECKOUT_PRIVACY] : []),
    // Third-party players (spec 059): loaded only on request or with consent.
    ...players.map((p) => `${p.name}: ${p.text}`),
  ];
  const sections: TextSection[] = [
    ...(opts.demo
      ? [
          {
            heading: 'About this site',
            paragraphs: [
              `This is a demo site run by Brent Ferree for the Loomwork project, an open-source headless CMS. ${opts.siteName} is a fictitious business: nothing here can be bought or booked, and no business receives what you send.`,
            ],
          },
        ]
      : []),
    { heading: 'What we collect', paragraphs: [], list: collected },
    {
      heading: 'What we do not do',
      paragraphs: [],
      list: [
        cookieFree
          ? opts.commerce
            ? 'No cookies: this site sets no cookies, and the only thing it keeps in your browser is the shopping cart.'
            : 'No cookies: this site sets no cookies and stores nothing in your browser for tracking.'
          : players.length && !needsConsent(opts.analytics)
            ? `No cookies without your consent: this site sets none itself. ${players.map((p) => p.name).join(' and ')} set cookies only when you load one of their players. Your choice is remembered in one first-party cookie.`
            : `No cookies without your consent: cookies are set only by the analytics you accept in the cookie banner${players.length ? ` and the ${players.map((p) => p.name).join(' and ')} players you choose to load` : ''}. Your choice itself is remembered in first-party cookies.`,
        ...(opts.commerce && !cookieFree ? ['No local storage other than the shopping cart.'] : []),
        'No advertising trackers, and no tracking across other websites.',
        'Your data is not sold or shared for marketing.',
      ],
    },
    {
      heading: 'How long we keep it',
      paragraphs: [
        'Form submissions are kept for up to 12 months and then deleted.',
        ...(opts.commerce ? ['Orders are kept as long as the law requires for accounting (usually several years).'] : []),
        ...(providers.length ? [`Analytics data is kept according to the retention settings of ${providers.map((p) => p.name).join(' and ')}.`] : []),
      ],
    },
    {
      heading: 'Contact',
      paragraphs: [`Questions, or want your submission deleted sooner? Email ${PRIVACY_EMAIL}.`],
    },
  ];
  return sections;
}

export function demoSections(siteName: string, action?: string | null): TextSection[] {
  const what = action ? `"${action.slice(0, 80)}"` : 'That button';
  return [
    {
      heading: 'Nothing to buy or book here',
      paragraphs: [
        `${what} would take you to ${siteName}'s shop, booking or sign-up page on a real site. ${siteName} is a fictitious business, so there is nothing to buy, book or sign up for. Every product, service, price, person and event on this site is made up for demonstration purposes only.`,
      ],
    },
    {
      heading: 'What this site shows',
      paragraphs: [
        `This site demonstrates Loomwork, an open-source headless CMS. Its pages, menus, prices and posts are sample content served by the Loomwork API and rendered by one of the Loomwork starter sites.`,
      ],
    },
  ];
}

// =============================================================================
// Putting it together
// =============================================================================

export interface ResolveOptions {
  /** The loader's `load` (path, preview, page). */
  load: (path: string) => Promise<{ view: View; chrome: Chrome }>;
  /**
   * The shop (spec 057): the loader's `shop` for /shop paths, or null when it isn't one (no catalog in the CMS,
   * another path), so the content route handles it.
   */
  shop?: (path: string) => Promise<{ view: View; chrome: Chrome } | null>;
  /** A published form by key, or null (404). May throw when the API is unreachable. */
  getForm: (key: string) => Promise<FormPayload | null>;
  config: PublicSiteConfig;
  siteUrl?: string;
}

export interface ResolvedPage {
  view: View;
  chrome: Chrome;
  /** Forms the page renders, by key. */
  forms: Record<string, FormPayload>;
  /** Forms that exist and are worth linking from this page (catering inquiry on events pages...). */
  formLinks: Array<{ key: string; name: string; href: string }>;
  site: PublicSiteConfig;
}

/** Keys of forms a page may link to, by what the page is about. */
export function relatedFormKeys(path: string): string[] {
  return /(event|catering|private-dining|party|function)/i.test(path) ? ['catering-inquiry'] : /(project|work|services|brief)/i.test(path) ? ['project-brief'] : [];
}

/** The document title of a page that was not found, or is gone: "Page not found | Harbor Table". */
export function notFoundTitle(chrome: Pick<Chrome, 'siteName' | 't'>, gone = false): string {
  const what = (gone ? chrome.t?.gone : chrome.t?.notFound) || 'Page not found';
  return chrome.siteName ? `${what} | ${chrome.siteName}` : what;
}

export async function resolvePage(path: string, o: ResolveOptions): Promise<ResolvedPage> {
  const { load, config } = o;
  let { view, chrome } = (o.shop && (await o.shop(path))) || (await load(path));
  const forms: Record<string, FormPayload> = {};
  const safeForm = async (key: string) => {
    try {
      return await o.getForm(key);
    } catch {
      return null;
    }
  };

  if (view.kind === 'notfound') {
    const b = builtinFor(stripLocale(path, chrome), config.demo);
    if (b?.page === 'form') {
      const form = await safeForm(b.formKey!);
      if (form) {
        forms[form.key] = form;
        view = builtinView(b, chrome, { path, siteUrl: o.siteUrl, demo: config.demo, form });
      }
    } else if (b) {
      view = builtinView(b, chrome, { path, siteUrl: o.siteUrl, demo: config.demo });
    }
  }

  const contact = (view.kind === 'page' && view.contact?.form) || (view.kind === 'builtin' && view.page === 'contact');
  if (contact) {
    const topics = view.kind === 'page' ? view.contact?.form?.topics ?? [] : [];
    forms.contact = (await safeForm('contact')) ?? fallbackContactForm(topics);
  }

  const formLinks: ResolvedPage['formLinks'] = [];
  if (view.kind === 'page' || view.kind === 'item' || view.kind === 'listing') {
    for (const key of relatedFormKeys(stripLocale(path, chrome))) {
      const form = await safeForm(key);
      if (form && !form.settings.closed) formLinks.push({ key, name: form.name, href: `/forms/${key}` });
    }
  }

  // Forms the page's form sections show (spec 059: the booking form on its own page).
  if (view.kind === 'page') {
    for (const s of view.sections) {
      const key = s.type === 'form_embed' ? s.fields.form_key : undefined;
      if (typeof key === 'string' && FORM_KEY.test(key) && !forms[key]) {
        const form = await safeForm(key);
        if (form) forms[key] = form;
      }
    }
  }

  if (config.demo) view = applyDemo(view, chrome.siteName);
  chrome = applySiteChrome(chrome, { demo: config.demo, cookieSettings: needsConsent(config.analytics) || !!chrome.embeds?.length, demoLinks: config.demoLinks });
  return { view, chrome, forms, formLinks, site: config };
}
