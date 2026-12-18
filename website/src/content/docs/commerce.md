---
title: Commerce, checkout and payments
nav: Checkout and payments
description: Sell from a Loomwork site. Server-side quotes, hosted checkout on Stripe, PayPal, Shopify or Amazon Pay, provider setup and test-only installations.
updated: 2026-12-17
---

Loomwork sites can sell. The catalog (products and their variants) is ordinary content. Your site keeps the cart.
Shoppers pay on the payment provider's hosted checkout, so card data never touches Loomwork or your site. Paid
orders come back through the provider's signed webhooks and show up under **Commerce → Orders**.

| Page | What it covers |
|---|---|
| [Products](/docs/products/) | Installing the catalog, products, categories and variants, listing them on your site |
| Checkout and payments (this page) | Quotes, checkout, provider setup, test-only installations, API settings |
| [Orders](/docs/orders/) | The orders list, statuses, fulfilment, CSV export, the admin API and order webhooks |

> Money is always an integer in minor units: `1800` is $18.00, `500` is ¥500. Every cart is re-priced on the server
> from the published catalog; the API never trusts a price sent by a browser.

Out of scope for 1.0, and left to the provider's checkout: tax calculation, shipping rates, inventory reservations,
and discounts beyond what the provider's checkout supports.

## Products

The catalog lives in two collections, `products` and `product-categories`, added by **Settings → Commerce →
Install catalog**. Each product has variants with a SKU, options, price, currency and stock. See
[Products](/docs/products/).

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

**Stripe has to know this environment's address before Stripe can be switched on.** Checkout only needs the key,
so an environment with a key and no registered address would take payments and never hear they were paid. When
you switch Stripe on, Loomwork asks Stripe for its webhook endpoints (with the stored key) and refuses with
`422 WEBHOOK_NOT_REGISTERED` when the account has no endpoint for this environment's address, has it switched
off, or only sends to another environment's address. Missing events are reported but do not block. If Stripe
will not say (a restricted key without permission to read webhook endpoints, or Stripe unreachable), the check
is `unknown` and does not block. **Check this address at Stripe** on the card runs it at any time
(`POST /v2/admin/commerce/providers/stripe/webhook-check/`); the settings carry the last result as
`webhook_check`. PayPal, Shopify and Amazon Pay cannot be asked this way yet.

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

Each checkout records an order, which moves to `paid`, `failed`, `canceled` or `refunded` as the provider reports
back. Editors find, fulfil and export orders under **Commerce → Orders**, and webhooks (`order.paid`, `order.all`, …)
tell other systems. See [Orders](/docs/orders/).

### Order webhooks

The `order.*` events and their body are described in [Orders](/docs/orders/#order-webhooks).

## API settings

| Variable | Purpose |
|---|---|
| `COMMERCE_SECRET_KEY` | Encrypts provider credentials at rest. Required in production; keep it stable (changing it makes stored credentials unreadable, so enter them again). Generate with `openssl rand -base64 32`. |
| `COMMERCE_TEST_ONLY` | `true` refuses live payments (see above) |
| `API_PUBLIC_URL` | The API's public base URL, for webhook URLs shown in the Admin UI and the Amazon Pay return URL. Defaults to the address the request came in on. |
