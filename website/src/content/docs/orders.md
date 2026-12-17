---
title: Orders
nav: Orders
description: Find, filter, fulfil and export orders in the Admin UI, read them with the admin API, and send order events to fulfilment, chat or accounting tools.
updated: 2026-12-17
---

Every checkout your site starts becomes an order. The payment provider's signed webhooks move it to paid, failed,
canceled or refunded; your team marks it fulfilled. This page covers orders after checkout; see
[Checkout and payments](/docs/commerce/) for starting one and [Products](/docs/products/) for the catalog.

## Work with orders in the Admin UI

**Commerce → Orders** lists orders, newest first, with:

- filters for status, fulfilment, provider and date, and a search (order id, email, name, provider reference, or the exact SKU of any item);
- a **Test mode** badge on test orders;
- **Export CSV** for the current filters.

Open an order to see its lines, totals, customer and shipping address, a link to the payment in the provider's
dashboard, and the timeline. Set the **fulfilment status** (`unfulfilled`, `fulfilled`, `returned`) and add notes
there. Every change is on the timeline with who made it, and in the [audit log](/docs/audit-log/).

## Statuses

| Status | Set by |
|---|---|
| `pending` | Checkout started |
| `paid` | The provider's webhook (Stripe, Shopify), the PayPal capture or the Amazon Pay completion. Tracked stock is decremented. |
| `failed` | The payment was declined, or the provider refused to start the checkout |
| `canceled` | The checkout expired or the order was canceled at the provider |
| `refunded` | A full refund at the provider |

Statuses only move forward (pending → paid, failed or canceled; failed → paid or canceled; paid → refunded), so a
late or replayed event can't undo a payment, and each provider event id is handled once. Refunds happen in the
provider's dashboard; Loomwork records them when the provider tells it.

## Order status on your site

Your success page polls `GET /v2/commerce/orders/{id}/status/?token=…` with a read key until the status is `paid`
(or `failed`, `canceled`). It returns `{ status, test_mode }` and no personal data. The `token` comes back from the
checkout call and can fill a `{TOKEN}` placeholder in your `success_url`.

```ts
const { status } = await loomwork.commerce.orderStatus(orderId, token);
```

```csharp
var result = await loomwork.Commerce.OrderStatusAsync(orderId, token);
```

## Admin API

Orders hold personal data, so these endpoints need a **write key**. They are under `/v2/admin/commerce/`:

| Method and path | Purpose |
|---|---|
| `GET orders/` | List, newest first. Filters: `status`, `fulfillment_status`, `provider`, `test_mode`, `from`, `to` (dates or date-times), `q` (part of the id, email, name or provider reference, or an exact SKU on any line; SKUs also match when typed in lower case). Pages: `page`, `page_size` (max 100). |
| `GET orders/{id}/` | One order with lines, totals, customer, shipping address, `provider_url` and the timeline (`events`) |
| `PATCH orders/{id}/` | `{ "fulfillment_status": "fulfilled", "notes": "…" }`; both optional. `fulfilled` fires `order.fulfilled`. |
| `GET orders/export.csv` | The same filters as the list, up to 10,000 orders. Amounts are minor units. |

```bash
curl -H "Authorization: Bearer $LOOMWORK_WRITE_TOKEN" \
  "$LOOMWORK_API_URL/v2/admin/commerce/orders/?status=paid&fulfillment_status=unfulfilled"
```

In the CSV, cells a spreadsheet would run as a formula are prefixed with a single quote. The
[API reference](/docs/api-reference/) lists every commerce route under "Commerce" and "Admin Commerce".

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

## Data and backups

Orders stay in the environment where they were placed. They are not part of exports, backups or restores, and
neither are payment credentials; the catalog is. Card data never reaches Loomwork: shoppers pay on the provider's
hosted checkout.
