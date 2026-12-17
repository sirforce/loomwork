/**
 * Analytics in the browser: loads the providers analytics.ts enables, applies the visitor's consent and
 * exposes one `track(event, props)` for the whole site. Import only from browser code (onMount / client
 * plugins); it touches `window` and `document`.
 */
import {
  CONSENT_COOKIE,
  analyticsHead,
  consentCookie,
  consentState,
  createTracker,
  needsConsent,
  pageView,
  posthogOptions,
  readConsent,
  sinksFor,
  type AnalyticsConfig,
  type Consent,
  type ConsentCategory,
  type HeadScript,
  type Props,
} from './analytics';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyWin = any;

let config: AnalyticsConfig = {};
let posthog: { capture: (e: string, p?: object) => void } | undefined;
let tracker: ReturnType<typeof createTracker> = () => {};
let installed = false;

/** Send an event to every enabled provider. A no-op until installAnalytics() runs, or with none enabled. */
export function track(event: string, props: Props = {}): void {
  tracker(event, props);
}

function inject(s: HeadScript) {
  if (document.getElementById(s.id)) return;
  const el = document.createElement('script');
  el.id = s.id;
  if (s.src) el.src = s.src;
  for (const [k, v] of Object.entries(s.attrs ?? {})) el.setAttribute(k, v);
  if (s.inline) el.text = s.inline;
  document.head.appendChild(el);
}

export function currentConsent(category: ConsentCategory = 'analytics'): Consent {
  return readConsent(document.cookie, category);
}

/**
 * Record the visitor's choice for a category. Analytics: update Consent Mode and load GA4/GTM when granted.
 * Every change is announced as an `lw:consent` event ({ category, choice }), so embeds can load or unload.
 */
export function setConsent(choice: 'granted' | 'denied', category: ConsentCategory = 'analytics'): void {
  document.cookie = consentCookie(choice, location.protocol === 'https:', category);
  window.dispatchEvent(new CustomEvent('lw:consent', { detail: { category, choice } }));
  if (category !== 'analytics') return;
  const w = window as AnyWin;
  if (!needsConsent(config)) return;
  w.gtag?.('consent', 'update', consentState(choice === 'granted'));
  if (choice === 'granted') {
    for (const s of analyticsHead(config, 'granted').scripts) inject(s);
    // GTM fires its own page view (gtm.js) when it loads; GA4 needs one sent.
    pageView({ ...config, gtm: undefined }, w, location.href, document.title);
  }
}

export async function installAnalytics(cfg: AnalyticsConfig): Promise<void> {
  if (installed) return;
  installed = true;
  config = cfg;
  const w = window as AnyWin;
  // The server rendered the head scripts for the consent it saw; add anything still missing.
  for (const s of analyticsHead(cfg, currentConsent()).scripts) inject(s);
  const ph = posthogOptions(cfg);
  if (ph) {
    try {
      const { default: client } = await import('posthog-js');
      client.init(ph.key, ph.options);
      if (Object.keys(ph.superProperties).length) client.register(ph.superProperties);
      posthog = client;
    } catch {
      /* blocked by the browser or an extension: carry on without it */
    }
  }
  tracker = createTracker(sinksFor(cfg, w, posthog), cfg.site);
  if (currentConsent() === 'granted') pageView({ ...cfg, gtm: undefined }, w, location.href, document.title);
}

/** Call after each client-side navigation (GA4 and GTM; PostHog and Plausible follow history themselves). */
export function trackPageView(): void {
  if (!installed) return;
  if (needsConsent(config) && currentConsent() !== 'granted') return;
  pageView(config, window as AnyWin, location.href, document.title);
}

export { CONSENT_COOKIE };
