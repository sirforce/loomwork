/**
 * Pluggable analytics. Each provider is on only when its environment variable is set:
 *
 * | Provider | Variables | Cookies | Consent |
 * |---|---|---|---|
 * | PostHog (posthog-js) | POSTHOG_KEY, POSTHOG_HOST | none (cookieless mode) | not needed |
 * | Plausible | PLAUSIBLE_DOMAIN, PLAUSIBLE_SRC | none | not needed |
 * | Google Analytics 4 | GA4_MEASUREMENT_ID | yes | banner, Consent Mode v2 |
 * | Google Tag Manager | GTM_CONTAINER_ID | yes | banner, Consent Mode v2 |
 *
 * The server reads the environment (`analyticsConfig`) and serves the public part at `/api/site-config`; the
 * browser (`analytics-client.ts`) loads the providers and `track()` fans events out to all of them. To add a
 * provider, add it to `analyticsConfig`, `PROVIDERS` and `loaders` in analytics-client.ts: nothing else changes.
 * Framework-neutral and free of DOM and Node APIs.
 */

export interface PostHogConfig {
  key: string;
  host: string;
}

export interface AnalyticsConfig {
  /** The `site` property sent with every event (LOOMWORK_SITE_ID, e.g. "coffee"). */
  site: string | null;
  posthog: PostHogConfig | null;
  ga4: { measurementId: string } | null;
  gtm: { containerId: string } | null;
  plausible: { domain: string; src: string } | null;
}

/** What `/api/site-config` returns: public values only (analytics ids and the Turnstile site key are public). */
export interface SiteConfig {
  analytics: AnalyticsConfig;
  turnstileSiteKey: string | null;
}

export const DEFAULT_POSTHOG_HOST = 'https://us.i.posthog.com';
export const DEFAULT_PLAUSIBLE_SRC = 'https://plausible.io/js/script.js';
/** First-party cookie that remembers the visitor's answer to the cookie banner ("granted" or "denied"). */
export const CONSENT_COOKIE = 'loomwork_consent';

type Env = Record<string, string | undefined>;
const val = (env: Env, k: string) => (env[k] ?? '').trim();
const https = (v: string, fallback: string) => {
  try {
    const u = new URL(v);
    return u.protocol === 'https:' || u.hostname === 'localhost' ? v.replace(/\/+$/, '') : fallback;
  } catch {
    return fallback;
  }
};

/** Providers from environment variables. Ids that don't look right are ignored rather than injected. */
export function analyticsConfig(env: Env): AnalyticsConfig {
  const posthogKey = val(env, 'POSTHOG_KEY');
  const ga4 = val(env, 'GA4_MEASUREMENT_ID');
  const gtm = val(env, 'GTM_CONTAINER_ID');
  const plausible = val(env, 'PLAUSIBLE_DOMAIN');
  const site = val(env, 'LOOMWORK_SITE_ID');
  return {
    site: /^[a-z0-9][a-z0-9_-]{0,39}$/i.test(site) ? site : null,
    posthog: /^ph[a-z]?_[A-Za-z0-9]{10,80}$/.test(posthogKey) ? { key: posthogKey, host: https(val(env, 'POSTHOG_HOST'), DEFAULT_POSTHOG_HOST) } : null,
    ga4: /^G-[A-Z0-9]{4,20}$/.test(ga4) ? { measurementId: ga4 } : null,
    gtm: /^GTM-[A-Z0-9]{4,12}$/.test(gtm) ? { containerId: gtm } : null,
    plausible: /^[a-z0-9.-]+\.[a-z]{2,}(,[a-z0-9.-]+\.[a-z]{2,})*$/i.test(plausible) ? { domain: plausible, src: https(val(env, 'PLAUSIBLE_SRC'), DEFAULT_PLAUSIBLE_SRC) } : null,
  };
}

export function siteConfig(env: Env): SiteConfig {
  const turnstile = val(env, 'TURNSTILE_SITE_KEY');
  return { analytics: analyticsConfig(env), turnstileSiteKey: /^[A-Za-z0-9_-]{8,100}$/.test(turnstile) ? turnstile : null };
}

export type ProviderId = 'posthog' | 'plausible' | 'ga4' | 'gtm';

export interface ProviderInfo {
  id: ProviderId;
  name: string;
  /** Sets cookies, so it waits for consent. */
  cookies: boolean;
  /** For the privacy page. */
  privacy: string;
}

export const PROVIDERS: Record<ProviderId, ProviderInfo> = {
  posthog: {
    id: 'posthog',
    name: 'PostHog',
    cookies: false,
    privacy:
      'PostHog counts page views and a few events (for example, that a form was opened or sent) without cookies or browser storage. To count unique visitors it uses a one-way hash of your IP address and browser string with a salt that changes every day, so visits on different days cannot be linked together. No profile is created for you.',
  },
  plausible: {
    id: 'plausible',
    name: 'Plausible Analytics',
    cookies: false,
    privacy: 'Plausible Analytics counts page views without cookies and without storing personal data.',
  },
  ga4: {
    id: 'ga4',
    name: 'Google Analytics 4',
    cookies: true,
    privacy:
      'Google Analytics 4 measures visits and sets cookies, so it only loads if you accept analytics cookies in the cookie banner. Until then Google receives nothing from this site.',
  },
  gtm: {
    id: 'gtm',
    name: 'Google Tag Manager',
    cookies: true,
    privacy:
      'Google Tag Manager loads measurement tags that may set cookies, so it only loads if you accept analytics cookies in the cookie banner.',
  },
};

/** The providers turned on, in a stable order. */
export function enabledProviders(c: AnalyticsConfig): ProviderInfo[] {
  return (['posthog', 'plausible', 'ga4', 'gtm'] as const).filter((id) => c[id]).map((id) => PROVIDERS[id]);
}

/** Does any enabled provider set cookies? Then the cookie banner is shown. */
export const needsConsent = (c: AnalyticsConfig) => enabledProviders(c).some((p) => p.cookies);

export type Consent = 'granted' | 'denied' | null;

/** The visitor's stored answer, from a Cookie header or document.cookie. */
export function readConsent(cookie: string | null | undefined): Consent {
  const m = new RegExp(`(?:^|;\\s*)${CONSENT_COOKIE}=(granted|denied)(?:;|$)`).exec(cookie ?? '');
  return (m?.[1] as Consent) ?? null;
}

/** The Set-Cookie value for an answer: first-party, a year, Lax, Secure on https. */
export function consentCookie(value: 'granted' | 'denied', secure: boolean): string {
  return `${CONSENT_COOKIE}=${value}; Path=/; Max-Age=31536000; SameSite=Lax${secure ? '; Secure' : ''}`;
}

/**
 * Google Consent Mode v2 defaults: everything denied until the visitor accepts; `wait_for_update` gives the banner
 * a moment. Ads storage stays denied even after acceptance, since this site runs no advertising.
 */
export const CONSENT_DEFAULTS = {
  ad_storage: 'denied',
  ad_user_data: 'denied',
  ad_personalization: 'denied',
  analytics_storage: 'denied',
  functionality_storage: 'denied',
  personalization_storage: 'denied',
  security_storage: 'granted',
  wait_for_update: 500,
} as const;

export const CONSENT_GRANTED = { analytics_storage: 'granted', functionality_storage: 'granted' } as const;

/** Which providers may load given the stored consent: cookieless ones always, cookie-setting ones only when granted. */
export function allowedProviders(c: AnalyticsConfig, consent: Consent): ProviderId[] {
  return enabledProviders(c)
    .filter((p) => !p.cookies || consent === 'granted')
    .map((p) => p.id);
}

/**
 * posthog-js options: cookieless mode (no cookies or browser storage; PostHog counts unique visitors and sessions on
 * its servers from a daily-salted hash), no person profiles, page views on navigation. Cookieless mode already turns
 * posthog-js persistence off; `persistence: 'memory'` is kept as a second guard. The PostHog project must have
 * Settings → Web analytics → Cookieless tracking on, or PostHog drops the events.
 */
export function posthogOptions(c: PostHogConfig) {
  return {
    api_host: c.host,
    cookieless_mode: 'always' as const,
    persistence: 'memory' as const,
    person_profiles: 'identified_only' as const,
    capture_pageview: 'history_change' as const,
    disable_session_recording: true,
    autocapture: false,
  };
}

/** A tracker the browser layer registers per provider. */
export type Sink = (event: string, props: Record<string, unknown>) => void;

/** `track()` fan-out: every registered provider gets the event; one failing never stops the others. */
export function createTracker() {
  const sinks = new Map<string, Sink>();
  const queue: Array<[string, Record<string, unknown>]> = [];
  let ready = false;
  return {
    add(id: string, sink: Sink) {
      sinks.set(id, sink);
    },
    remove(id: string) {
      sinks.delete(id);
    },
    providers: () => [...sinks.keys()],
    /** Events tracked before the providers load are queued, then flushed. */
    ready() {
      ready = true;
      for (const [e, p] of queue.splice(0)) this.track(e, p);
    },
    track(event: string, props: Record<string, unknown> = {}) {
      if (!ready) {
        if (queue.length < 50) queue.push([event, props]);
        return;
      }
      for (const sink of sinks.values()) {
        try {
          sink(event, props);
        } catch {
          /* a provider failing must not break the page */
        }
      }
    },
  };
}

export interface ScriptTag {
  provider: ProviderId;
  src: string;
  attrs: Record<string, string | boolean>;
}

/**
 * External scripts to add for the given consent. GA4 and GTM appear only when consent is granted; PostHog is the
 * bundled posthog-js package (no script tag); Plausible is cookieless and always loads.
 */
export function providerScripts(c: AnalyticsConfig, consent: Consent): ScriptTag[] {
  const allowed = new Set(allowedProviders(c, consent));
  const out: ScriptTag[] = [];
  if (c.plausible && allowed.has('plausible')) out.push({ provider: 'plausible', src: c.plausible.src, attrs: { defer: true, 'data-domain': c.plausible.domain } });
  if (c.ga4 && allowed.has('ga4')) out.push({ provider: 'ga4', src: `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(c.ga4.measurementId)}`, attrs: { async: true } });
  if (c.gtm && allowed.has('gtm')) out.push({ provider: 'gtm', src: `https://www.googletagmanager.com/gtm.js?id=${encodeURIComponent(c.gtm.containerId)}`, attrs: { async: true } });
  return out;
}

/**
 * `dataLayer` commands to run before any Google tag, whatever the consent: Consent Mode v2 defaults (all denied),
 * then the stored answer as an update. Empty when neither GA4 nor GTM is on.
 */
export function googleBootstrap(c: AnalyticsConfig, consent: Consent): unknown[][] {
  if (!c.ga4 && !c.gtm) return [];
  const cmds: unknown[][] = [['consent', 'default', { ...CONSENT_DEFAULTS }]];
  if (consent === 'granted') cmds.push(['consent', 'update', { ...CONSENT_GRANTED }]);
  return cmds;
}

/** The privacy page's analytics paragraphs: only the providers that are on. */
export function analyticsPrivacy(c: AnalyticsConfig): { providers: ProviderInfo[]; cookies: boolean } {
  return { providers: enabledProviders(c), cookies: needsConsent(c) };
}
