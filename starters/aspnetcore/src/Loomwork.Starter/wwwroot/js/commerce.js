/* Loomwork starter: the shop in the browser (spec 057).
 *
 * Loaded only when the CMS has a commerce catalog (Pages/Shared/_Layout.cshtml). Plain JavaScript, no build step.
 *
 * - The cart lives in localStorage ("loomwork_cart", strictly functional; see /privacy). Nothing is sent anywhere
 *   except to this site's own /api/commerce/* routes, which hold the API key and talk to the CMS.
 * - Cart badges: every [data-lw-cart-count] shows the number of items.
 * - Product page ([data-lw-product]): variant picker, gallery thumbnails, add to cart.
 * - Cart page ([data-lw-cart]): quotes the cart on every change (prices always come from the CMS), shows problems,
 *   the demo/test-mode notice and one checkout button per provider the CMS enables. Stripe and Shopify redirect;
 *   PayPal's JS SDK and Amazon Pay's checkout.js are loaded only after the visitor picks them.
 * - Thanks page ([data-lw-thanks]): polls the order status; when paid, empties the cart and tracks "purchase".
 *
 * Analytics: window.loomworkTrack(event, { ecommerce }) (wwwroot/js/analytics.js maps it for each provider) with
 * view_item, add_to_cart, remove_from_cart, view_cart, begin_checkout and purchase. Money is in minor units here;
 * analytics.js converts to major units.
 *
 * Mirrors starters/nextjs/src/lib/loomwork/commerce-dom.ts and commerce-html.ts (same markup and class names).
 */
(function () {
  'use strict';

  var CART_KEY = 'loomwork_cart';
  var CHECKOUT_KEY = 'loomwork_checkout';
  var CART_EVENT = 'loomwork:cart';
  var ENDPOINT = '/api/commerce';
  var SHOP_PATH = '/shop';
  var CART_PATH = '/shop/cart';
  var THANKS_PATH = '/shop/thanks';
  var MAX_QUANTITY = 99;
  var MAX_LINES = 50;
  var SKU = /^[A-Za-z0-9][A-Za-z0-9._:/-]{0,79}$/;
  var PROVIDERS = ['stripe', 'paypal', 'shopify', 'amazon_pay'];

  var PROVIDER_LABELS = { stripe: 'Pay by card (Stripe)', paypal: 'PayPal', shopify: 'Check out with Shopify', amazon_pay: 'Amazon Pay' };
  var DEMO_STORE_NOTICE = 'Demo store: nothing here is real or for sale. Checkout runs in the payment providers’ test mode, so no real payment is possible.';
  var TEST_INSTRUCTIONS = {
    stripe: 'Stripe: use the test card 4242 4242 4242 4242, any future expiry date and any CVC.',
    paypal: 'PayPal: sign in with a PayPal sandbox buyer account (from the PayPal developer dashboard).',
    shopify: 'Shopify: the store is a development store with test payments; use Shopify’s test card (Bogus Gateway: card number 1).',
    amazon_pay: 'Amazon Pay: sign in with an Amazon Pay sandbox buyer account (from Seller Central’s Integration Central).'
  };
  var LIVE_IN_DEMO_NOTICE = 'Checkout is switched off: this demo store’s payment providers are not in test mode, and a demo must never take real payments.';

  var locale = document.documentElement.lang || 'en';

  // ---------------------------------------------------------------- helpers

  var ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  function esc(v) { return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) { return ESC[c]; }); }
  function slugId(s) { return String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'x'; }
  function img(url, alt) { return url ? '<img src="' + esc(url) + '" alt="' + esc(alt) + '" loading="lazy" decoding="async">' : ''; }

  var digitsCache = {};
  function currencyDigits(currency) {
    var code = String(currency || 'USD').toUpperCase();
    if (!(code in digitsCache)) {
      try { digitsCache[code] = new Intl.NumberFormat('en', { style: 'currency', currency: code }).resolvedOptions().maximumFractionDigits; }
      catch (e) { digitsCache[code] = 2; }
    }
    return digitsCache[code];
  }
  function toMajor(minor, currency) { return minor / Math.pow(10, currencyDigits(currency)); }
  function formatMoney(minor, currency) {
    var code = String(currency || 'USD').toUpperCase();
    try { return new Intl.NumberFormat(locale, { style: 'currency', currency: code }).format(toMajor(minor, code)); }
    catch (e) { return toMajor(minor, code).toFixed(currencyDigits(code)) + ' ' + code; }
  }

  function track(event, ecommerce) {
    try { if (typeof window.loomworkTrack === 'function') window.loomworkTrack(event, { ecommerce: ecommerce }); }
    catch (e) { /* analytics never breaks the shop */ }
  }
  function ecommerceData(currency, items, extra) {
    var d = { currency: String(currency || 'USD').toUpperCase(), value: items.reduce(function (n, i) { return n + i.price * i.quantity; }, 0), items: items };
    if (extra) Object.keys(extra).forEach(function (k) { d[k] = extra[k]; });
    return d;
  }
  function itemFromVariant(p, v, qty) {
    return { sku: v.sku, name: p.title, variant: v.title, category: p.category ? p.category.title : null, price: v.price, quantity: qty || 1 };
  }
  function itemFromLine(l, qty) {
    return { sku: l.sku, name: l.title, variant: l.variant_title || null, price: l.unit_price, quantity: qty == null ? l.quantity : qty };
  }
  function ecommerceFromQuote(q, extra) {
    return ecommerceData(q.currency || 'USD', q.lines.map(function (l) { return itemFromLine(l); }), extra);
  }

  // ---------------------------------------------------------------- the cart store

  function clampQty(n) { n = Math.floor(Number(n)); return isFinite(n) ? Math.max(0, Math.min(MAX_QUANTITY, n)) : 0; }

  /** The cart after an action ({type: add|set|remove|clear, sku, quantity}). Bad input is ignored. */
  function reduce(cart, a) {
    var lines = cart.lines;
    switch (a.type) {
      case 'clear': return { lines: [] };
      case 'remove': return { lines: lines.filter(function (l) { return l.sku !== a.sku; }) };
      case 'add': {
        if (!SKU.test(a.sku)) return cart;
        var qty = clampQty(a.quantity == null ? 1 : a.quantity);
        if (!qty) return cart;
        if (lines.some(function (l) { return l.sku === a.sku; })) {
          return { lines: lines.map(function (l) { return l.sku === a.sku ? { sku: l.sku, quantity: clampQty(l.quantity + qty) } : l; }) };
        }
        if (lines.length >= MAX_LINES) return cart;
        return { lines: lines.concat([{ sku: a.sku, quantity: qty }]) };
      }
      case 'set': {
        var q = clampQty(a.quantity);
        if (!q) return { lines: lines.filter(function (l) { return l.sku !== a.sku; }) };
        if (!lines.some(function (l) { return l.sku === a.sku; })) return reduce(cart, { type: 'add', sku: a.sku, quantity: q });
        return { lines: lines.map(function (l) { return l.sku === a.sku ? { sku: l.sku, quantity: q } : l; }) };
      }
      default: return cart;
    }
  }

  function storage() { try { return window.localStorage; } catch (e) { return null; } }
  var memory = { lines: [] };

  function parseCart(raw) {
    if (!raw) return { lines: [] };
    try {
      var data = JSON.parse(raw);
      var cart = { lines: [] };
      (Array.isArray(data && data.lines) ? data.lines : []).forEach(function (l) {
        if (l && typeof l.sku === 'string' && typeof l.quantity === 'number') cart = reduce(cart, { type: 'add', sku: l.sku, quantity: l.quantity });
      });
      return cart;
    } catch (e) { return { lines: [] }; }
  }

  var store = {
    get: function () { var s = storage(); return s ? parseCart(s.getItem(CART_KEY)) : memory; },
    dispatch: function (action) {
      var next = reduce(store.get(), action);
      var s = storage();
      try {
        if (!s) memory = next;
        else if (next.lines.length) s.setItem(CART_KEY, JSON.stringify({ v: 1, lines: next.lines }));
        else s.removeItem(CART_KEY);
      } catch (e) { memory = next; }
      window.dispatchEvent(new CustomEvent(CART_EVENT, { detail: next }));
      return next;
    },
    subscribe: function (fn) {
      window.addEventListener(CART_EVENT, function () { fn(store.get()); });
      window.addEventListener('storage', function (e) { if (e.key === CART_KEY || e.key === null) fn(store.get()); });
    }
  };

  function count(cart) { return cart.lines.reduce(function (n, l) { return n + l.quantity; }, 0); }

  // ---------------------------------------------------------------- cart badges

  function paintBadges(cart) {
    var n = count(cart);
    document.querySelectorAll('[data-lw-cart-count]').forEach(function (el) {
      el.textContent = n ? String(n) : '';
      el.hidden = !n;
      el.setAttribute('aria-label', n + ' item' + (n === 1 ? '' : 's') + ' in cart');
    });
  }

  // ---------------------------------------------------------------- variant picker

  function keys(o) { return Object.keys(o || {}); }
  function findVariant(variants, sel) {
    for (var i = 0; i < variants.length; i++) {
      var opts = variants[i].options || {};
      var names = keys(opts).concat(keys(sel));
      if (names.every(function (n) { return opts[n] === sel[n]; })) return variants[i];
    }
    return null;
  }
  function initialSelection(variants, sku) {
    var v = (sku && variants.filter(function (x) { return x.sku === sku; })[0]) || variants.filter(function (x) { return x.in_stock; })[0] || variants[0];
    return v ? Object.assign({}, v.options || {}) : {};
  }
  function selectOption(variants, sel, name, value) {
    var next = Object.assign({}, sel); next[name] = value;
    if (findVariant(variants, next)) return next;
    var candidates = variants.filter(function (v) { return (v.options || {})[name] === value; });
    if (!candidates.length) return next;
    function score(v) {
      return keys(sel).filter(function (k) { return k !== name && (v.options || {})[k] === sel[k]; }).length * 2 + (v.in_stock ? 1 : 0);
    }
    var best = candidates.reduce(function (a, b) { return score(b) > score(a) ? b : a; });
    return Object.assign({}, best.options);
  }
  function optionState(variants, sel, name, value) {
    var s = Object.assign({}, sel); s[name] = value;
    var v = findVariant(variants, s);
    return !v ? 'unavailable' : v.in_stock ? 'available' : 'sold_out';
  }
  function availabilityLabel(v) {
    if (!v) return 'Unavailable';
    if (!v.in_stock) return 'Sold out';
    if (typeof v.stock === 'number' && v.stock > 0 && v.stock <= 5) return 'Only ' + v.stock + ' left';
    return 'In stock';
  }
  function maxQuantity(v) {
    if (!v || !v.in_stock) return 0;
    return typeof v.stock === 'number' ? Math.max(0, Math.min(MAX_QUANTITY, v.stock)) : MAX_QUANTITY;
  }
  function imageUrl(i) { return typeof i === 'string' ? i || null : (i && i.url) || null; }

  /** Show an image in the product gallery; its lightbox link (lightbox.js) follows. */
  function showMain(main, url) {
    main.src = url;
    var link = main.closest('a[data-lightbox]');
    if (link) link.setAttribute('href', url);
  }

  function mountProduct(root) {
    var dataEl = root.querySelector('[data-lw-product-data]');
    if (!dataEl) return;
    var product;
    try { product = JSON.parse(dataEl.textContent || '{}'); } catch (e) { return; }
    var variants = product.variants || [];
    var sel = initialSelection(variants, new URLSearchParams(location.search).get('sku'));
    function $(s) { return root.querySelector(s); }

    function paint() {
      var v = findVariant(variants, sel);
      root.querySelectorAll('[data-lw-option]').forEach(function (fs) {
        var name = fs.getAttribute('data-lw-option');
        fs.querySelectorAll('input[type=radio]').forEach(function (input) {
          input.checked = sel[name] === input.value;
          var label = input.closest('[data-state]');
          if (label) label.setAttribute('data-state', optionState(variants, sel, name, input.value));
        });
      });
      var price = $('[data-lw-price]');
      if (price) price.textContent = v ? formatMoney(v.price, v.currency) : '';
      var compare = $('[data-lw-compare]');
      if (compare) {
        var show = !!(v && v.compare_at_price && v.compare_at_price > v.price);
        compare.hidden = !show;
        compare.textContent = show ? formatMoney(v.compare_at_price, v.currency) : '';
      }
      var avail = $('[data-lw-availability]');
      if (avail) avail.textContent = availabilityLabel(v);
      var max = maxQuantity(v);
      var qty = $('[data-lw-quantity]');
      if (qty) {
        qty.max = String(Math.max(1, max));
        if (Number(qty.value) > max && max > 0) qty.value = String(max);
      }
      var add = $('[data-lw-add]');
      if (add) add.disabled = !max;
      var skuInput = $('[data-lw-sku]');
      if (skuInput) skuInput.value = v ? v.sku : '';
      var image = v && imageUrl(v.image);
      var main = $('[data-lw-main-image]');
      if (image && main) showMain(main, image);
      if (v) {
        var url = new URL(location.href);
        url.searchParams.set('sku', v.sku);
        history.replaceState(history.state, '', url);
      }
    }

    root.addEventListener('change', function (e) {
      var input = e.target;
      var fs = input.closest && input.closest('[data-lw-option]');
      if (!fs || input.type !== 'radio') return;
      sel = selectOption(variants, sel, fs.getAttribute('data-lw-option'), input.value);
      paint();
    });
    root.addEventListener('click', function (e) {
      var thumb = e.target.closest && e.target.closest('[data-lw-thumb]');
      var main = $('[data-lw-main-image]');
      if (thumb && main) showMain(main, thumb.getAttribute('data-lw-thumb'));
    });
    var form = $('[data-lw-add-to-cart]');
    if (form) form.addEventListener('submit', function (e) {
      e.preventDefault();
      var v = findVariant(variants, sel);
      if (!v || !maxQuantity(v)) return;
      var input = $('[data-lw-quantity]');
      var qty = Math.max(1, Math.min(maxQuantity(v), Math.floor(Number(input ? input.value : 1)) || 1));
      store.dispatch({ type: 'add', sku: v.sku, quantity: qty });
      track('add_to_cart', ecommerceData(v.currency, [itemFromVariant(product, v, qty)]));
      var status = $('[data-lw-status]');
      if (status) status.innerHTML = 'Added to your cart. <a href="' + CART_PATH + '">View cart</a>';
    });
    paint();
    var first = findVariant(variants, sel);
    if (first) track('view_item', ecommerceData(first.currency, [itemFromVariant(product, first)]));
  }

  // ---------------------------------------------------------------- talking to the site's routes

  function post(path, body) {
    return fetch(ENDPOINT + '/' + path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(body),
      credentials: 'same-origin'
    }).then(function (res) {
      return res.json().catch(function () { return {}; }).then(function (b) { return { status: res.status, body: b || {} }; });
    }).catch(function () {
      return { status: 0, body: { ok: false, code: 'NETWORK', message: 'You appear to be offline. Please check your connection and try again.' } };
    });
  }

  function loadScript(src) {
    var existing = Array.prototype.filter.call(document.scripts, function (s) { return s.src === src; })[0];
    if (existing && existing.getAttribute('data-loaded') === 'true') return Promise.resolve();
    return new Promise(function (resolve, reject) {
      var s = existing || document.createElement('script');
      s.addEventListener('load', function () { s.setAttribute('data-loaded', 'true'); resolve(); });
      s.addEventListener('error', function () { reject(new Error('Could not load ' + src)); });
      if (!existing) { s.src = src; s.async = true; document.head.appendChild(s); }
    });
  }

  function paypalSdkUrl(clientId, currency) {
    var q = new URLSearchParams({ 'client-id': clientId, currency: String(currency).toUpperCase(), intent: 'capture', components: 'buttons' });
    return 'https://www.paypal.com/sdk/js?' + q.toString();
  }
  function amazonPayScriptUrl(currency) {
    var c = String(currency).toUpperCase();
    var region = c === 'JPY' ? 'fe' : ['EUR', 'GBP', 'DKK', 'SEK', 'NOK', 'CHF'].indexOf(c) >= 0 ? 'eu' : 'na';
    return 'https://static-' + region + '.payments-amazon.com/checkout.js';
  }
  function amazonPayButtonOptions(a, q) {
    var currency = String(q.currency || 'USD').toUpperCase();
    return {
      merchantId: a.merchant_id,
      publicKeyId: a.public_key_id,
      ledgerCurrency: currency,
      checkoutLanguage: 'en_US',
      productType: 'PayAndShip',
      placement: 'Cart',
      buttonColor: 'Gold',
      sandbox: a.sandbox,
      estimatedOrderAmount: { amount: toMajor(q.subtotal, currency).toFixed(currencyDigits(currency)), currencyCode: currency },
      createCheckoutSessionConfig: { payloadJSON: a.payload, signature: a.signature, publicKeyId: a.public_key_id }
    };
  }
  function thanksHref(orderId, token) {
    return THANKS_PATH + '?order=' + encodeURIComponent(orderId) + '&token=' + encodeURIComponent(token);
  }

  // ---------------------------------------------------------------- quote, problems and the demo rule

  function normalizeQuote(raw) {
    var q = raw || {};
    return {
      currency: typeof q.currency === 'string' ? q.currency : null,
      subtotal: typeof q.subtotal === 'number' ? q.subtotal : 0,
      lines: Array.isArray(q.lines) ? q.lines : [],
      problems: Array.isArray(q.problems) ? q.problems : [],
      providers: Array.isArray(q.providers) ? q.providers.filter(function (p) { return PROVIDERS.indexOf(p) >= 0; }) : [],
      test_mode: q.test_mode === true
    };
  }

  function problemMessage(p) {
    switch (p.code) {
      case 'UNKNOWN_SKU': return 'This item is no longer available. Please remove it.';
      case 'ARCHIVED': return 'This product is no longer sold. Please remove it.';
      case 'OUT_OF_STOCK':
        return typeof p.available === 'number' && p.available > 0
          ? 'Only ' + p.available + ' left. Lower the quantity to ' + p.available + ' to continue.'
          : 'Out of stock. Please remove it to continue.';
      case 'QUANTITY':
        return typeof p.available === 'number' && p.available > 0 ? 'You can buy up to ' + p.available + ' of this item.' : p.message || 'Please change the quantity of this item.';
      case 'MIXED_CURRENCY': return 'Your cart has items priced in different currencies. Please check out items in one currency at a time.';
      default: return p.message || 'Please check this item.';
    }
  }

  /** Same rule as ShopRules.CheckoutView on the server: on a demo, buttons only in test mode. */
  function checkoutView(q, demo) {
    var testMode = !!(q && q.test_mode);
    var providers = (q && q.providers) || [];
    var instructions = testMode ? providers.map(function (p) { return TEST_INSTRUCTIONS[p]; }) : [];
    if (demo && !testMode) return { demoNotice: true, instructions: [], providers: [], blocked: LIVE_IN_DEMO_NOTICE, testMode: testMode };
    if (!q || !q.lines.length || q.problems.length) return { demoNotice: demo, instructions: instructions, providers: [], blocked: null, testMode: testMode };
    if (!providers.length) return { demoNotice: demo, instructions: instructions, providers: [], blocked: 'Checkout is not available right now.', testMode: testMode };
    return { demoNotice: demo, instructions: instructions, providers: providers, blocked: null, testMode: testMode };
  }

  function removeButton(sku) { return ' <button type="button" class="link-button" data-lw-remove="' + esc(sku) + '">Remove</button>'; }

  /** The cart page body (same markup as the JavaScript starters' cartHtml). */
  function cartHtml(s) {
    var head = '<h1>Your cart</h1>';
    var message = s.message ? '<p class="form-error cart__message" role="alert">' + esc(s.message) + '</p>' : '';
    if (s.status === 'loading' && !s.quote) return head + '<p class="muted" role="status">Loading your cart…</p>';
    var q = s.quote;
    if (!q || !q.lines.length) {
      var leftovers = q && q.problems.length
        ? '<ul class="cart__problems">' + q.problems.map(function (p) { return '<li>' + esc(p.sku) + ': ' + esc(problemMessage(p)) + removeButton(p.sku) + '</li>'; }).join('') + '</ul>'
        : '';
      return head + message + leftovers + '<p>Your cart is empty.</p><p><a class="button button--primary" href="' + SHOP_PATH + '">Continue shopping</a></p>';
    }
    var currency = q.currency || 'USD';
    var lines = q.lines.map(function (l) {
      var issues = q.problems.filter(function (p) { return p.sku === l.sku; }).map(problemMessage);
      var name = l.product_slug ? '<a href="' + esc(SHOP_PATH + '/' + encodeURIComponent(l.product_slug)) + '">' + esc(l.title) + '</a>' : esc(l.title);
      var id = 'qty-' + slugId(l.sku);
      return '<li class="cart-line" data-sku="' + esc(l.sku) + '"><span class="cart-line__media">' + img(l.image || null, '') + '</span>' +
        '<div class="cart-line__info"><p class="cart-line__title">' + name + '</p>' +
        (l.variant_title ? '<p class="muted">' + esc(l.variant_title) + '</p>' : '') +
        '<p class="muted">' + esc(formatMoney(l.unit_price, currency)) + ' each</p>' +
        issues.map(function (m) { return '<p class="form-error" role="alert">' + esc(m) + '</p>'; }).join('') + '</div>' +
        '<div class="cart-line__qty"><button type="button" class="button button--secondary" data-lw-dec="' + esc(l.sku) + '" aria-label="One fewer ' + esc(l.title) + '">−</button>' +
        '<label class="visually-hidden" for="' + esc(id) + '">Quantity of ' + esc(l.title) + '</label>' +
        '<input id="' + esc(id) + '" type="number" inputmode="numeric" min="0" max="99" value="' + l.quantity + '" data-lw-qty="' + esc(l.sku) + '">' +
        '<button type="button" class="button button--secondary" data-lw-inc="' + esc(l.sku) + '" aria-label="One more ' + esc(l.title) + '">+</button></div>' +
        '<p class="cart-line__total">' + esc(formatMoney(l.total, currency)) + '</p>' + removeButton(l.sku).trim() + '</li>';
    }).join('');
    var orphan = q.problems.filter(function (p) { return !q.lines.some(function (l) { return l.sku === p.sku; }); });
    var orphanHtml = orphan.length
      ? '<ul class="cart__problems">' + orphan.map(function (p) { return '<li role="alert">' + (p.sku ? esc(p.sku) + ': ' : '') + esc(problemMessage(p)) + (p.sku ? removeButton(p.sku) : '') + '</li>'; }).join('') + '</ul>'
      : '';
    var view = checkoutView(q, s.demo);
    var list = view.instructions.length ? '<ul>' + view.instructions.map(function (i) { return '<li>' + esc(i) + '</li>'; }).join('') + '</ul>' : '';
    var notice = view.demoNotice
      ? '<div class="demo-notice cart__demo" role="note"><p><strong>' + esc(DEMO_STORE_NOTICE) + '</strong></p>' + list + '</div>'
      : view.testMode ? '<div class="cart__test" role="note"><p><strong>Test mode:</strong> no real payment is taken.</p>' + list + '</div>' : '';
    var buttons = view.providers.length
      ? '<div class="cart__checkout" data-lw-checkout><div class="cart__buttons">' + view.providers.map(function (p, i) {
          return '<button type="button" class="button ' + (i === 0 ? 'button--primary' : 'button--secondary') + '" data-lw-provider="' + p + '"' + (s.busy ? ' disabled' : '') + '>' +
            (s.busy === p ? 'Starting checkout…' : esc(PROVIDER_LABELS[p])) + '</button>';
        }).join('') + '</div><div class="cart__widget" data-lw-provider-widget></div></div>'
      : view.blocked ? '<p class="form-error" role="alert">' + esc(view.blocked) + '</p>'
      : q.problems.length ? '<p class="muted">Fix the items above to check out.</p>' : '';
    return head + message + '<ul class="cart" role="list">' + lines + '</ul>' + orphanHtml +
      '<p class="cart__subtotal">Subtotal <strong>' + esc(formatMoney(q.subtotal, currency)) + '</strong></p>' +
      '<p class="muted">Taxes and shipping, if any, are added at checkout.</p>' + notice + buttons +
      '<p><a href="' + SHOP_PATH + '">Continue shopping</a></p>';
  }

  // ---------------------------------------------------------------- the cart page

  function mountCart(root) {
    var state = { status: 'loading', quote: null, message: null, busy: null, demo: root.getAttribute('data-demo') === 'true' };
    var seq = 0;
    var viewed = false;
    var widget = null;

    function render() {
      root.innerHTML = cartHtml(state);
      if (widget) renderWidget(widget.provider, widget.session);
    }

    function quote(message) {
      var id = ++seq;
      state.status = 'loading';
      return post('quote', { lines: store.get().lines }).then(function (r) {
        if (id !== seq) return;
        if (r.status === 200 && r.body.ok) {
          state.quote = normalizeQuote(r.body.quote);
          state.status = 'ready';
          state.message = message || null;
          if (!viewed && state.quote.lines.length) {
            viewed = true;
            track('view_cart', ecommerceFromQuote(state.quote));
          }
        } else {
          state.status = 'error';
          state.message = r.body.message || 'Your cart could not be loaded. Please try again.';
        }
        render();
      });
    }

    function change(action) {
      var before = state.quote && state.quote.lines.filter(function (l) { return l.sku === action.sku; })[0];
      var after = reduce(store.get(), action);
      var line = after.lines.filter(function (l) { return l.sku === action.sku; })[0];
      var newQty = line ? line.quantity : 0;
      if (before && newQty < before.quantity) {
        track('remove_from_cart', ecommerceData(state.quote.currency || 'USD', [itemFromLine(before, before.quantity - newQty)]));
      }
      widget = null;
      store.dispatch(action); // the store event re-quotes
    }

    function fail(message) {
      state.message = message;
      widget = null;
      render();
    }

    function renderWidget(provider, session) {
      var el = root.querySelector('[data-lw-provider-widget]');
      if (!el || el.getAttribute('data-provider') === provider) return;
      el.setAttribute('data-provider', provider);
      el.innerHTML = '<p class="muted" role="status">Loading the payment button…</p>';
      var q = state.quote;
      var p;
      if (provider === 'paypal' && session.client_id && session.paypal_order_id) {
        p = loadScript(paypalSdkUrl(session.client_id, q.currency || 'USD')).then(function () {
          el.innerHTML = '';
          return window.paypal.Buttons({
            createOrder: function () { return session.paypal_order_id; },
            onApprove: function () {
              return post('paypal-capture', { order_id: session.order_id, token: session.token }).then(function (r) {
                if (r.status === 200 && r.body.ok) location.assign(thanksHref(session.order_id, session.token));
                else fail(r.body.message || 'PayPal could not complete the payment.');
              });
            },
            onCancel: function () { widget = null; render(); },
            onError: function () { fail('PayPal could not complete the payment. Please try again.'); }
          }).render(el);
        });
      } else if (provider === 'amazon_pay' && session.amazon_pay) {
        p = loadScript(amazonPayScriptUrl(q.currency || 'USD')).then(function () {
          el.innerHTML = '<div id="lw-amazon-pay-button"></div>';
          window.amazon.Pay.renderButton('#lw-amazon-pay-button', amazonPayButtonOptions(session.amazon_pay, q));
        });
      } else {
        el.innerHTML = '';
        return;
      }
      p.catch(function () {
        el.innerHTML = '<p class="form-error" role="alert">The payment button could not be loaded. Please try another payment option.</p>';
      });
    }

    function checkout(provider) {
      var q = state.quote;
      if (!q) return;
      state.busy = provider;
      state.message = null;
      widget = null;
      render();
      track('begin_checkout', ecommerceFromQuote(q, { provider: provider }));
      post('checkout', { provider: provider, lines: store.get().lines, locale: locale }).then(function (r) {
        state.busy = null;
        if (r.status === 200 && r.body.ok) {
          var session = r.body.checkout;
          try {
            localStorage.setItem(CHECKOUT_KEY, JSON.stringify({ order_id: session.order_id, ecommerce: ecommerceFromQuote(q, { provider: provider }) }));
          } catch (e) { /* the purchase event just won't have item details */ }
          if (session.redirect_url) { location.assign(session.redirect_url); return; }
          widget = { provider: provider, session: session };
          render();
          return;
        }
        if (r.status === 409) {
          // QUOTE_CHANGED: re-quote and show what changed.
          quote(r.body.message || 'Your cart changed. Please check it and try again.').then(function () {
            if (state.quote && r.body.problems && r.body.problems.length && !state.quote.problems.length) {
              state.quote.problems = r.body.problems;
              render();
            }
          });
          return;
        }
        state.message = r.body.message || 'Checkout could not start. Please try again.';
        if (r.status === 422 || r.status === 403) quote(state.message); else render();
      });
    }

    root.addEventListener('click', function (e) {
      var t = e.target.closest && e.target.closest('[data-lw-remove],[data-lw-inc],[data-lw-dec],[data-lw-provider]');
      if (!t) return;
      function qty(sku) { var l = store.get().lines.filter(function (x) { return x.sku === sku; })[0]; return l ? l.quantity : 0; }
      var sku;
      if ((sku = t.getAttribute('data-lw-remove'))) change({ type: 'remove', sku: sku });
      else if ((sku = t.getAttribute('data-lw-inc'))) change({ type: 'set', sku: sku, quantity: qty(sku) + 1 });
      else if ((sku = t.getAttribute('data-lw-dec'))) change({ type: 'set', sku: sku, quantity: qty(sku) - 1 });
      else if (t.getAttribute('data-lw-provider')) checkout(t.getAttribute('data-lw-provider'));
    });
    root.addEventListener('change', function (e) {
      var sku = e.target.getAttribute && e.target.getAttribute('data-lw-qty');
      if (sku) change({ type: 'set', sku: sku, quantity: Number(e.target.value) });
    });
    store.subscribe(function () { quote(); });
    quote();
  }

  // ---------------------------------------------------------------- the thanks page

  var THANKS = {
    checking: ['Confirming your payment…', 'This usually takes a few seconds. Please keep this page open.'],
    pending: ['Confirming your payment…', 'This usually takes a few seconds. Please keep this page open.'],
    paid: ['Thank you, your order is confirmed', 'Your payment went through. The payment provider will email you a receipt.'],
    refunded: ['This order was refunded', 'The payment for this order has been refunded.'],
    failed: ['The payment did not go through', 'Nothing was charged. Your cart is still here if you want to try again.'],
    canceled: ['Checkout was canceled', 'Nothing was charged. Your cart is still here if you want to try again.'],
    timeout: ['Your payment is still being confirmed', 'This is taking longer than usual. The payment provider will email you once it is done; you can also refresh this page.'],
    error: ['We could not find this order', 'Please check the link, or contact us if you were charged.']
  };

  function thanksHtml(result) {
    var t = THANKS[result] || THANKS.error;
    var again = result === 'failed' || result === 'canceled'
      ? '<p><a class="button button--primary" href="' + CART_PATH + '">Back to your cart</a></p>'
      : '<p><a class="button button--secondary" href="' + SHOP_PATH + '">Continue shopping</a></p>';
    return '<h1>' + esc(t[0]) + '</h1><p role="status" aria-live="polite">' + esc(t[1]) + '</p>' + again;
  }

  function mountThanks(root) {
    var params = new URLSearchParams(location.search);
    var order = params.get('order') || '';
    var token = params.get('token') || '';
    var interval = 2000;
    var timeout = 90000;
    var start = Date.now();
    root.innerHTML = thanksHtml('checking');

    function done(result) {
      root.innerHTML = thanksHtml(result);
      if (result !== 'paid') return;
      var pending = null;
      try {
        pending = JSON.parse(localStorage.getItem(CHECKOUT_KEY) || 'null');
        localStorage.removeItem(CHECKOUT_KEY);
      } catch (e) { pending = null; }
      store.dispatch({ type: 'clear' });
      if (pending && pending.ecommerce && pending.order_id === order) {
        var d = pending.ecommerce;
        d.transaction_id = order;
        track('purchase', d);
      }
    }

    function poll() {
      fetch(ENDPOINT + '/order-status?order=' + encodeURIComponent(order) + '&token=' + encodeURIComponent(token), { headers: { Accept: 'application/json' } })
        .then(function (res) {
          if (res.status === 400 || res.status === 404) return { fatal: true };
          if (!res.ok) return null;
          return res.json();
        })
        .catch(function () { return null; })
        .then(function (r) {
          if (r && r.fatal) return done('error');
          if (r && r.status && r.status !== 'pending') return done(r.status);
          if (Date.now() - start + interval > timeout) return done('timeout');
          setTimeout(poll, interval);
        });
    }
    if (!order || !token) done('error'); else poll();
  }

  // ---------------------------------------------------------------- start

  function ready(fn) { if (document.readyState !== 'loading') fn(); else document.addEventListener('DOMContentLoaded', fn); }

  ready(function () {
    paintBadges(store.get());
    store.subscribe(paintBadges);
    document.querySelectorAll('[data-lw-product]').forEach(mountProduct);
    document.querySelectorAll('[data-lw-cart]').forEach(mountCart);
    document.querySelectorAll('[data-lw-thanks]').forEach(mountThanks);
  });
})();
