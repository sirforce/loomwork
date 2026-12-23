/**
 * Demo notices (spec 052). With LOOMWORK_DEMO=true the site says plainly, everywhere it matters, that the
 * business is fictitious: a compact demo bar and a "SAMPLE SITE" badge on every page, "Fictitious, for demonstration only" next to prices,
 * menus, plans, bookings, events and jobs, titles ending "(Loomwork demo)", and buy, book and sign-up
 * buttons that lead to /demo instead of pretending to work. Pure functions, no framework.
 */
import type { SeoBlock } from '@loomwork-cms/client';
import type { Card, Chrome, FieldView, Hero, Listing, NavLink, SectionView, SiteNotices, View } from './types';

export const LOOMWORK_URL = 'https://www.loomwork.link';
export const SOURCE_URL = 'https://github.com/sirforce/loomwork';
export const AUTHOR_URL = 'https://brentferree.com/loomwork';
export const DEMO_NOTICE = 'Fictitious, for demonstration only';
export const DEMO_TITLE_SUFFIX = ' (Loomwork demo)';
/** The page buy, book and sign-up buttons lead to on demos. */
export const DEMO_PATH = '/demo';

/** The demo gallery on loomwork.link: every live demo, side by side. */
export const DEMO_GALLERY_URL = 'https://www.loomwork.link/demos/';

/**
 * The compact demo bar (spec 052, revised): signal yellow, near-black text, the same on every demo.
 * "DEMO · <site> is a fictional business. Nothing here is real or for sale. · Built with Loomwork →"
 */
export function demoBanner(siteName: string): NonNullable<SiteNotices['banner']> {
  return {
    lead: 'DEMO',
    text: `${siteName} is a fictional business. Nothing here is real or for sale.`,
    href: LOOMWORK_URL,
    linkText: 'Built with Loomwork →',
  };
}

/** The fixed "SAMPLE SITE" pill in the bottom-left corner of every demo page. */
export function demoBadge(): NonNullable<SiteNotices['badge']> {
  return { text: 'SAMPLE SITE', href: LOOMWORK_URL, label: 'Sample site: this is a Loomwork demo. Learn about Loomwork' };
}

export function demoFooterText(siteName: string): string {
  return `${siteName} is a fictitious business, made up to demonstrate Loomwork. Nothing on this site can be bought or booked.`;
}

/**
 * The project links every site carries in its footer, then Contact and Privacy. On demos the project links and the
 * demo gallery move to the Loomwork panel (demoPanelHtml), so the footer keeps Contact and Privacy.
 */
export function footerLinks(opts: { contactHref?: string; privacyHref?: string; demo?: boolean } = {}): NavLink[] {
  return [
    ...(opts.demo
      ? []
      : [
          { href: LOOMWORK_URL, label: 'Built with Loomwork' },
          { href: SOURCE_URL, label: 'Source code (AGPL-3.0)' },
          { href: AUTHOR_URL, label: 'Made by Brent Ferree' },
        ]),
    { href: opts.contactHref ?? '/contact', label: 'Contact' },
    { href: opts.privacyHref ?? '/privacy', label: 'Privacy' },
  ];
}

/** The seven showcase demos (spec 058/059), for the "More demos" footer list when LOOMWORK_DEMO_LINKS is unset. */
export const SHOWCASE_DEMOS: NavLink[] = [
  { label: 'Ember & Oak (coffee)', href: 'https://coffee.loomwork.link' },
  { label: 'Wayfarer Journal (travel)', href: 'https://travel.loomwork.link' },
  { label: 'Harbor Table (restaurant)', href: 'https://restaurant.loomwork.link' },
  { label: 'Relay (SaaS)', href: 'https://saas.loomwork.link' },
  { label: 'Northlight Studio (agency)', href: 'https://agency.loomwork.link' },
  { label: 'Halcyon Hart (DJ)', href: 'https://dj.loomwork.link' },
  { label: 'Volta One (product launch)', href: 'https://launch.loomwork.link' },
];

const hostOfUrl = (u: string | undefined): string | null => {
  try {
    return u ? new URL(u).hostname.toLowerCase() : null;
  } catch {
    return null;
  }
};

/** How a site recognises itself in a demo list: SITE_URL's host, LOOMWORK_SITE_ID (the demo's subdomain), its name. */
export interface ThisSite {
  siteUrl?: string;
  siteId?: string;
  siteName?: string;
}

/** "Ember & Oak (coffee)" → "ember & oak". */
const baseName = (s: string) => s.replace(/\s*\([^)]*\)\s*$/, '').trim().toLowerCase();
/** One name is the other, or starts it as whole words ("Volta" and "Volta One", "Ember & Oak Coffee" and "Ember & Oak"). */
const sameName = (a: string, b: string) => {
  const [x, y] = [baseName(a), baseName(b)].sort((p, q) => p.length - q.length) as [string, string];
  return !!x && (x === y || y.startsWith(`${x} `));
};

/** A demo list without the current site, matched by host, site id or name (so it works whatever SITE_URL is). */
export function withoutSite(links: NavLink[], here: ThisSite): NavLink[] {
  const host = hostOfUrl(here.siteUrl);
  const id = here.siteId?.trim().toLowerCase();
  const name = here.siteName?.trim();
  return links.filter((l) => {
    const h = hostOfUrl(l.href);
    if (host && h === host) return false;
    if (id && h && h.split('.').length > 2 && h.split('.')[0] === id) return false;
    return !(name && sameName(name, l.label));
  });
}

/**
 * "More demos" links: LOOMWORK_DEMO_LINKS (`Label|https://url,Label|https://url`) or the showcase list, without
 * the current site (by SITE_URL's host or `siteId`: LOOMWORK_SITE_ID; applySiteChrome also matches the site name).
 * Entries that are not https URLs with a label are skipped.
 */
export function demoLinks(value: string | undefined, siteUrl?: string, here: Omit<ThisSite, 'siteUrl'> = {}): NavLink[] {
  const parsed = value?.trim()
    ? value
        .split(',')
        .map((entry) => entry.split('|').map((x) => x.trim()))
        .filter(([label, href]) => !!label && !!href && /^https:\/\/[^\s|]+$/i.test(href) && !!hostOfUrl(href))
        .map(([label, href]) => ({ label: label!.slice(0, 60), href: href! }))
    : SHOWCASE_DEMOS;
  return withoutSite(parsed, { ...here, siteUrl });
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

/** "Menu | Harbor Table" → "Menu | Harbor Table (Loomwork demo)". Idempotent. */
export function demoTitle(title: string): string;
export function demoTitle(title: string | null | undefined): string | null | undefined;
export function demoTitle(title: string | null | undefined) {
  if (!title) return title;
  return title.endsWith(DEMO_TITLE_SUFFIX) ? title : `${title}${DEMO_TITLE_SUFFIX}`;
}

const ORG_TYPES = new Set([
  'Organization', 'Corporation', 'LocalBusiness', 'Restaurant', 'CafeOrCoffeeShop', 'FoodEstablishment', 'Store',
  'OnlineStore', 'ProfessionalService', 'NewsMediaOrganization', 'SoftwareCompany', 'Bakery', 'BarOrPub',
]);

function isOrganization(node: Record<string, unknown>): boolean {
  const types = Array.isArray(node['@type']) ? node['@type'] : [node['@type']];
  if (types.some((t) => typeof t === 'string' && ORG_TYPES.has(t))) return true;
  return typeof node['@id'] === 'string' && /#(organization|restaurant|business|store|cafe)$/i.test(node['@id']);
}

export function demoOrganizationDescription(name: string): string {
  return `${name} is a fictitious demo business, made up to demonstrate Loomwork, an open-source headless CMS. It is not a real business; nothing can be bought or booked.`;
}

/** Titles end "(Loomwork demo)" and organization JSON-LD says it is a fictitious demo business. */
export function demoSeo(seo: SeoBlock, siteName: string): SeoBlock {
  const markOrg = (node: unknown): unknown => {
    if (!node || typeof node !== 'object' || Array.isArray(node)) return node;
    const n = node as Record<string, unknown>;
    const out: Record<string, unknown> = { ...n };
    if (Array.isArray(n['@graph'])) out['@graph'] = n['@graph'].map(markOrg);
    if (isOrganization(n)) out.description = demoOrganizationDescription(typeof n.name === 'string' ? n.name : siteName);
    return out;
  };
  const og = seo.open_graph as (SeoBlock['open_graph'] & { title?: string | null }) | null | undefined;
  const tw = seo.twitter as (SeoBlock['twitter'] & { title?: string | null }) | null | undefined;
  return {
    ...seo,
    title: demoTitle(seo.title),
    ...(og && { open_graph: { ...og, title: demoTitle(og.title) } }),
    ...(tw && { twitter: { ...tw, title: demoTitle(tw.title) } }),
    json_ld: Array.isArray(seo.json_ld) ? (seo.json_ld.map(markOrg) as SeoBlock['json_ld']) : seo.json_ld,
  } as SeoBlock;
}

// =============================================================================
// Links that would act on a fictitious business
// =============================================================================

/** Hosts reserved for documentation (RFC 2606/6761): every sample business lives on one. */
const RESERVED_HOST = /(^|\.)(example|test|invalid|localhost)$|(^|\.)example\.(com|net|org)$/i;

function hostOf(href: string): string | null {
  const mail = /^mailto:([^?]+)/i.exec(href);
  if (mail) return mail[1]!.split('@')[1]?.toLowerCase() ?? null;
  try {
    const u = new URL(href);
    return u.protocol === 'http:' || u.protocol === 'https:' ? u.hostname.toLowerCase() : null;
  } catch {
    return null;
  }
}

/** A link to a made-up business's own site or app (an external .example address). */
export function isFictitiousHref(href: string | null | undefined): boolean {
  if (!href) return false;
  const host = hostOf(href);
  return !!host && RESERVED_HOST.test(host);
}

/** Labels of actions a real business would take money or bookings for. */
const ACTION = /\b(book|buy|order|reserve|reservations?|sign ?up|subscribe|start (a |your )?(free )?trial|start free|try .*free|get started|purchase|add to (cart|bag)|check ?out|apply|tickets?|register|pre-?order|gift cards?|upgrade|choose|get (the )?app)\b/i;

export function isTransactional(label: string | null | undefined, href: string | null | undefined): boolean {
  if (isFictitiousHref(href)) return true;
  return !!label && ACTION.test(label) && !!href && /^https?:/i.test(href) && !href.startsWith('/');
}

export function demoHref(label?: string | null): string {
  return label ? `${DEMO_PATH}?action=${encodeURIComponent(label.slice(0, 80))}` : DEMO_PATH;
}

/**
 * The button of a form's ending (spec 080) on a demo site: one that would buy, book or sign up somewhere else, or
 * that leads to the made-up business's own address, goes to the demo page like the action buttons of the pages.
 * Paths of this site and other buttons stay, and so do the links in the ending's text, like any link in rich text.
 */
export function demoButton<T extends { label: string; url: string }>(button: T): T {
  return isTransactional(button.label, button.url) ? { ...button, url: demoHref(button.label) } : button;
}

/** Names of sections, collections and pages whose content would be sold, booked or applied for. */
const NOTICE = /(price|pricing|plan|menu|dish|product|shop|store|event|ticket|reserv|booking|book-a|class|course|job|career|opening|role|gift|offer|sale|catering|private-dining|subscription)/i;

export function needsNotice(name: string | null | undefined): boolean {
  return !!name && NOTICE.test(name);
}

// =============================================================================
// Applying the demo to a view
// =============================================================================

function fixLink<T extends { href: string; label?: string; text?: string }>(link: T): { link: T; changed: boolean } {
  const label = link.label ?? link.text;
  if (!isTransactional(label, link.href)) return { link, changed: false };
  return { link: { ...link, href: demoHref(label) }, changed: true };
}

function fixHero(hero: Hero): Hero {
  let changed = false;
  const actions = hero.actions.map((a) => {
    const r = fixLink(a);
    changed ||= r.changed;
    return r.link;
  });
  return changed ? { ...hero, actions, notice: DEMO_NOTICE } : { ...hero, actions };
}

function fixCard(card: Card): Card {
  return card.href && isFictitiousHref(card.href) ? { ...card, href: demoHref(card.title) } : card;
}

function fixViews(views: FieldView[]): FieldView[] {
  return views.map((v): FieldView => {
    switch (v.type) {
      case 'link':
        return isTransactional(v.text || v.label, v.href) ? { ...v, href: demoHref(v.text || v.label) } : v;
      case 'cards':
        return { ...v, cards: v.cards.map(fixCard) };
      case 'list':
        return { ...v, items: v.items.map(fixViews) };
      case 'group':
        return { ...v, fields: fixViews(v.fields) };
      case 'sections':
        return { ...v, sections: v.sections.map(fixSection) };
      default:
        return v;
    }
  });
}

/** Section fields: `<x>_url` (with `<x>_label`), `booking_url`, `cta_url`... and nested items. */
function fixFields(fields: Record<string, any>): { fields: Record<string, any>; changed: boolean } {
  let changed = false;
  const out: Record<string, any> = {};
  for (const [k, v] of Object.entries(fields)) {
    if (typeof v === 'string' && /(_url|^url|href)$/.test(k)) {
      const stem = k.replace(/_?(url|href)$/, '');
      const label = fields[`${stem}_label`] ?? fields[`${stem}_text`] ?? fields.label ?? fields.title ?? stem;
      if (isTransactional(String(label), v) || (/(booking|buy|signup|sign_up|ticket|order|subscribe)/.test(stem) && isFictitiousHref(v))) {
        out[k] = demoHref(String(label));
        changed = true;
        continue;
      }
    }
    if (Array.isArray(v)) {
      out[k] = v.map((x) => {
        if (!x || typeof x !== 'object' || Array.isArray(x) || 'src' in x) return x;
        const r = fixFields(x);
        changed ||= r.changed;
        return r.fields;
      });
      continue;
    }
    out[k] = v;
  }
  return { fields: out, changed };
}

function fixSection(s: SectionView): SectionView {
  const { fields, changed } = fixFields(s.fields);
  // form_embed already gets the longer form note from the page; skip the short DEMO_NOTICE so notices do not stack.
  const notice = s.type === 'form_embed' ? undefined : changed || needsNotice(s.type) ? DEMO_NOTICE : undefined;
  return { ...s, fields, views: fixViews(s.views), ...(notice && { notice }) };
}

function fixListing(l: Listing): Listing {
  return {
    ...l,
    cards: l.cards.map(fixCard),
    inline: l.inline.map((i) => ({ ...i, views: fixViews(i.views) })),
    ...(needsNotice(l.key) && { notice: DEMO_NOTICE }),
  };
}

/** Rewrite buy/book/sign-up links to /demo, add inline notices and mark titles and JSON-LD. */
export function applyDemo(view: View, siteName: string): View {
  switch (view.kind) {
    case 'page': {
      const hero = fixHero(view.hero);
      const pageNotice = needsNotice(view.page.slug) ? { ...hero, notice: DEMO_NOTICE } : hero;
      // Contact pages show one form-specific demo note on the form; drop the short hero notice so they do not stack.
      const heroOut = view.contact ? { ...pageNotice, notice: undefined } : pageNotice;
      return {
        ...view,
        hero: heroOut,
        sections: view.sections.map(fixSection),
        details: fixViews(view.details),
        listings: view.listings.map(fixListing),
        seo: demoSeo(view.seo, siteName),
      };
    }
    case 'item':
      return {
        ...view,
        hero: fixHero(view.hero),
        details: fixViews(view.details),
        ...(needsNotice(view.collection) && { notice: DEMO_NOTICE }),
        seo: demoSeo(view.seo, siteName),
      };
    case 'listing':
      return { ...view, hero: fixHero(view.hero), listings: view.listings.map(fixListing), seo: demoSeo(view.seo, siteName) };
    case 'blog':
    case 'post':
    case 'builtin':
    case 'shop':
      return { ...view, seo: demoSeo(view.seo, siteName) };
    default:
      return view;
  }
}

/** Footer links for every site; the demo bar, sample badge, "More demos" and the Loomwork panel on demos. */
export function applySiteChrome(chrome: Chrome, opts: { demo: boolean; cookieSettings?: boolean; demoLinks?: NavLink[] }): Chrome {
  const prefix = chrome.locale !== chrome.defaultLocale ? `/${chrome.locale}` : '';
  // A made-up business has no real profiles: on a demo its social links lead to the demo page, like its other outbound actions.
  const social = opts.demo ? chrome.social?.map((l) => (/^https?:/i.test(l.url) && isFictitiousHref(l.url) ? { ...l, url: demoHref(`${l.label} (example)`) } : l)) : chrome.social;
  return {
    ...chrome,
    ...(social && { social }),
    notices: {
      ...(opts.demo && {
        banner: demoBanner(chrome.siteName),
        badge: demoBadge(),
        ...(() => {
          const moreDemos = withoutSite(opts.demoLinks ?? demoLinks(undefined), { siteName: chrome.siteName });
          return { moreDemos, panel: demoPanelHtml(chrome.siteName, moreDemos) };
        })(),
      }),
      footerLinks: footerLinks({ contactHref: `${prefix}/contact`, privacyHref: `${prefix}/privacy`, demo: opts.demo }),
      cookieSettings: !!opts.cookieSettings,
    },
  };
}
