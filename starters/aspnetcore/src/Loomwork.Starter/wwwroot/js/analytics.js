/* Loomwork starter: analytics.
 *
 * Loads only the providers configured on the server (the JSON block #loomwork-analytics, written by
 * Pages/Shared/_Analytics.cshtml from POSTHOG_KEY, GA4_MEASUREMENT_ID, GTM_CONTAINER_ID and PLAUSIBLE_DOMAIN).
 * Providers that set cookies (GA4, GTM) wait for consent, with Google Consent Mode v2 defaulting every storage
 * type to "denied". PostHog runs in its cookieless mode (cookieless_mode: 'always': no cookies or browser storage,
 * visitors counted on PostHog's servers); Plausible is cookieless by design.
 *
 * window.loomworkTrack(event, props) sends one event to every enabled provider; commerce events (from commerce.js)
 * are mapped to each provider's ecommerce events (see mapCommerce below). Elements with data-track="name"
 * are tracked when the page loads (data-track-form adds a "form" property), and the first interaction with a
 * form[data-form] sends "form_start".
 *
 * To add a provider: give it a class in Analytics/AnalyticsOptions.cs (its settings, CSP hosts and privacy text)
 * and a loader and a line in track() below.
 */
(function () {
  'use strict';

  var configEl = document.getElementById('loomwork-analytics');
  var cfg = {};
  try { cfg = configEl ? JSON.parse(configEl.textContent || '{}') : {}; } catch (e) { cfg = {}; }
  var providers = cfg.providers || {};
  var site = cfg.site || null;
  var CONSENT_COOKIE = 'loomwork_consent';

  function consent() {
    var m = document.cookie.match(new RegExp('(?:^|;\\s*)' + CONSENT_COOKIE + '=(accepted|rejected)'));
    return m ? m[1] : null;
  }

  function loadScript(src, attrs) {
    var s = document.createElement('script');
    s.async = true;
    s.src = src;
    if (attrs) Object.keys(attrs).forEach(function (k) { s.setAttribute(k, attrs[k]); });
    document.head.appendChild(s);
    return s;
  }

  function withSite(props) {
    var out = {};
    if (site) out.site = site;
    if (props) Object.keys(props).forEach(function (k) { out[k] = props[k]; });
    return out;
  }

  // ---------------------------------------------------------------- Google (GA4, GTM): consent first
  var google = !!(providers.ga4 || providers.gtm);
  window.dataLayer = window.dataLayer || [];
  function gtag() { window.dataLayer.push(arguments); }
  var googleLoaded = false;

  if (google) {
    window.gtag = window.gtag || gtag;
    // Consent Mode v2: nothing may be stored until the visitor accepts.
    gtag('consent', 'default', {
      ad_storage: 'denied',
      ad_user_data: 'denied',
      ad_personalization: 'denied',
      analytics_storage: 'denied',
      functionality_storage: 'denied',
      personalization_storage: 'denied',
      security_storage: 'denied',
      wait_for_update: 500
    });
  }

  function loadGoogle() {
    if (!google || googleLoaded) return;
    googleLoaded = true;
    // Analytics only: advertising storage stays denied.
    gtag('consent', 'update', { analytics_storage: 'granted', functionality_storage: 'granted' });
    if (providers.ga4) {
      loadScript('https://www.googletagmanager.com/gtag/js?id=' + encodeURIComponent(providers.ga4.id));
      gtag('js', new Date());
      gtag('config', providers.ga4.id, site ? { site: site } : {});
    }
    if (providers.gtm) {
      window.dataLayer.push({ 'gtm.start': new Date().getTime(), event: 'gtm.js', site: site });
      loadScript('https://www.googletagmanager.com/gtm.js?id=' + encodeURIComponent(providers.gtm.id));
    }
  }

  if (consent() === 'accepted') loadGoogle();

  // ---------------------------------------------------------------- PostHog (cookieless)
  if (providers.posthog) {
    /* The official PostHog loader snippet: it loads array.js from the PostHog assets host. */
    !function(t,e){var o,n,p,r;e.__SV||(window.posthog=e,e._i=[],e.init=function(i,s,a){function g(t,e){var o=e.split(".");2==o.length&&(t=t[o[0]],e=o[1]),t[e]=function(){t.push([e].concat(Array.prototype.slice.call(arguments,0)))}}(p=t.createElement("script")).type="text/javascript",p.crossOrigin="anonymous",p.async=!0,p.src=s.api_host.replace(".i.posthog.com","-assets.i.posthog.com")+"/static/array.js",(r=t.getElementsByTagName("script")[0]).parentNode.insertBefore(p,r);var u=e;for(void 0!==a?u=e[a]=[]:a="posthog",u.people=u.people||[],u.toString=function(t){var e="posthog";return"posthog"!==a&&(e+="."+a),t||(e+=" (stub)"),e},u.people.toString=function(){return u.toString(1)+".people (stub)"},o="init capture register register_once register_for_session unregister unregister_for_session getFeatureFlag getFeatureFlagPayload isFeatureEnabled reloadFeatureFlags updateEarlyAccessFeatureEnrollment getEarlyAccessFeatures on onFeatureFlags onSessionId getSurveys getActiveMatchingSurveys renderSurvey canRenderSurvey getNextSurveyStep identify setPersonProperties group resetGroups setPersonPropertiesForFlags resetPersonPropertiesForFlags setGroupPropertiesForFlags resetGroupPropertiesForFlags reset get_distinct_id getGroups get_session_id get_session_replay_url alias set_config startSessionRecording stopSessionRecording sessionRecordingStarted captureException loadToolbar get_property getSessionProperty createPersonProfile opt_in_capturing opt_out_capturing has_opted_in_capturing has_opted_out_capturing clear_opt_in_out_capturing debug".split(" "),n=0;n<o.length;n++)g(u,o[n]);e._i.push([i,s,a])},e.__SV=1)}(document,window.posthog||[]);
    window.posthog.init(providers.posthog.key, {
      api_host: providers.posthog.host,
      cookieless_mode: 'always',
      persistence: 'memory', // a second guard: cookieless mode already turns persistence off
      person_profiles: 'identified_only',
      capture_pageview: true,
      disable_session_recording: true,
      autocapture: false
    });
    if (site) window.posthog.register({ site: site });
  }

  // ---------------------------------------------------------------- Plausible (cookieless)
  if (providers.plausible) {
    window.plausible = window.plausible || function () { (window.plausible.q = window.plausible.q || []).push(arguments); };
    loadScript(providers.plausible.src, { 'data-domain': providers.plausible.domain });
  }

  // ---------------------------------------------------------------- commerce events (spec 057)
  // wwwroot/js/commerce.js tracks view_item, add_to_cart, remove_from_cart, view_cart, begin_checkout and purchase as
  // track(event, { ecommerce: { currency, value, items: [{ sku, name, variant, category, price, quantity }],
  // transaction_id?, provider? } }) with money in minor units. Each provider gets its own shape: GA4 ecommerce
  // events and parameters (major units), the same under `ecommerce` for Google Tag Manager, PostHog's ecommerce
  // event names with a `products` list, and Plausible flat props plus revenue on purchases.
  var COMMERCE_EVENTS = ['view_item', 'add_to_cart', 'remove_from_cart', 'view_cart', 'begin_checkout', 'purchase'];
  var POSTHOG_NAMES = {
    view_item: 'Product Viewed', add_to_cart: 'Product Added', remove_from_cart: 'Product Removed',
    view_cart: 'Cart Viewed', begin_checkout: 'Checkout Started', purchase: 'Order Completed'
  };
  var PLAUSIBLE_NAMES = {
    view_item: 'View Item', add_to_cart: 'Add to Cart', remove_from_cart: 'Remove from Cart',
    view_cart: 'View Cart', begin_checkout: 'Begin Checkout', purchase: 'Purchase'
  };

  function currencyDigits(currency) {
    try { return new Intl.NumberFormat('en', { style: 'currency', currency: currency }).resolvedOptions().maximumFractionDigits; }
    catch (e) { return 2; }
  }
  function major(minor, currency) { return Math.round(minor) / Math.pow(10, currencyDigits(currency)); }

  function ga4Ecommerce(d) {
    var out = { currency: d.currency, value: major(d.value, d.currency) };
    if (d.transaction_id) out.transaction_id = d.transaction_id;
    if (d.provider) out.payment_type = d.provider;
    out.items = d.items.map(function (i) {
      var item = { item_id: i.sku, item_name: i.name };
      if (i.variant) item.item_variant = i.variant;
      if (i.category) item.item_category = i.category;
      item.price = major(i.price, d.currency);
      item.quantity = i.quantity;
      return item;
    });
    return out;
  }

  /** { name, props, revenue? } for a commerce event, or null for any other event (sent unchanged). */
  function mapCommerce(provider, event, props) {
    if (COMMERCE_EVENTS.indexOf(event) < 0) return null;
    var d = props && props.ecommerce;
    if (!d || typeof d !== 'object' || !Array.isArray(d.items)) return null;
    var rest = {};
    Object.keys(props).forEach(function (k) { if (k !== 'ecommerce') rest[k] = props[k]; });
    var value = major(d.value, d.currency);
    if (provider === 'ga4') return { name: event, props: Object.assign(rest, ga4Ecommerce(d)) };
    if (provider === 'gtm') return { name: event, props: Object.assign(rest, { ecommerce: ga4Ecommerce(d) }) };
    if (provider === 'posthog') {
      var ph = Object.assign(rest, { currency: d.currency, value: value });
      if (event === 'purchase') {
        ph.revenue = value;
        if (d.transaction_id) ph.order_id = d.transaction_id;
      }
      if (d.provider) ph.payment_provider = d.provider;
      ph.products = d.items.map(function (i) {
        return { sku: i.sku, name: i.name, variant: i.variant || undefined, category: i.category || undefined, price: major(i.price, d.currency), quantity: i.quantity };
      });
      return { name: POSTHOG_NAMES[event], props: ph };
    }
    if (provider === 'plausible') {
      var pl = Object.assign(rest, { currency: d.currency, items: d.items.reduce(function (n, i) { return n + i.quantity; }, 0) });
      if (d.items.length === 1) { pl.sku = d.items[0].sku; pl.product = d.items[0].name; }
      if (d.provider) pl.provider = d.provider;
      var mapped = { name: PLAUSIBLE_NAMES[event], props: pl };
      if (event === 'purchase') mapped.revenue = { currency: d.currency, amount: value };
      return mapped;
    }
    return null;
  }

  function mapped(provider, event, props) {
    return mapCommerce(provider, event, props) || { name: event, props: props };
  }

  // ---------------------------------------------------------------- track()
  window.loomworkTrack = function (event, props) {
    var data = withSite(props);
    if (providers.posthog && window.posthog) {
      var ph = mapped('posthog', event, data);
      window.posthog.capture(ph.name, ph.props);
    }
    if (googleLoaded && providers.ga4) {
      var ga = mapped('ga4', event, data);
      gtag('event', ga.name, ga.props);
    }
    if (googleLoaded && providers.gtm) {
      var gt = mapped('gtm', event, data);
      // Clear the previous ecommerce object first, as Google recommends.
      if ('ecommerce' in gt.props) window.dataLayer.push({ ecommerce: null });
      window.dataLayer.push(Object.assign({ event: gt.name }, gt.props));
    }
    if (providers.plausible && window.plausible) {
      var pl = mapped('plausible', event, data);
      window.plausible(pl.name, pl.revenue ? { props: pl.props, revenue: pl.revenue } : { props: pl.props });
    }
  };

  function ready(fn) {
    if (document.readyState !== 'loading') fn(); else document.addEventListener('DOMContentLoaded', fn);
  }

  ready(function () {
    // Page-level events rendered by the server (form views, completed submissions).
    document.querySelectorAll('[data-track]').forEach(function (el) {
      var props = {};
      if (el.getAttribute('data-track-form')) props.form = el.getAttribute('data-track-form');
      window.loomworkTrack(el.getAttribute('data-track'), props);
    });

    // form_start: the first time someone interacts with a form on this page.
    document.querySelectorAll('form[data-form]').forEach(function (form) {
      var started = false;
      form.addEventListener('focusin', function () {
        if (started) return;
        started = true;
        window.loomworkTrack('form_start', { form: form.getAttribute('data-form') });
      });
    });

    // Cookie banner: answer without leaving the page; "Cookie settings" reopens it.
    var banner = document.querySelector('[data-consent-banner]');
    document.querySelectorAll('form[data-consent-form]').forEach(function (form) {
      form.addEventListener('submit', function (ev) {
        var choice = ev.submitter && ev.submitter.value === 'accept' ? 'accept' : 'reject';
        ev.preventDefault();
        var body = new URLSearchParams();
        body.set('choice', choice);
        fetch(form.action, {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
          body: body.toString(),
          credentials: 'same-origin'
        }).then(function (res) {
          if (!res.ok) throw new Error('consent ' + res.status);
          if (banner) banner.hidden = true;
          if (choice === 'accept') loadGoogle();
          // Withdrawing consent: reload so nothing that was loaded keeps running.
          else if (googleLoaded) window.location.reload();
        }).catch(function () {
          var input = document.createElement('input');
          input.type = 'hidden';
          input.name = 'choice';
          input.value = choice;
          form.appendChild(input);
          form.submit();
        });
      });
    });
    document.querySelectorAll('[data-cookie-settings]').forEach(function (link) {
      link.addEventListener('click', function (ev) {
        if (!banner) return;
        ev.preventDefault();
        banner.hidden = false;
        var first = banner.querySelector('button');
        if (first) first.focus();
      });
    });
  });
})();
