---
title: Localization
description: Add locales to an environment, write content per locale, read it with the locale parameter, and handle fallbacks and hreflang alternates.
updated: 2026-12-16
---

## Locales

Each environment has a list of locales and one default. Locale codes follow the usual formats: `en`, `fr`, `de`, `pt-BR`, `zh-CN`.

| Route | Purpose |
|-------|---------|
| `GET /v2/admin/locales/` | List locales and the default |
| `POST /v2/admin/locales/` | Add a locale |
| `PATCH /v2/admin/locales/default` | Change the default locale |
| `GET /v2/admin/locales/pages/{slug}`, `/posts/{slug}`, `/collections/{key}/items/{id}` | Which locales an item has |

Locales can be added but not removed, so published URLs never lose their translations by accident.

## Writing localized content

Every page, post and collection item stores one version per locale. Send `locale` with a write to create or update that locale's version:

```bash
curl -X PATCH "$LOOMWORK_API_URL/v2/pages/*/about/" \
  -H "Authorization: Bearer $LOOMWORK_WRITE_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{ "locale": "fr", "fields": { "title": "À propos" } }'
```

Each locale keeps its own versions, so translators can work without touching the default locale.

## Reading localized content

Pass `locale` on any read. With the clients, set a default locale on the client and override it per request:

```bash
curl "$LOOMWORK_API_URL/v2/pages/*/about/?locale=fr" -H "Authorization: Bearer $LOOMWORK_READ_TOKEN"
```

```ts
const cms = createClient({ baseUrl, token, locale: 'en' });
const about = await cms.pages.get('*', 'about', { locale: 'fr' });
```

```csharp
var about = await cms.Pages.GetAsync<AboutFields>("*", "about", new ReadOptions { Locale = "fr" });
```

## Fallbacks

When an item has no version in the requested locale, the API returns the default locale's version and marks it:

```json
{
  "data": {
    "slug": "about",
    "locale_fallback": true,
    "fields": { "title": "About us" }
  }
}
```

Decide per site whether to show fallback content, show a notice, or return 404 for untranslated pages.

## URLs and hreflang

A common pattern is the default locale at the root and other locales under a prefix: `/about` and `/fr/about`. The [`seo` block](/docs/seo/) (spec 039, in development) follows that pattern: canonical URLs for non-default locales get a `/{locale}` prefix, and `alternates` lists every locale of the item plus `x-default`, ready to render as `<link rel="alternate" hreflang="…">`.

## Feeds and search

Feeds and search take the same `locale` parameter, so a French blog can have its own RSS feed and search results.
