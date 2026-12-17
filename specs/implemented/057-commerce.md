# 057: Commerce: catalog, cart, hosted checkout and orders

Status: planned for 1.0 (December 2026)

## Goal

Loomwork sites can sell. The catalog (products and variants) is managed in Loomwork like any other content. The
starters provide a cart. Checkout happens on the payment provider's hosted page, so card data never touches
Loomwork or the site. Paid orders come back to Loomwork through signed provider webhooks and are worked in an
Admin UI Orders view.

Out of scope for 1.0, left to the provider:
- tax engines;
- shipping-rate engines;
- inventory reservations;
- discounts and coupons beyond what the provider's checkout supports.

## 1. Catalog (content)

A built-in content template, "Commerce catalog", is installable from the Admin UI and by sample sets. It adds
collections that use the existing editors, SEO, references, media, locales and transfer:

- **`products`:**
  - `title`, `slug`, `summary`, `description` (rich text), `images` (media, multiple), `category` (reference),
    `related` (references), `status` (active or archived), `seo`;
  - `variants` (a repeater), each with:
    - `sku` (unique per environment), `title`, `options` (name/value pairs, such as size: 340 g and grind: whole bean);
    - `price` and `compare_at_price`, in minor units, plus `currency` (ISO 4217);
    - `stock` (an integer, or blank for untracked), `weight_grams`, `image`;
    - `shopify_variant_id` (optional, for Shopify checkout).
- **`product_categories`:** `title`, `slug`, `description`, `image`.

Prices are stored in minor units, so there is no floating-point rounding. Currencies are per variant. A cart may
contain only one currency.

## 2. Commerce API (`api/src/modules/commerce`)

**Public (read key):**
- `GET /v2/commerce/products/` and `GET /v2/commerce/products/:slug/`: a convenience view of the catalog
  collections (published, active), with variants flattened and availability (`in_stock`, `stock` when tracked).
- `POST /v2/commerce/quote/` takes `{ lines: [{ sku, quantity }] }`. It re-prices every line from the published
  catalog and returns lines, a subtotal, the currency, and problems (unknown SKU, archived product, out of stock,
  quantity limits, mixed currency). Sites call this on every cart change. The server never trusts client prices.
- `POST /v2/commerce/checkout/` takes `{ provider, lines, success_url, cancel_url, email?, locale? }`.
  - It re-quotes, then creates the provider session with the environment's provider credentials, and records a
    `pending` order.
  - It returns `{ order_id, provider, redirect_url }`; PayPal returns its `order_id` for the JS buttons, and Amazon
    Pay returns its signed button payload.
  - Rate-limited, with the same forwarded visitor IP rules as forms.
- `GET /v2/commerce/orders/:id/status/?token=` lets the success page show a paid or pending state. It uses an
  unguessable order token and returns no personal data.

**Public contract** (fixed; the clients and starters rely on it). Money is always integer minor units.

```jsonc
// GET /v2/commerce/products/?category=&page=&page_size=  -> 200
{ "data": [{ "id": 12, "slug": "ethiopia-guji", "title": "…", "summary": "…", "images": [{ "url": "…", "alt": "…" }],
  "category": { "slug": "single-origin", "title": "…" } | null,
  "price_range": { "min": 1800, "max": 5200, "currency": "USD" },
  "variants": [{ "sku": "EO-GUJI-340-WB", "title": "340 g / Whole bean", "options": { "size": "340 g", "grind": "Whole bean" },
    "price": 1800, "compare_at_price": null, "currency": "USD", "in_stock": true, "stock": 40, "image": null }] }],
  "meta": { "count": 12, "previous_page": null, "next_page": null } }
// GET /v2/commerce/products/:slug/ -> { "data": <product + description, related: [{slug,title,images,price_range}], seo> }

// POST /v2/commerce/quote/  { "lines": [{ "sku": "EO-GUJI-340-WB", "quantity": 2 }] }  -> 200
{ "data": { "currency": "USD", "subtotal": 3600, "lines": [{ "sku": "…", "quantity": 2, "unit_price": 1800, "total": 3600,
  "title": "Ethiopia Guji", "variant_title": "340 g / Whole bean", "image": "…", "product_slug": "ethiopia-guji" }],
  "problems": [{ "sku": "…", "code": "UNKNOWN_SKU" | "ARCHIVED" | "OUT_OF_STOCK" | "QUANTITY" | "MIXED_CURRENCY", "message": "…", "available": 3 }],
  "providers": ["stripe", "paypal", "shopify", "amazon_pay"], "test_mode": true } }

// POST /v2/commerce/checkout/  { "provider": "stripe"|"paypal"|"shopify"|"amazon_pay", "lines": [...], "success_url": "…{ORDER_ID}…?token={TOKEN}", "cancel_url": "…", "email"?: "…" }
// -> 201 { "data": { "order_id": "…", "token": "…", "provider": "stripe", "redirect_url": "https://checkout…" } }
//    paypal: { …, "redirect_url": null, "paypal_order_id": "…", "client_id": "…" }; then POST /v2/commerce/checkout/paypal/capture/ { "order_id", "token" }
//    amazon_pay: { …, "redirect_url": null, "amazon_pay": { "merchant_id", "public_key_id", "payload", "signature", "sandbox": true } }
// -> 409 { "code": "QUOTE_CHANGED", "details": { "problems": [...] } } when the re-quote finds problems
// -> 422 PROVIDER_NOT_ENABLED; 502 PROVIDER_ERROR (message safe to show)

// GET /v2/commerce/orders/:id/status/?token=…  -> { "data": { "status": "pending"|"paid"|"failed"|"canceled"|"refunded", "test_mode": true } }
```

`{ORDER_ID}` and `{TOKEN}` placeholders in `success_url` are replaced by the API.

**Provider webhooks** (no key; signature-verified):
- `POST /v2/commerce/webhooks/:provider/:environmentRef`, where the provider is `stripe`, `paypal`,
  `amazon-pay` or `shopify`.
- Each one verifies the signature with the environment's webhook secret (Stripe signature header, PayPal
  verify-webhook-signature, Amazon Pay IPN signature, Shopify HMAC), is idempotent on the provider event id, and
  moves the order to `paid`, `failed`, `refunded` or `canceled`.
- Shopify orders are created from the Shopify order webhook (the cart and checkout run on Shopify), matched by
  the cart attribute `loomwork_order_id`.

**Providers:**
- **Stripe:** Checkout Sessions (`mode: payment`, line items with `price_data` from the re-quote, metadata with
  the order id) and `checkout.session.completed`, `.expired` and `charge.refunded` webhooks.
- **PayPal:** Orders v2 create, with capture on the server (`POST /v2/commerce/checkout/paypal/capture/`), and
  webhooks.
- **Amazon Pay:** Checkout Session v2 (signed requests using the environment's private key and RSA-SHA256), with
  completion on the server and an IPN.
- **Shopify:** Storefront API `cartCreate` with the mapped `shopify_variant_id`s, returning the cart's
  `checkoutUrl`. The Shopify order webhook becomes the Loomwork order.
- Each provider client is a small, tested fetch-based module (no vendor SDK unless one is clearly needed and
  permissively licensed), with sandbox and live base URLs.

**Credentials** (per environment): an Admin UI settings page with write-only fields.
- Values are stored sealed with AES-256-GCM (`COMMERCE_SECRET_KEY` on the API), never returned (only "set, last 4
  characters"), and never logged or audited by value.
- **Test-mode guard:** `COMMERCE_TEST_ONLY=true` (used on the public demos) refuses live credentials (Stripe
  `sk_live_`, the PayPal live base URL, Amazon Pay live, real Shopify orders), so a demo can never take real money.

**Orders:**
- **Data:** `Order` (`id`, environment, `token`, `provider`, `provider_ref`, `status`, `currency`, `subtotal`,
  `total`, `tax`, `shipping`, customer `email` and `name`, a shipping address snapshot, `lines` with the sku,
  title, quantity and unit price, `test_mode`, and timestamps) plus `OrderEvent` (the timeline).
- **Admin endpoints:** list with filters (status, provider, date, q), detail, update `fulfillment_status`
  (`unfulfilled`, `fulfilled` or `returned`) and notes, and CSV export.
- **Stock:** decremented when an order is paid, for tracked variants.
- **Webhook events:** `order.created`, `order.paid`, `order.failed`, `order.refunded`, `order.canceled`,
  `order.fulfilled` and `order.all`, through the existing webhook system.
- **Audit:** every change is captured (spec 056).
- **Transfer:** orders and credentials are never exported. The catalog travels as content.

## 3. Admin UI

- **Settings, Commerce:** per provider, enable it, choose test or live, enter credentials (write-only), see the
  webhook URL to paste into the provider dashboard (with copy buttons), and run a connection test (a harmless
  authenticated API call). The test-only state is shown clearly.
- **Commerce, Orders:** list, detail (lines, totals, customer, provider link, timeline, fulfilment, notes), CSV
  export, and a "Test mode" badge on test orders.
- **Catalog editing:** uses the existing collection editors. The variants repeater shows prices formatted from
  minor units, and the "Commerce catalog" template installs the collections.

## 4. Starters (all five)

Each starter has, in its shared core where it has one:
- **Product listing and product page:** variant picker (options to variant, price, compare-at price,
  availability), image gallery, and `Product` and `Offer` JSON-LD per variant.
- **Cart:**
  - Kept in `localStorage` (strictly functional, documented on the privacy page), with a drawer or page.
  - Quantity changes and removal; every change calls `/quote/` and shows problems.
- **Checkout:**
  - Buttons for each provider the environment enables, via the site's server route, which calls
    `/v2/commerce/checkout/` with the server-held key.
  - Stripe, Shopify and Amazon Pay redirect; PayPal loads its JS buttons and captures through the site route.
  - Success and cancel pages poll the order status.
- **Demo mode:** checkout works only in provider test mode. A notice above the checkout buttons says it's a
  demo, no real payment is possible, and shows the provider's test card or sandbox instructions. Buy buttons go
  to the real (test) checkout instead of `/demo` when commerce is enabled, so the integration can be tried.
- **Analytics:** `track()` events `view_item`, `add_to_cart`, `begin_checkout` and `purchase`, mapped to GA4
  ecommerce names, with PostHog and Plausible equivalents.

## 5. Sample sets

Each set gets a small catalog, always under the demo notice:

| Set | Catalog |
|---|---|
| Ember & Oak | the 12 coffees with variants (340 g or 1 kg, whole bean or ground), plus brewing gear |
| Harbor Table | gift cards (fixed amounts) and a cookbook |
| Relay | add-on packs (one-time); plans stay on the pricing page |
| Wayfarer Journal | printed guidebooks and map prints |
| Northlight Studio | art prints in sizes |

## 6. Tests

- **API:** quote re-pricing and problems; checkout for each provider against mocked provider APIs (request
  shapes, idempotency); webhook signature verification for each provider (valid, invalid, replayed); order state
  machine; the stock decrement; the test-only guard; credential sealing (never returned or logged); admin
  endpoints; transfer exclusion.
- **Admin UI:** settings forms (write-only fields, webhook URL, connection test), the orders list and detail.
- **Starters:** cart reducer, variant picker, quote error display, checkout route proxying and error mapping, the
  demo notice in test mode, and JSON-LD.
