/**
 * Analytics in the browser: reads the public config from `/api/site-config` at run time (so static pages pick up
 * the deployed environment), shows the cookie banner when a cookie-setting provider is on, loads the providers the
 * visitor allows, records page views (also on client-side navigations) and exposes `track()`.
 * Framework-neutral DOM code. See analytics.ts for the providers and how to add one.
 */
import {
  allowedProviders,
  CONSENT_GRANTED,
  consentCookie,
  createTracker,
  googleBootstrap,
  needsConsent,
  posthogOptions,
  providerScripts,
  readConsent,
  type AnalyticsConfig,
  type Consent,
  type SiteConfig,
} from './analytics';
import { mapCommerceEvent, type AnalyticsProviderId } from './commerce';

declare global {
  interface Window {
    dataLayer?: unknown[];
    gtag?: (...args: unknown[]) => void;
    plausible?: ((event: string, o?: { props?: Record<string, unknown>; revenue?: { currency: string; amount: number } }) => void) & { q?: unknown[] };
    loomwork?: { track: (event: string, props?: Record<string, unknown>) => void; cookieSettings: () => void; config?: SiteConfig };
  }
}

const tracker = createTracker();

/** Commerce events (view_item, add_to_cart, …) become each provider's ecommerce event; others pass through. */
function mapped(provider: AnalyticsProviderId, event: string, props: Record<string, unknown>) {
  return mapCommerceEvent(provider, event, props) ?? { name: event, props, revenue: undefined };
}

/** Send an event to every enabled provider (queued until they're set up). */
export const track = (event: string, props: Record<string, unknown> = {}) => tracker.track(event, props);

let started: Promise<SiteConfig | null> | null = null;

/** Fetch the public site config once per page. */
export function loadSiteConfig(endpoint = '/api/site-config'): Promise<SiteConfig | null> {
  started ??= fetch(endpoint, { headers: { Accept: 'application/json' } })
    .then((r) => (r.ok ? (r.json() as Promise<SiteConfig>) : null))
    .catch(() => null);
  return started;
}

function addScript(src: string, attrs: Record<string, string | boolean>) {
  if (document.querySelector(`script[src="${CSS.escape(src)}"]`)) return;
  const s = document.createElement('script');
  s.src = src;
  for (const [k, v] of Object.entries(attrs)) {
    if (v === true) s.setAttribute(k, '');
    else if (v !== false) s.setAttribute(k, v);
  }
  document.head.appendChild(s);
}

function gtag(...args: unknown[]) {
  window.dataLayer = window.dataLayer ?? [];
  // gtag.js reads the `arguments` object, not an array
  // eslint-disable-next-line prefer-rest-params
  (window.dataLayer as unknown[]).push(arguments);
  void args;
}

/** Call `fn` on every client-side navigation (history API) and back/forward. */
function onNavigate(fn: () => void) {
  for (const method of ['pushState', 'replaceState'] as const) {
    const original = history[method];
    history[method] = function (this: History, ...args: Parameters<History['pushState']>) {
      const before = location.href;
      const result = original.apply(this, args);
      if (location.href !== before) queueMicrotask(fn);
      return result;
    } as History['pushState'];
  }
  addEventListener('popstate', () => fn());
}

const loaded = new Set<string>();

function setUp(c: AnalyticsConfig, consent: Consent) {
  if (!loaded.has('consent-defaults')) {
    loaded.add('consent-defaults');
    for (const cmd of googleBootstrap(c, consent)) gtag(...cmd);
  }
  const allowed = new Set(allowedProviders(c, consent));

  if (c.posthog && allowed.has('posthog') && !loaded.has('posthog')) {
    loaded.add('posthog');
    const ph = c.posthog;
    // posthog-js is loaded only when POSTHOG_KEY is set; events tracked meanwhile are buffered
    const buffer: Array<[string, Record<string, unknown>]> = [];
    let capture: ((event: string, props: Record<string, unknown>) => void) | null = null;
    tracker.add('posthog', (event, props) => {
      const m = mapped('posthog', event, props);
      return capture ? capture(m.name, m.props) : buffer.length < 50 && buffer.push([m.name, m.props]);
    });
    void import('posthog-js')
      .then(({ default: posthog }) => {
        // cookieless mode: no cookies or browser storage, visitors counted by PostHog; page views include history navigations
        posthog.init(ph.key, posthogOptions(ph));
        if (c.site) posthog.register({ site: c.site });
        capture = (event, props) => void posthog.capture(event, props);
        for (const [e, p] of buffer.splice(0)) capture(e, p);
      })
      .catch(() => {});
  }

  if (c.plausible && allowed.has('plausible') && !loaded.has('plausible')) {
    loaded.add('plausible');
    window.plausible =
      window.plausible ??
      Object.assign((...a: unknown[]) => (window.plausible!.q = window.plausible!.q ?? []).push(a), { q: [] as unknown[] });
    tracker.add('plausible', (event, props) => {
      const m = mapped('plausible', event, props);
      window.plausible?.(m.name, { props: { ...m.props, ...(c.site && { site: c.site }) }, ...(m.revenue && { revenue: m.revenue }) });
    });
  }

  if (c.ga4 && allowed.has('ga4') && !loaded.has('ga4')) {
    loaded.add('ga4');
    window.gtag = gtag;
    gtag('js', new Date());
    gtag('config', c.ga4.measurementId, { ...(c.site && { site: c.site }) });
    tracker.add('ga4', (event, props) => {
      const m = mapped('ga4', event, props);
      gtag('event', m.name, { ...m.props, ...(c.site && { site: c.site }) });
    });
  }

  if (c.gtm && allowed.has('gtm') && !loaded.has('gtm')) {
    loaded.add('gtm');
    window.dataLayer = window.dataLayer ?? [];
    window.dataLayer.push({ 'gtm.start': Date.now(), event: 'gtm.js', ...(c.site && { site: c.site }) });
    tracker.add('gtm', (event, props) => {
      const m = mapped('gtm', event, props);
      if ('ecommerce' in m.props) window.dataLayer!.push({ ecommerce: null });
      window.dataLayer!.push({ event: m.name, ...m.props });
    });
    let last = location.href;
    onNavigate(() => {
      if (location.href === last) return;
      last = location.href;
      window.dataLayer!.push({ event: 'page_view', page_location: location.href, page_title: document.title });
    });
  }

  for (const s of providerScripts(c, consent)) addScript(s.src, s.attrs);
  tracker.ready();
}

// --- cookie banner -------------------------------------------------------------------

function saveConsent(value: 'granted' | 'denied') {
  document.cookie = consentCookie(value, location.protocol === 'https:');
}

function banner(c: AnalyticsConfig, onAnswer: (v: 'granted' | 'denied') => void): HTMLElement {
  document.querySelector('[data-lw-consent-banner]')?.remove();
  const el = document.createElement('section');
  el.className = 'consent-banner';
  el.setAttribute('data-lw-consent-banner', '');
  el.setAttribute('aria-label', 'Cookie consent');
  el.tabIndex = -1;
  const names = [c.ga4 && 'Google Analytics', c.gtm && 'Google Tag Manager'].filter(Boolean).join(' and ');
  el.innerHTML = `<div class="container consent-banner__inner"><p><strong>Cookies.</strong> May we use analytics cookies (${names}) to learn how this site is used? They stay off unless you accept. <a href="/privacy">Privacy</a></p><p class="consent-banner__actions"><button type="button" class="button button--primary" data-answer="granted">Accept</button> <button type="button" class="button button--secondary" data-answer="denied">Reject</button></p></div>`;
  el.addEventListener('click', (e) => {
    const answer = (e.target as HTMLElement).closest<HTMLElement>('[data-answer]')?.dataset.answer as 'granted' | 'denied' | undefined;
    if (!answer) return;
    saveConsent(answer);
    el.remove();
    onAnswer(answer);
  });
  document.body.appendChild(el);
  return el;
}

/**
 * Start analytics for this page. Safe to call more than once. Elements with `data-lw-cookie-settings` (the footer's
 * "Cookie settings" link) are shown when a banner is needed and reopen it.
 */
export async function startAnalytics(endpoint?: string): Promise<void> {
  if (window.loomwork) return;
  window.loomwork = { track, cookieSettings: () => {} };
  const config = await loadSiteConfig(endpoint);
  if (!config) {
    tracker.ready();
    return;
  }
  window.loomwork.config = config;
  const c = config.analytics;
  const consent = readConsent(document.cookie);
  if (needsConsent(c)) {
    const answer = (v: 'granted' | 'denied') => {
      if (v === 'granted') {
        gtag('consent', 'update', { ...CONSENT_GRANTED });
        setUp(c, 'granted');
      } else if (loaded.has('ga4') || loaded.has('gtm')) {
        // Withdrawn: stop Google tags from using storage, then reload so they're gone
        gtag('consent', 'update', { analytics_storage: 'denied', functionality_storage: 'denied' });
        location.reload();
      }
    };
    window.loomwork.cookieSettings = () => banner(c, answer).focus();
    for (const el of document.querySelectorAll<HTMLElement>('[data-lw-cookie-settings]')) {
      el.hidden = false;
      el.addEventListener('click', (e) => {
        e.preventDefault();
        window.loomwork!.cookieSettings();
      });
    }
    if (consent === null) banner(c, answer);
  }
  setUp(c, consent);
}
