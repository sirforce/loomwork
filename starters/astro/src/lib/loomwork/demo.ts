/**
 * Demo-site notices (spec 052): the demo bar and "SAMPLE SITE" pill, the "fictitious" notes on listings, buttons that would buy, book or
 * sign up, page titles and the JSON-LD organization description. Also the Loomwork footer links every site shows.
 * Framework-neutral: both starters render these.
 */
import type { Link } from './content';
import type { PageModel } from './page-model';
import { resolveRoute } from './routing';
import type { ResolvedSeo } from './seo';
import type { SiteIndex } from './site-index';

export const LOOMWORK_URL = 'https://www.loomwork.link';
export const SOURCE_URL = 'https://github.com/sirforce/loomwork';
export const AUTHOR_URL = 'https://brentferree.com/loomwork';
export const DEMO_NOTICE = 'Fictitious, for demonstration only';
export const DEMO_TITLE_SUFFIX = ' (Loomwork demo)';
/** The page buy, book and sign-up buttons lead to on demo sites. */
export const DEMO_PATH = '/demo';
export const CONTACT_PATH = '/contact';
export const PRIVACY_PATH = '/privacy';

/** `LOOMWORK_DEMO=true` (also `1` or `yes`) turns the demo notices on. */
export function isDemo(value: string | boolean | undefined | null): boolean {
  if (typeof value === 'boolean') return value;
  return ['true', '1', 'yes', 'on'].includes(String(value ?? '').trim().toLowerCase());
}

export interface DemoBanner {
  /** "DEMO", set in bold. */
  lead: string;
  /** "<site> is a fictional business. Nothing here is real or for sale." */
  text: string;
  /** "Built with Loomwork →", to the Loomwork website. */
  link: Link;
  /** A second remark, such as `PARTLY_TRANSLATED` on pages in a locale the demo only partly covers. */
  note?: string;
}

/** Said on a demo's pages in a non-default locale: sample sets translate a few pages, the rest fall back. */
export const PARTLY_TRANSLATED = 'Only some pages of this demo are translated; the rest are in the site’s main language.';

/** The demo bar at the top of every page of a demo site (compact, never dismissible, role="note"). */
export function demoBanner(siteName: string, note?: string | null): DemoBanner {
  return {
    lead: 'DEMO',
    text: `${siteName} is a fictional business. Nothing here is real or for sale.`,
    link: { href: LOOMWORK_URL, label: 'Built with Loomwork →' },
    ...(note && { note }),
  };
}

/**
 * A demo's social profiles belong to a business that does not exist (https://instagram.example/…), so they lead to
 * the demo page like its buy and book buttons. Email addresses and site paths stay.
 */
export function demoSocial<T extends { url: string }>(links: T[]): T[] {
  return links.map((l) => (/^https?:\/\//i.test(l.url) ? { ...l, url: DEMO_PATH } : l));
}

/** What `chrome` gains on a demo site: the banner switch, the other demos, routed profiles, the translation note. */
export function demoChrome<C extends { name: string; locale: string; social?: Array<{ url: string }> }>(
  chrome: C,
  index: Pick<SiteIndex, 'defaultLocale'> | null,
  demoLinks: Link[] = SHOWCASE_DEMOS
): C & { demo: true; moreDemos: Link[]; demoNote?: string } {
  return {
    ...chrome,
    demo: true,
    moreDemos: withoutSite(demoLinks, { siteName: chrome.name }),
    ...(chrome.social && { social: demoSocial(chrome.social) }),
    ...(index && chrome.locale !== index.defaultLocale && { demoNote: PARTLY_TRANSLATED }),
  };
}

/** The bar as plain text (tests, feeds). */
export const demoBannerText = (siteName: string) => {
  const b = demoBanner(siteName);
  return `${b.lead} · ${b.text} · ${b.link.label}`;
};

/** The fixed "SAMPLE SITE" pill in the bottom-left corner of demo sites (after the main content in tab order). */
export const SAMPLE_BADGE: Link = { href: LOOMWORK_URL, label: 'SAMPLE SITE' };

/** The demo gallery on loomwork.link. */
export const DEMOS_URL = 'https://www.loomwork.link/demos/';

/**
 * Footer links: Loomwork, the AGPL source, the author, contact and privacy. On demos the Loomwork links move to the
 * Loomwork panel (demoPanelHtml), so the footer keeps the site's own contact and privacy links.
 */
export function footerLinks(opts: { demo?: boolean } = {}): Array<Link & { external: boolean }> {
  return [
    ...(opts.demo
      ? []
      : [
          { href: LOOMWORK_URL, label: 'Built with Loomwork', external: true },
          { href: SOURCE_URL, label: 'Source code (AGPL-3.0)', external: true },
          { href: AUTHOR_URL, label: 'Made by Brent Ferree', external: true },
        ]),
    { href: CONTACT_PATH, label: 'Contact', external: false },
    { href: PRIVACY_PATH, label: 'Privacy', external: false },
  ];
}

/** Extra footer links on demo sites: the demo gallery next to the Loomwork links. */
export function demoFooterLinks(): Link[] {
  return [
    { href: LOOMWORK_URL, label: 'www.loomwork.link' },
    { href: DEMOS_URL, label: 'All Loomwork demos' },
    { href: SOURCE_URL, label: 'Source code' },
    { href: AUTHOR_URL, label: 'About the project' },
  ];
}

/** The showcase demos (spec 058/059), the default "More demos" list. */
export const SHOWCASE_DEMOS: Link[] = [
  { label: 'Ember & Oak (coffee)', href: 'https://coffee.loomwork.link' },
  { label: 'Wayfarer Journal (travel)', href: 'https://travel.loomwork.link' },
  { label: 'Harbor Table (restaurant)', href: 'https://restaurant.loomwork.link' },
  { label: 'Relay (SaaS)', href: 'https://saas.loomwork.link' },
  { label: 'Northlight Studio (agency)', href: 'https://agency.loomwork.link' },
  { label: 'Halcyon Hart (DJ)', href: 'https://dj.loomwork.link' },
  { label: 'Volta One (product launch)', href: 'https://launch.loomwork.link' },
];

/**
 * Parse `LOOMWORK_DEMO_LINKS` ("Label|https://url,Label|https://url"). Entries without a label or an http(s) URL are
 * skipped. Returns null when the value is unset or empty, so the default list applies.
 */
export function parseDemoLinks(value: string | undefined | null): Link[] | null {
  const raw = String(value ?? '').trim();
  if (!raw) return null;
  const links: Link[] = [];
  for (const entry of raw.split(',')) {
    const [label, url] = entry.split('|').map((s) => s?.trim() ?? '');
    if (label && url && /^https?:\/\/[^\s]+$/i.test(url)) links.push({ label, href: url });
  }
  return links;
}

const hostOf = (url: string | undefined | null) => {
  try {
    return url ? new URL(url).host.toLowerCase() : null;
  } catch {
    return null;
  }
};

/** How a site recognises itself in a demo list: SITE_URL's host, LOOMWORK_SITE_ID (the demo's subdomain), its name. */
export interface ThisSite {
  siteUrl?: string | null;
  siteId?: string | null;
  siteName?: string | null;
}

/** "Ember & Oak (coffee)" → "ember & oak". */
const baseName = (s: string) => s.replace(/\s*\([^)]*\)\s*$/, '').trim().toLowerCase();
/** One name is the other, or starts it as whole words ("Volta" and "Volta One", "Ember & Oak Coffee" and "Ember & Oak"). */
const sameName = (a: string, b: string) => {
  const [x, y] = [baseName(a), baseName(b)].sort((p, q) => p.length - q.length) as [string, string];
  return !!x && (x === y || y.startsWith(`${x} `));
};

/** A demo list without the current site, matched by host, site id or name (so it works whatever SITE_URL is). */
export function withoutSite(links: Link[], here: ThisSite): Link[] {
  const host = hostOf(here.siteUrl);
  const id = here.siteId?.trim().toLowerCase();
  const name = here.siteName?.trim();
  return links.filter((l) => {
    const h = hostOf(l.href);
    if (host && h === host) return false;
    if (id && h && h.split('.').length > 2 && h.split('.')[0] === id) return false;
    return !(name && sameName(name, l.label));
  });
}

/**
 * The footer's "More demos" list: `LOOMWORK_DEMO_LINKS` or the showcase demos, without the current site (by SITE_URL's
 * host, or `siteId`: LOOMWORK_SITE_ID). Page models also leave out the site by its name (applyDemo, siteChrome).
 */
export function moreDemos(envValue: string | undefined | null, siteUrl?: string | null, here: Omit<ThisSite, 'siteUrl'> = {}): Link[] {
  return withoutSite(parseDemoLinks(envValue) ?? SHOWCASE_DEMOS, { ...here, siteUrl });
}

// --- the Loomwork panel at the bottom of every demo page ------------------------------------------

/** What the panel says about each showcase demo: its id (subdomain), what it is, its starter and its theme colours. */
export interface ShowcaseDemoInfo {
  id: string;
  name: string;
  kind: string;
  framework: string;
  /** Primary and accent colours, for the small swatch on its card. */
  colors: [string, string];
}

/** The showcase demos (scripts/showcase/showcase.json), for the "More demos" cards. */
export const SHOWCASE_DEMO_INFO: ShowcaseDemoInfo[] = [
  { id: 'coffee', name: 'Ember & Oak', kind: 'Coffee roaster', framework: 'Next.js', colors: ['#6B2A1A', '#E39B3C'] },
  { id: 'travel', name: 'Wayfarer Journal', kind: 'Travel journal', framework: 'Astro', colors: ['#1F4E5F', '#D9803F'] },
  { id: 'restaurant', name: 'Harbor Table', kind: 'Restaurant', framework: 'Nuxt', colors: ['#1D3F55', '#E0844A'] },
  { id: 'saas', name: 'Relay', kind: 'SaaS product', framework: 'SvelteKit', colors: ['#3A3FD4', '#21C29E'] },
  { id: 'agency', name: 'Northlight Studio', kind: 'Design agency', framework: 'ASP.NET Core', colors: ['#17233F', '#FF7A45'] },
  { id: 'dj', name: 'Halcyon Hart', kind: 'DJ and producer', framework: 'SvelteKit', colors: ['#1B1033', '#FF3D7F'] },
  { id: 'launch', name: 'Volta One', kind: 'Product launch', framework: 'Astro', colors: ['#0B0F14', '#C6FF3D'] },
];

/** One "More demos" card: the demo's name, what it is ("Coffee roaster · Next.js") and its colours, when known. */
export interface DemoCard {
  href: string;
  name: string;
  description: string | null;
  colors: [string, string] | null;
}

const panelLabelName = (label: string) => label.replace(/\s*\([^)]*\)\s*$/, '').trim();
const panelSameName = (a: string, b: string) => {
  const [x, y] = [a.trim().toLowerCase(), b.trim().toLowerCase()].sort((p, q) => p.length - q.length) as [string, string];
  return !!x && (x === y || y.startsWith(`${x} `));
};

/** Cards for a "More demos" list: a showcase demo is matched by its subdomain or its name, anything else keeps its label. */
export function demoCards(links: Array<{ href: string; label: string }>): DemoCard[] {
  return links.map((l) => {
    let sub: string | null = null;
    try {
      const parts = new URL(l.href).hostname.toLowerCase().split('.');
      sub = parts.length > 2 ? parts[0]! : null;
    } catch {
      sub = null;
    }
    const name = panelLabelName(l.label);
    const info = SHOWCASE_DEMO_INFO.find((d) => d.id === sub) ?? SHOWCASE_DEMO_INFO.find((d) => panelSameName(d.name, name));
    return info
      ? { href: l.href, name: info.name, description: `${info.kind} · ${info.framework}`, colors: info.colors }
      : { href: l.href, name: name || l.label, description: null, colors: null };
  });
}

/** The panel's own element: a labelled region after the site's footer, the same on every demo whatever its theme. */
export const DEMO_PANEL_ATTRS = { class: 'lw-demo-panel', 'aria-labelledby': 'lw-demo-panel-title', 'data-lw-demo-panel': '' } as const;
export const DEMO_PANEL_TITLE = 'This is a Loomwork demo';
export const DEMO_PANEL_CTA = 'Explore Loomwork';

const escPanel = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const COLOR = /^#[0-9a-f]{6}$/i;

/**
 * The inside of the Loomwork demo panel (render it in an element with DEMO_PANEL_ATTRS): "This is a Loomwork demo",
 * a line saying the business is fictitious, "Explore Loomwork →", a card per other demo, and the project links.
 */
export function demoPanelHtml(siteName: string, moreDemos: Array<{ href: string; label: string }>): string {
  const cards = demoCards(moreDemos)
    .map((c) => {
      const swatch =
        c.colors && COLOR.test(c.colors[0]) && COLOR.test(c.colors[1])
          ? `<svg class="lw-demo-panel__swatch" viewBox="0 0 32 32" width="32" height="32" aria-hidden="true" focusable="false"><rect width="32" height="32" rx="8" fill="${c.colors[0]}"/><circle cx="21" cy="21" r="7" fill="${c.colors[1]}"/></svg>`
          : '<span class="lw-demo-panel__swatch lw-demo-panel__swatch--none" aria-hidden="true"></span>';
      const desc = c.description ? `<span class="lw-demo-panel__desc">${escPanel(c.description)}</span>` : '';
      return `<li><a class="lw-demo-panel__card" href="${escPanel(c.href)}">${swatch}<span class="lw-demo-panel__card-text"><span class="lw-demo-panel__name">${escPanel(c.name)}</span>${desc}</span></a></li>`;
    })
    .join('');
  const more = cards
    ? `<nav class="lw-demo-panel__demos" aria-labelledby="lw-demo-panel-more"><h3 class="lw-demo-panel__subtitle" id="lw-demo-panel-more">More demos</h3><ul class="lw-demo-panel__cards" role="list">${cards}</ul></nav>`
    : '';
  const links = [
    { href: 'https://www.loomwork.link/demos/', label: 'All Loomwork demos' },
    { href: SOURCE_URL, label: 'Source code (AGPL-3.0)' },
    { href: AUTHOR_URL, label: 'Made by Brent Ferree' },
  ]
    .map((l) => `<li><a href="${l.href}">${l.label}</a></li>`)
    .join('');
  return (
    `<div class="lw-demo-panel__inner">` +
    `<div class="lw-demo-panel__intro"><div><h2 class="lw-demo-panel__title" id="lw-demo-panel-title">${DEMO_PANEL_TITLE}</h2>` +
    `<p class="lw-demo-panel__text">${escPanel(siteName)} is fictitious. Every page is managed in Loomwork, an open-source headless CMS.</p></div>` +
    `<a class="lw-demo-panel__cta" href="${LOOMWORK_URL}">${DEMO_PANEL_CTA} <span aria-hidden="true">→</span></a></div>` +
    more +
    `<nav class="lw-demo-panel__links" aria-label="About Loomwork"><ul role="list">${links}</ul></nav>` +
    `</div>`
  );
}

/** "Ember & Oak" → "Ember & Oak (Loomwork demo)"; idempotent. */
export function demoTitle(title: string): string {
  if (!title) return title;
  return title.endsWith(DEMO_TITLE_SUFFIX) ? title : `${title}${DEMO_TITLE_SUFFIX}`;
}

export const demoOrganizationDescription = (siteName: string) =>
  `${siteName} is a fictitious business, shown as a demo of Loomwork, an open-source headless CMS. Its products, services, prices, people and events are not real.`;

const ORG_TYPES =
  /^(Organization|Corporation|LocalBusiness|OnlineStore|OnlineBusiness|Store|Restaurant|CafeOrCoffeeShop|Bakery|BarOrPub|FoodEstablishment|NewsMediaOrganization|TravelAgency|ProfessionalService|NGO|EducationalOrganization|SportsOrganization|LodgingBusiness|Hotel)$/;

const isOrg = (node: Record<string, unknown>) => {
  const type = node['@type'];
  const types = Array.isArray(type) ? type : [type];
  return types.some((t) => typeof t === 'string' && ORG_TYPES.test(t)) || (typeof node['@id'] === 'string' && node['@id'].endsWith('#organization'));
};

/** Mark every organization node (top level, in @graph, or nested as publisher/author) as a fictitious demo business. */
function markOrganizations(node: unknown, description: string): unknown {
  if (Array.isArray(node)) return node.map((n) => markOrganizations(n, description));
  if (!node || typeof node !== 'object') return node;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(node)) out[k] = markOrganizations(v, description);
  if (isOrg(out)) out.description = description;
  return out;
}

const TITLE_META = new Set(['og:title', 'twitter:title', 'title']);

/** Page titles end with "(Loomwork demo)", and the organization's JSON-LD says it is a fictitious demo business. */
export function demoSeo(seo: ResolvedSeo, siteName: string): ResolvedSeo {
  const description = demoOrganizationDescription(siteName);
  const title = (t: string | null | undefined) => (t ? demoTitle(t) : t);
  return {
    ...seo,
    title: demoTitle(seo.title ?? siteName),
    ...(seo.open_graph && { open_graph: { ...seo.open_graph, title: title(seo.open_graph.title) ?? null } }),
    ...(seo.twitter && { twitter: { ...seo.twitter, title: title(seo.twitter.title) ?? null } }),
    ...(seo.meta_tags && {
      meta_tags: seo.meta_tags.map((m) => (TITLE_META.has(m.property ?? m.name ?? '') ? { ...m, content: demoTitle(m.content) } : m)),
    }),
    json_ld: (seo.json_ld ?? []).map((n) => markOrganizations(n, description) as Record<string, unknown>),
  };
}

// --- where a real business would take action ------------------------------------------

/** Labels of buttons that would buy, book, reserve or sign up. */
const ACTION_LABEL =
  /\b(buy|order|add to (cart|bag|basket)|checkout|check out|purchase|book|reserve|reservation|subscribe|subscription|sign ?up|register|enrol|enroll|join|get tickets|tickets|apply|donate|start (a |your |my )?(free )?(trial|subscription)|get started|request (a )?(quote|demo)|book a demo|schedule)\b/i;
/** Section components, field keys and collection names that hold products, prices, menus, bookings, plans, jobs or events. */
const COMMERCE_NAME =
  /(^|[_\-\s/])(products?|prices?|pricing|plans?|menus?|bookings?|reservations?|signup|sign_up|subscriptions?|subscribe|tickets?|jobs?|careers?|vacanc\w*|events?|tours?|offers?|shop|store|catalog\w*|packages?|memberships?|courses?|classes|rooms?|orders?|rates?)([_\-\s/]|$)/i;
const COMMERCE_TEXT = /([$€£¥]\s?\d|\d\s?(€|EUR|USD|GBP)\b|\b(per month|per person|per night|\/mo|book now|reserve now|buy now)\b)/i;
/** Sections that never list anything for sale (questions and answers, testimonials), and page heroes. */
const NEVER = new Set(['faq_list', 'quote', 'parallax_hero']);

export const isActionLabel = (label: string) => ACTION_LABEL.test(label);
export const isCommerceName = (name: string) => COMMERCE_NAME.test(name);

function textOf(v: unknown, depth = 0): string {
  if (depth > 6 || v === null || v === undefined) return '';
  if (typeof v === 'string') return v;
  if (typeof v === 'number' || typeof v === 'boolean') return '';
  if (Array.isArray(v)) return v.map((x) => textOf(x, depth + 1)).join(' ');
  if (typeof v === 'object') return Object.values(v).map((x) => textOf(x, depth + 1)).join(' ');
  return '';
}

function keysOf(v: unknown, out: string[] = [], depth = 0): string[] {
  if (depth > 6 || !v || typeof v !== 'object') return out;
  if (Array.isArray(v)) v.forEach((x) => keysOf(x, out, depth + 1));
  else
    for (const [k, x] of Object.entries(v)) {
      if (k === 'key' && typeof x === 'string') out.push(x);
      keysOf(x, out, depth + 1);
    }
  return out;
}

function hasActionLink(v: unknown, depth = 0): boolean {
  if (depth > 6 || !v || typeof v !== 'object') return false;
  if (Array.isArray(v)) return v.some((x) => hasActionLink(x, depth + 1));
  const o = v as Record<string, unknown>;
  if (typeof o.href === 'string' && typeof o.label === 'string' && isActionLabel(o.label)) return true;
  return Object.values(o).some((x) => hasActionLink(x, depth + 1));
}

/** Does a section list products, prices, a menu, plans, jobs or events, or ask people to buy, book or sign up? */
export function sectionNeedsNotice(section: Record<string, unknown>): boolean {
  const name = String(section.type === 'generic' ? section.component : section.type);
  if (NEVER.has(name)) return false;
  if (isCommerceName(name)) return true;
  if (keysOf(section).some((k) => isCommerceName(k) && k !== 'sort_order')) return true;
  if (hasActionLink(section)) return true;
  return COMMERCE_TEXT.test(textOf(section));
}

/** Do a detail page's fields describe something for sale or to book (a price, menu, tickets, a booking)? */
export function fieldsNeedNotice(fields: unknown[]): boolean {
  return keysOf(fields).some((k) => /(^|_)(price|prices|pricing|cost|fee|fees|salary|menu|tickets?|booking|plans?|rate)($|_)/i.test(k));
}

type Noticed = { demoNotice?: boolean };

/**
 * Rewrite a link that would buy, book or sign up so it leads to the demo page instead. Links to pages that exist
 * on the site (a shop listing, the subscriptions page) stay, so the demo can still be explored.
 */
export function demoLink(link: Link, index: SiteIndex | null): Link {
  if (!isActionLabel(link.label)) return link;
  if (link.href === DEMO_PATH) return link;
  const internal = link.href.startsWith('/') && !link.href.startsWith('//');
  if (internal && index) {
    const path = link.href.split(/[?#]/)[0]!;
    // with a catalog, buy buttons lead to the shop and its (test-mode) checkout
    if (index.commerce && (path === '/shop' || path.startsWith('/shop/'))) return link;
    if (path === CONTACT_PATH || resolveRoute(index, path)) return link;
    // CMS forms (/forms/<key>) carry their own demo statement, so they stay reachable
    if (path.startsWith('/forms/')) return link;
  }
  return { ...link, href: DEMO_PATH };
}

/**
 * The button of a form's ending (spec 080) on a demo site: one that would buy, book or sign up somewhere else leads
 * to the demo page, like the action buttons of the pages. Paths of this site and other buttons stay, and so do the
 * links in the ending's text, like any link in rich text.
 */
export function demoButton<T extends { label: string; url: string }>(button: T): T {
  return isActionLabel(button.label) && /^https?:\/\//i.test(button.url) ? { ...button, url: DEMO_PATH } : button;
}

function rewriteLinks(v: unknown, index: SiteIndex | null, depth = 0): unknown {
  if (depth > 10 || !v || typeof v !== 'object') return v;
  if (Array.isArray(v)) return v.map((x) => rewriteLinks(x, index, depth + 1));
  const o = v as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const [k, x] of Object.entries(o)) out[k] = k === 'seo' || k === 'chrome' ? x : rewriteLinks(x, index, depth + 1);
  if (typeof out.href === 'string' && typeof out.label === 'string' && Object.keys(out).length <= 3) return demoLink(out as Link, index);
  return out;
}

/**
 * The demo version of a page model: titles and JSON-LD marked, action buttons rewritten to the demo page, and
 * `demoNotice` set on the sections, listings and detail pages that show products, prices, menus, bookings, plans,
 * jobs or events. `chrome.demo` turns the banner on.
 */
export function applyDemo(model: PageModel, index: SiteIndex | null, demoLinks: Link[] = SHOWCASE_DEMOS): PageModel {
  const m = rewriteLinks(model, index) as PageModel & Record<string, unknown>;
  m.seo = demoSeo(model.seo, model.chrome.name);
  m.chrome = demoChrome(model.chrome, index, demoLinks);
  const mark = <T extends object>(x: T, on: boolean): T & Noticed => (on ? { ...x, demoNotice: true } : x);
  if ('sections' in m && Array.isArray(m.sections)) {
    m.sections = m.sections
      .map((s) => (s.type === 'social_links' ? { ...s, links: demoSocial(s.links) } : s))
      .map((s) => mark(s, sectionNeedsNotice(s as unknown as Record<string, unknown>)));
  }
  switch (m.view) {
    case 'landing':
      if (m.listing) m.listing = mark(m.listing, isCommerceName(m.listing.title) || isCommerceName(model.chrome.path));
      break;
    case 'detail':
      m.detail = mark(m.detail, fieldsNeedNotice(m.detail.fields) || isCommerceName(m.back?.href ?? '') || isCommerceName(model.chrome.path.split('/')[1] ?? ''));
      break;
    case 'collection':
      return { ...m, demoNotice: isCommerceName(m.title) || isCommerceName(model.chrome.path) } as PageModel;
  }
  return m;
}
