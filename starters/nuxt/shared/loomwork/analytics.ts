/**
 * Pluggable analytics. Each provider is enabled only when its variable is set, and nothing loads otherwise:
 *
 *   POSTHOG_KEY (+ POSTHOG_HOST)        PostHog, cookieless mode (cookieless_mode: 'always')
 *   PLAUSIBLE_DOMAIN (+ PLAUSIBLE_SRC)  Plausible, cookieless
 *   GA4_MEASUREMENT_ID                  Google Analytics 4 (gtag.js), sets cookies: needs consent
 *   GTM_CONTAINER_ID                    Google Tag Manager, sets cookies: needs consent
 *
 * GA4 and GTM wait for consent: the page carries Google Consent Mode v2 defaults (everything "denied"), and
 * their scripts load only after the visitor accepts in the cookie banner. The choice is kept in a first-party
 * cookie (`lw_consent`). PostHog and Plausible store nothing on the device, so they need no consent.
 *
 * Adding a provider takes one file: this one. Add its settings to `AnalyticsConfig` and `analyticsConfig()`,
 * its scripts to `analyticsHead()`, a sink to `sinksFor()` and a line to `analyticsProviders()` (the privacy
 * page lists it from there). The browser side (analytics-browser.ts) needs no change unless it loads from npm.
 *
 * Pure functions, safe on the server and in the browser.
 */

import { mapCommerceEvent, type AnalyticsProviderId, type MappedEvent } from './commerce';

export interface AnalyticsConfig {
  /** LOOMWORK_SITE_ID: a `site` property on every event (PostHog super property, GA4/GTM/Plausible prop). */
  site?: string;
  posthog?: { key: string; host: string };
  plausible?: { domain: string; src: string };
  ga4?: { id: string };
  gtm?: { id: string };
}

export type Env = Record<string, string | undefined>;

const GA4_ID = /^G-[A-Z0-9]{4,20}$/;
const GTM_ID = /^GTM-[A-Z0-9]{4,12}$/;
const HOSTNAME = /^(?=.{1,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}(,([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63})*$/i;
const SITE_ID = /^[a-z0-9][a-z0-9_-]{0,39}$/i;
export const POSTHOG_DEFAULT_HOST = 'https://us.i.posthog.com';
export const PLAUSIBLE_DEFAULT_SRC = 'https://plausible.io/js/script.js';

function httpsUrl(value: string | undefined): string | undefined {
  if (!value) return undefined;
  try {
    const u = new URL(value.trim());
    return u.protocol === 'https:' || (u.protocol === 'http:' && /^(localhost|127\.0\.0\.1)$/.test(u.hostname)) ? u.href.replace(/\/$/, '') : undefined;
  } catch {
    return undefined;
  }
}

/** Providers from the environment. Values that don't look right are ignored (and never reach a script). */
export function analyticsConfig(env: Env): AnalyticsConfig {
  const v = (k: string) => env[k]?.trim() || undefined;
  const cfg: AnalyticsConfig = {};
  const site = v('LOOMWORK_SITE_ID');
  if (site && SITE_ID.test(site)) cfg.site = site;
  const phKey = v('POSTHOG_KEY');
  if (phKey && /^[A-Za-z0-9_-]{8,100}$/.test(phKey)) cfg.posthog = { key: phKey, host: httpsUrl(v('POSTHOG_HOST')) ?? POSTHOG_DEFAULT_HOST };
  const domain = v('PLAUSIBLE_DOMAIN');
  if (domain && HOSTNAME.test(domain)) cfg.plausible = { domain, src: httpsUrl(v('PLAUSIBLE_SRC')) ?? PLAUSIBLE_DEFAULT_SRC };
  const ga4 = v('GA4_MEASUREMENT_ID')?.toUpperCase();
  if (ga4 && GA4_ID.test(ga4)) cfg.ga4 = { id: ga4 };
  const gtm = v('GTM_CONTAINER_ID')?.toUpperCase();
  if (gtm && GTM_ID.test(gtm)) cfg.gtm = { id: gtm };
  return cfg;
}

/** GA4 and GTM set cookies, so they need the visitor's consent. */
export const needsConsent = (cfg: AnalyticsConfig): boolean => !!(cfg.ga4 || cfg.gtm);

// =============================================================================
// Consent
// =============================================================================

export type Consent = 'granted' | 'denied' | 'unset';
export const CONSENT_COOKIE = 'lw_consent';

/**
 * Consent categories. `analytics`: measurement that sets cookies (GA4, GTM). `embeds`: third-party players that set
 * cookies when they load (Spotify, Mixcloud; marketing and functional cookies of those services). Each category has
 * its own first-party cookie; the analytics one keeps its original name.
 */
export type ConsentCategory = 'analytics' | 'embeds';
export const CONSENT_COOKIES: Record<ConsentCategory, string> = { analytics: CONSENT_COOKIE, embeds: 'lw_consent_embeds' };

export function readConsent(cookieHeader: string | null | undefined, category: ConsentCategory = 'analytics'): Consent {
  const m = new RegExp(`(?:^|;\\s*)${CONSENT_COOKIES[category]}=(granted|denied)(?:;|$)`).exec(cookieHeader ?? '');
  return (m?.[1] as Consent | undefined) ?? 'unset';
}

/** The Set-Cookie / document.cookie value for a choice, kept for 180 days. */
export function consentCookie(choice: 'granted' | 'denied', secure = true, category: ConsentCategory = 'analytics'): string {
  return `${CONSENT_COOKIES[category]}=${choice}; Path=/; Max-Age=${180 * 24 * 3600}; SameSite=Lax${secure ? '; Secure' : ''}`;
}

/** What each embed provider does, for the cookie settings and the privacy page. */
export const EMBED_NOTES: Record<string, string> = {
  Spotify:
    'Spotify players (music embeds) load only when you choose to play one, or after you allow music players in "Cookie settings". When loaded, Spotify sets its own cookies and receives your IP address, as on its own site.',
  Mixcloud:
    'Mixcloud players (mix embeds) load only when you choose to play one, or after you allow music players in "Cookie settings". When loaded, Mixcloud sets its own cookies and receives your IP address, as on its own site.',
};

/** Embed providers as privacy notes (all set cookies once loaded). */
export function embedProviders(names: string[]): ProviderNote[] {
  return names.filter((n) => EMBED_NOTES[n]).map((n) => ({ name: n, cookies: true, text: EMBED_NOTES[n]! }));
}

/** The categories the cookie settings offer on this site: analytics when a cookie-setting provider is on, embeds when the site has players. */
export function consentCategories(cfg: AnalyticsConfig, embeds: string[] = []): Array<{ id: ConsentCategory; label: string; providers: string[] }> {
  const analyticsNames = analyticsProviders(cfg).filter((p) => p.cookies).map((p) => p.name);
  return [
    ...(analyticsNames.length ? [{ id: 'analytics' as const, label: 'Analytics', providers: analyticsNames }] : []),
    ...(embeds.length ? [{ id: 'embeds' as const, label: 'Music players', providers: embeds }] : []),
  ];
}

const CONSENT_KEYS = ['ad_storage', 'analytics_storage', 'ad_user_data', 'ad_personalization'] as const;
export const consentState = (granted: boolean) => Object.fromEntries(CONSENT_KEYS.map((k) => [k, granted ? 'granted' : 'denied']));

// =============================================================================
// Head tags
// =============================================================================

export interface HeadScript {
  id: string;
  src?: string;
  /** Inline code. Only ever built from validated ids, never from free text. */
  inline?: string;
  attrs?: Record<string, string>;
}

const GTAG_STUB = 'window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments);}';

/**
 * The scripts a page needs for this config and consent. With GA4 or GTM, the Consent Mode defaults come
 * first (all denied, or granted when the visitor already accepted). The Google scripts themselves are
 * included only when consent is granted. PostHog loads from npm in the browser (analytics-browser.ts).
 */
export function analyticsHead(cfg: AnalyticsConfig, consent: Consent): { scripts: HeadScript[]; gtmNoscript?: string } {
  const scripts: HeadScript[] = [];
  const granted = consent === 'granted';
  if (needsConsent(cfg)) {
    scripts.push({
      id: 'lw-consent-default',
      inline: `${GTAG_STUB}gtag('consent','default',${JSON.stringify({ ...consentState(false), wait_for_update: 500 })});${
        granted ? `gtag('consent','update',${JSON.stringify(consentState(true))});` : ''
      }`,
    });
  }
  if (cfg.plausible) {
    scripts.push({ id: 'lw-plausible', src: cfg.plausible.src, attrs: { defer: '', 'data-domain': cfg.plausible.domain } });
    scripts.push({ id: 'lw-plausible-queue', inline: 'window.plausible=window.plausible||function(){(window.plausible.q=window.plausible.q||[]).push(arguments)};' });
  }
  if (granted && cfg.ga4) {
    scripts.push({ id: 'lw-ga4', src: `https://www.googletagmanager.com/gtag/js?id=${cfg.ga4.id}`, attrs: { async: '' } });
    // page_view is sent by the site on every navigation (client-side ones included), so not by config.
    const params = { send_page_view: false, ...(cfg.site && { site: cfg.site }) };
    scripts.push({ id: 'lw-ga4-config', inline: `${GTAG_STUB}gtag('js',new Date());gtag('config','${cfg.ga4.id}',${JSON.stringify(params)});` });
  }
  if (granted && cfg.gtm) {
    scripts.push({
      id: 'lw-gtm',
      inline:
        "(function(w,d,s,l,i){w[l]=w[l]||[];w[l].push({'gtm.start':new Date().getTime(),event:'gtm.js'});" +
        "var f=d.getElementsByTagName(s)[0],j=d.createElement(s),dl=l!='dataLayer'?'&l='+l:'';j.async=true;" +
        `j.src='https://www.googletagmanager.com/gtm.js?id='+i+dl;f.parentNode.insertBefore(j,f);})(window,document,'script','dataLayer','${cfg.gtm.id}');`,
    });
  }
  return { scripts, ...(granted && cfg.gtm && { gtmNoscript: `https://www.googletagmanager.com/ns.html?id=${cfg.gtm.id}` }) };
}

// =============================================================================
// Events
// =============================================================================

/** Event properties. Commerce events carry `ecommerce` (see commerce.ts), which each provider gets in its own shape. */
export type Props = Record<string, unknown>;
export type Sink = (event: string, props: Props) => void;

/** One track(event, props) that fans out to every sink; a failing provider never breaks the others. */
export function createTracker(sinks: Sink[], site?: string) {
  return (event: string, props: Props = {}) => {
    const all = { ...(site && { site }), ...props };
    for (const sink of sinks) {
      try {
        sink(event, all);
      } catch {
        /* analytics must never break the page */
      }
    }
  };
}

type Win = {
  posthog?: { capture: (e: string, p?: object) => void };
  gtag?: (...a: unknown[]) => void;
  dataLayer?: unknown[];
  plausible?: (e: string, o?: { props?: object; u?: string; revenue?: { currency: string; amount: number } }) => void;
};

/** Commerce events (view_item, add_to_cart, …) become each provider's ecommerce event; others pass through. */
const mapped = (provider: AnalyticsProviderId, e: string, p: Props): MappedEvent => mapCommerceEvent(provider, e, p) ?? { name: e, props: p };

/** A sink per enabled provider. `posthog` is the initialised instance, when PostHog is on. */
export function sinksFor(cfg: AnalyticsConfig, win: Win, posthog?: Win['posthog']): Sink[] {
  const sinks: Sink[] = [];
  if (cfg.posthog && posthog)
    sinks.push((e, p) => {
      const m = mapped('posthog', e, p);
      posthog.capture(m.name, m.props);
    });
  if (cfg.plausible)
    sinks.push((e, p) => {
      const m = mapped('plausible', e, p);
      win.plausible?.(m.name, { props: m.props, ...(m.revenue && { revenue: m.revenue }) });
    });
  if (cfg.ga4)
    sinks.push((e, p) => {
      const m = mapped('ga4', e, p);
      win.gtag?.('event', m.name, m.props);
    });
  if (cfg.gtm)
    sinks.push((e, p) => {
      const m = mapped('gtm', e, p);
      const layer = (win.dataLayer ??= []);
      // GA4 ecommerce in GTM: clear the previous ecommerce object first
      if ('ecommerce' in m.props) layer.push({ ecommerce: null });
      layer.push({ event: m.name, ...m.props });
    });
  return sinks;
}

/** A page view after a client-side navigation (PostHog and Plausible track history changes themselves). */
export function pageView(cfg: AnalyticsConfig, win: Win, url: string, title: string): void {
  const u = new URL(url);
  if (cfg.ga4) win.gtag?.('event', 'page_view', { page_location: u.href, page_path: u.pathname, page_title: title, ...(cfg.site && { site: cfg.site }) });
  if (cfg.gtm) (win.dataLayer ??= []).push({ event: 'page_view', page_location: u.href, page_path: u.pathname, page_title: title, ...(cfg.site && { site: cfg.site }) });
}

/**
 * PostHog init options: cookieless mode (no cookies or browser storage; PostHog counts unique visitors and sessions
 * on its servers from a daily-salted hash), no person profiles, SPA page views, no replay or autocapture. Cookieless
 * mode already turns posthog-js persistence off; `persistence: 'memory'` is kept as a second guard. The PostHog
 * project must have Settings → Web analytics → Cookieless tracking on, or PostHog drops the events.
 */
export function posthogOptions(cfg: AnalyticsConfig) {
  if (!cfg.posthog) return null;
  return {
    key: cfg.posthog.key,
    options: {
      api_host: cfg.posthog.host,
      cookieless_mode: 'always' as const,
      persistence: 'memory' as const,
      person_profiles: 'identified_only' as const,
      capture_pageview: 'history_change' as const,
      capture_pageleave: true,
      disable_session_recording: true,
      autocapture: false,
      disable_surveys: true,
    },
    superProperties: cfg.site ? { site: cfg.site } : {},
  };
}

// =============================================================================
// Privacy page
// =============================================================================

export interface ProviderNote {
  name: string;
  cookies: boolean;
  text: string;
}

/** What each enabled provider does, for the privacy page. Only enabled providers are listed. */
export function analyticsProviders(cfg: AnalyticsConfig): ProviderNote[] {
  const out: ProviderNote[] = [];
  if (cfg.posthog)
    out.push({
      name: 'PostHog',
      cookies: false,
      text: 'PostHog counts page views and a few events (for example, that a form was opened or sent) without cookies or browser storage. To count unique visitors it uses a one-way hash of your IP address and browser string with a salt that changes every day, so visits on different days cannot be linked together. No profile is created for you.',
    });
  if (cfg.plausible)
    out.push({
      name: 'Plausible',
      cookies: false,
      text: 'Plausible counts page views without cookies and without storing anything on your device.',
    });
  if (cfg.ga4)
    out.push({
      name: 'Google Analytics',
      cookies: true,
      text: 'Google Analytics measures visits with cookies, and loads only if you accept analytics cookies in the cookie banner. You can change your choice at any time with "Cookie settings" in the footer.',
    });
  if (cfg.gtm)
    out.push({
      name: 'Google Tag Manager',
      cookies: true,
      text: 'Google Tag Manager loads measurement tags that may set cookies, and runs only if you accept analytics cookies in the cookie banner. You can change your choice at any time with "Cookie settings" in the footer.',
    });
  return out;
}
