---
title: Products and the catalog
nav: Products
description: Model products, categories and variants as Loomwork content, edit them in the Admin UI, and list them on your site with the commerce API and the clients.
updated: 2026-12-17
---

The catalog is ordinary content: two collections, `products` and `product-categories`, edited with the same editors
as the rest of your site. Products get SEO, references, media and locales like any other collection item. This page
covers the catalog; [Checkout and payments](/docs/commerce/) covers selling, and [Orders](/docs/orders/) what happens
after a sale.

> Money is always an integer in minor units: `1800` is $18.00, `500` is ¥500.

## Install the catalog

Open **Settings → Commerce** (Owners and Admins) and choose **Install catalog**, or call
`POST /v2/admin/commerce/catalog/install/` with a write key. It adds two collections:

| Collection | Fields |
|---|---|
| `products` | `title`, `slug`, `summary`, `description` (rich text), `images` (media, several), `image_alt`, `category` (a `product-categories` reference), `related` (product references), `status` (`active` or `archived`), `variants` |
| `product-categories` | `title`, `slug`, `description`, `image` |

Installing is idempotent: it returns `{ created, updated, installed, missing }`. If you already have a `products`
collection, the missing fields are added and nothing is removed; a collection that uses `name` and `image` keeps
them, and the commerce API reads them in place of `title` and `images`.

## Variants

`variants` is a repeater. Each variant is one thing a shopper can put in a cart:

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

## Edit products in the Admin UI

**Commerce → Products** in the sidebar opens the `products` collection. Create a product, add its variants, choose a
category and publish it. Only **published** products with status **active** and at least one valid variant are for
sale. Set a product to **archived** to stop selling it without deleting it: it drops out of the product list, and
carts that still hold it get an `ARCHIVED` problem from the quote.

Drafts, versions, scheduling and localized versions work as for other content (see
[Workflow, scheduling and versions](/docs/workflow-scheduling/) and [Localization](/docs/localization/)).

## List products on your site

The public commerce endpoints take a **read key**. Call them from your site's server.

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

`GET /v2/commerce/products/{slug}/` adds `description`, `related` products and the resolved `seo`. Both take
`locale`; the list also takes `category`, `page` and `page_size`. Use the variants for a variant picker and for
`Product` and `Offer` JSON-LD (see [Rendering SEO](/docs/seo/)).

With the clients:

```ts
const { data: products } = await loomwork.commerce.products({ category: 'single-origin' });
const product = await loomwork.commerce.productOrNull('guji-highlands'); // null when not for sale
```

```csharp
var products = await loomwork.Commerce.ProductsAsync(new ProductListOptions { Category = "single-origin" });
var product = await loomwork.Commerce.ProductOrNullAsync("guji-highlands");
```

Products are content, so the content webhooks (`collection_item.published`, `collection_item.all`, …) tell your site
when to refresh a product page. See [Webhooks](/docs/webhooks/).

## Sample catalogs

The sample sets ship with small catalogs: Ember & Oak's twelve coffees in two sizes and two grinds plus brewing gear,
Harbor Table's gift cards and cookbook, Relay's add-on packs, Wayfarer Journal's guidebooks and map prints, and
Northlight Studio's art prints. Load one from **Settings → Sample content**.

## Backups

The catalog travels with exports, backups and restores like any other content. Orders and payment credentials never
do. See [Backups, export and import](/docs/backups/).
