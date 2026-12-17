---
title: Commerce
nav: Commerce
description: Sell from a Loomwork site. Products and variants as content, server-side quotes, hosted checkout on Stripe, PayPal, Shopify or Amazon Pay, and orders.
updated: 2026-12-17
---

Loomwork sites can sell. The catalog (products and their variants) is ordinary content. Your site keeps the cart.
Shoppers pay on the payment provider's hosted checkout, so card data never touches Loomwork or your site. Paid
orders come back through the provider's signed webhooks and show up under **Commerce → Orders**.

> Money is always an integer in minor units: `1800` is $18.00, `500` is ¥500. Every cart is re-priced on the server
> from the published catalog; the API never trusts a price sent by a browser.

Out of scope for 1.0, and left to the provider's checkout: tax calculation, shipping rates, inventory reservations,
and discounts beyond what the provider's checkout supports.

## Model the catalog

Open **Settings → Commerce** and choose **Install catalog** (or `POST /v2/admin/commerce/catalog/install/` with a
write key). It adds two collections that use the normal editors, SEO, references, media and locales:

| Collection | Fields |
|---|---|
| `products` | `title`, `slug`, `summary`, `description` (rich text), `images` (media, several), `image_alt`, `category` (a `product-categories` reference), `related` (product references), `status` (`active` or `archived`), `variants` |
| `product-categories` | `title`, `slug`, `description`, `image` |

`variants` is a repeater. Each variant has:

| Field | Notes |
|---|---|
| `sku` | Unique in the environment. Carts and orders refer to SKUs. |
| `title` | Optional; defaults to the option values (`340 g / Whole bean`) |
| `options` | Name and value pairs, such as `size: 340 g` and `grind: Whole bean` |
| `price`, `compare_at_price` | Minor units. The editor shows and accepts decimals (`18.00`) and stores `1800`. |
| `currency` | ISO 4217 (`USD`, `EUR`, `JPY`). Currencies are per variant; a cart may contain one currency only. |
| `stock` | A whole number, or blank for untracked. Paid orders decrement it. |
| `weight_grams`, `image` | Optional |
| `shopify_variant_id` | Only for Shopify checkout: the numeric variant id or its `gid://shopify/ProductVariant/…` |

Installing is idempotent. If you already have a `products` collection, the missing fields are added and nothing is
removed; a collection that uses `name` and `image` keeps them, and the commerce API reads them in place of `title`
and `images`. Only **published** products with status **active** and at least one valid variant are for sale.
The catalog travels with exports, backups and restores like any other content. Orders and payment credentials never do.

The sample sets ship with small catalogs: Ember & Oak's twelve coffees in two sizes and two grinds plus brewing gear,
Harbor Table's gift cards and cookbook, Relay's add-on packs, Wayfarer Journal's guidebooks and map prints, and
Northlight Studio's art prints.

## Show products

All public commerce endpoints take a **read key**. Call them from your site's server.

```bash
curl -H "Authorization: Bearer $LOOMWORK_READ_TOKEN" "$LOOMWORK_API_URL/v2/commerce/products/?category=single-origin"
```

```json
{
  "data": [{
    "id": 12, "slug": "guji-highlands", "title": "Guji Highlands", "summary": "…",
    "images": [{ "url": "https://…/bag-guji-highlands.png", "alt": "…" }],
    "category": { "slug": "single-origin", "title": "Single origins" },
    "price_range": { "min": 2100, "max": 5450, "currency": "USD" },
    "variants": [{ "sku": "EO-ETH-GUJ-340-WB", "title": "340 g / Whole bean", "options": { "size": "340 g", "grind": "Whole bean" },
      "price": 2100, "compare_at_price": null, "currency": "USD", "in_stock": true, "stock": 40, "image": null }]
  }],
  "meta": { "count": 12, "previous_page": null, "next_page": null }
}
```

`GET /v2/commerce/products/{slug}/` adds `description`, `related` products and the resolved `seo`. Use the variants
for a variant picker and for `Product` and `Offer` JSON-LD.

## Quote, then check out

1. **Quote on every cart change.** `POST /v2/commerce/quote/` with `{ "lines": [{ "sku": "…", "quantity": 2 }] }`
   returns the re-priced `lines`, the `subtotal`, the `currency`, the enabled `providers`, `test_mode`, and
   `problems`:

   | Code | Meaning |
   |---|---|
   | `UNKNOWN_SKU` | Not in the published catalog (deleted, unpublished or a typo) |
   | `ARCHIVED` | The product is archived |
   | `OUT_OF_STOCK` | Not enough stock; `available` says how many are left |
   | `QUANTITY` | The quantity isn't a whole number from 1 to 999 |
   | `MIXED_CURRENCY` | The line is in another currency than the rest of the cart |

2. **Start the checkout.** Your site's server calls `POST /v2/commerce/checkout/`:

   ```json
   { "provider": "stripe", "lines": [{ "sku": "EO-ETH-GUJ-340-WB", "quantity": 2 }],
     "success_url": "https://shop.example/thanks/{ORDER_ID}?token={TOKEN}", "cancel_url": "https://shop.example/cart",
     "email": "ada@example.com" }
   ```

   The API re-quotes, records a `pending` order, creates the provider's session and returns `201`
   `{ order_id, token, provider, redirect_url }`. `{ORDER_ID}` and `{TOKEN}` in your URLs are filled in.
   - Stripe and Shopify: send the shopper to `redirect_url`.
   - PayPal: `redirect_url` is null; render the PayPal JS buttons with `client_id` and `paypal_order_id`, and after
     `onApprove` call `POST /v2/commerce/checkout/paypal/capture/` with `{ order_id, token }`.
   - Amazon Pay: render the Amazon Pay button with `amazon_pay.merchant_id`, `public_key_id`, `payload`,
     `signature` and `sandbox`. Amazon returns the shopper to the API, which completes the payment and redirects to
     your `success_url` (or `cancel_url`).

   Errors: `409 QUOTE_CHANGED` (show `details.problems` and the new quote), `422 PROVIDER_NOT_ENABLED`,
   `502 PROVIDER_ERROR` (the message is safe to show), `429 RATE_LIMITED` (10 checkouts per visitor per 10 minutes).

3. **Show the result.** The success page polls `GET /v2/commerce/orders/{id}/status/?token=…` until the status is
   `paid` (or `failed`, `canceled`). It returns `{ status, test_mode }` and no personal data.

Forward the shopper's IP in `X-Forwarded-For` from your server route, as for forms: for requests with an API key the
left-most valid address is the visitor, so rate limits apply per shopper and not to your whole site.

With the clients:

```ts
const quote = await loomwork.commerce.quote(cart, { visitorIp });
const session = await loomwork.commerce.checkout({ provider: 'stripe', lines: cart, success_url, cancel_url }, { visitorIp });
```

```csharp
var quote = await loomwork.Commerce.QuoteAsync(cart, visitorIp);
var session = await loomwork.Commerce.CheckoutAsync(new CheckoutRequest { Provider = "stripe", Lines = cart, SuccessUrl = success, CancelUrl = cancel }, visitorIp);
```

## Set up the providers

Each environment has its own settings under **Settings → Commerce** (Owners and Admins). Values are write-only:
they are encrypted at rest (AES-256-GCM with the API's `COMMERCE_SECRET_KEY`), never shown again (only "set" and
the last four characters), and never written to logs or the audit log. Each provider card shows the **webhook URL**
to paste into the provider's dashboard, `…/v2/commerce/webhooks/{provider}/{environment id}`, and has a **Test
connection** button that makes a harmless authenticated call.

### Stripe

1. In the Stripe Dashboard, turn on **Test mode** and copy the **secret key** (`sk_test_…`) from Developers → API
   keys. A restricted key (`rk_test_…`) with write access to Checkout Sessions also works.
2. Under Developers → Webhooks, add an endpoint with the webhook URL and the events `checkout.session.completed`,
   `checkout.session.async_payment_succeeded`, `checkout.session.async_payment_failed`,
   `checkout.session.expired` and `charge.refunded`. Copy its **signing secret** (`whsec_…`).
3. Paste both into Loomwork, choose **Test**, and enable Stripe.

Test with the card `4242 4242 4242 4242`, any future expiry date and any CVC. The mode must match the key: a
`sk_live_` key needs **Live**.

### PayPal

1. In the PayPal Developer Dashboard, under Apps & Credentials (Sandbox), create an app and copy its **client ID**
   and **secret**.
2. In the app's Webhooks section, add the webhook URL with `PAYMENT.CAPTURE.COMPLETED`, `PAYMENT.CAPTURE.DENIED`,
   `PAYMENT.CAPTURE.REFUNDED`, `PAYMENT.CAPTURE.REVERSED` and `CHECKOUT.ORDER.VOIDED`, and copy the **webhook ID**.
3. Paste the three values, choose **Test** (sandbox) and enable PayPal.

Pay with a sandbox personal account from Sandbox → Accounts. Webhooks are checked with PayPal's
verify-webhook-signature API, so the webhook ID must belong to the same app.

### Shopify

Use Shopify when your store already runs on Shopify and you want its checkout, taxes and shipping.

1. In the Shopify admin, open Settings → Apps and sales channels → Develop apps, create an app, enable the
   **Storefront API** with `unauthenticated_write_checkouts` and `unauthenticated_read_product_listings`, install it
   and copy the **Storefront API access token**. Note the store's `<name>.myshopify.com` domain.
2. Under Settings → Notifications → Webhooks (or in the app), add the webhook URL for **Order creation**, **Order
   payment**, **Order update** and **Order cancellation** in JSON, and copy the **signing secret** shown there.
3. Put each variant's Shopify variant id in its `shopify_variant_id` field.
4. Paste the domain, token and secret, choose **Test** for a development store, and enable Shopify.

The API creates a cart with the Storefront API's `cartCreate` (the variant ids and a `loomwork_order_id` cart
attribute) and sends the shopper to the cart's checkout URL. The Shopify order webhook becomes the Loomwork order,
matched by that attribute; Shopify orders that Loomwork didn't start are recorded too. Test with Shopify's Bogus
Gateway on a development store (card number `1` succeeds).

### Amazon Pay

1. In Amazon Pay's Integration Central (Seller Central), create an **API key** in sandbox: download the private key
   (PEM) and note the **public key ID** (keys created recently start with `SANDBOX-`). Note the **merchant ID** and
   the **store ID** (the client ID of your Login with Amazon store).
2. Set the IPN URL (Integration Central → IPN settings) to the webhook URL.
3. Paste the merchant ID, store ID, public key ID and private key, and the region (`na`, `eu` or `jp`; default `na`),
   choose **Test** and enable Amazon Pay.

The API signs the button payload and its API requests with your private key (Amazon Pay's
`AMZN-PAY-RSASSA-PSS-V2` scheme), completes the checkout session when the shopper returns, and reads the charge or
refund state after each IPN, whose Amazon SNS signature it verifies first. Buy with a sandbox test buyer account.
Set `API_PUBLIC_URL` on the API when browsers reach it at a different address than your site's server does, so the
Amazon Pay return URL works.

## Test-only installations

Set `COMMERCE_TEST_ONLY=true` on the API for demos and shared test environments. Loomwork then refuses live modes
and live credentials (Stripe `sk_live_` keys, PayPal live, Amazon Pay live keys, Shopify live mode), stops using any
live settings already stored, and ignores provider events for real payments, including non-test Shopify orders. A
test-only installation can never take real money. The Admin UI shows the state on the settings page, and quotes
report `test_mode: true`.

## Orders

**Commerce → Orders** lists orders with filters for status, fulfilment, provider, date and a search (order id,
email, name or provider reference), a CSV export, and a **Test mode** badge on test orders. The detail view shows the
lines, totals, customer and shipping address, a link to the payment in the provider's dashboard, and the timeline.

| Status | Set by |
|---|---|
| `pending` | Checkout started |
| `paid` | The provider's webhook (Stripe, Shopify), the PayPal capture or the Amazon Pay completion. Tracked stock is decremented. |
| `failed` | The payment was declined, or the provider refused to start the checkout |
| `canceled` | The checkout expired or the order was canceled at the provider |
| `refunded` | A full refund at the provider |

Statuses only move forward (pending → paid, failed or canceled; failed → paid or canceled; paid → refunded), so a
late or replayed event can't undo a payment, and each provider event id is handled once. Editors set
`fulfillment_status` (`unfulfilled`, `fulfilled`, `returned`) and notes; every change is on the timeline with who made
it, and in the audit log.

Admin endpoints (write key) are under `/v2/admin/commerce/`: `settings/`, `providers/{provider}/` (PATCH),
`providers/{provider}/test/`, `catalog/install/`, `orders/`, `orders/{id}/` (GET, PATCH) and `orders/export.csv`.
The [API reference](/docs/api-reference/) lists them under "Commerce" and "Admin Commerce".

## Order webhooks

Subscribe a webhook (Settings → Webhooks) to `order.created`, `order.paid`, `order.failed`, `order.refunded`,
`order.canceled`, `order.fulfilled` or `order.all` to tell a fulfilment system, a chat channel or an accounting tool.
The body is the standard envelope with the order, without the customer's personal data:

```json
{
  "event": "order.paid",
  "timestamp": "2026-12-17T10:00:00.000Z",
  "data": {
    "order": {
      "id": "cm6…", "status": "paid", "fulfillment_status": "unfulfilled", "provider": "stripe", "provider_ref": "cs_test_…",
      "currency": "USD", "subtotal": 4200, "tax": 0, "shipping": 0, "total": 4200, "test_mode": true,
      "lines": [{ "sku": "EO-ETH-GUJ-340-WB", "title": "Guji Highlands", "variant_title": "340 g / Whole bean", "quantity": 2, "unit_price": 2100, "total": 4200 }],
      "created_at": "2026-12-17T09:58:00.000Z", "paid_at": "2026-12-17T10:00:00.000Z"
    }
  }
}
```

Delivery, signatures and retries work as for [content webhooks](/docs/webhooks/). Fetch the order with a write key
if you need the customer's details.

## API settings

| Variable | Purpose |
|---|---|
| `COMMERCE_SECRET_KEY` | Encrypts provider credentials at rest. Required in production; keep it stable (changing it makes stored credentials unreadable, so enter them again). Generate with `openssl rand -base64 32`. |
| `COMMERCE_TEST_ONLY` | `true` refuses live payments (see above) |
| `API_PUBLIC_URL` | The API's public base URL, for webhook URLs shown in the Admin UI and the Amazon Pay return URL. Defaults to the address the request came in on. |
