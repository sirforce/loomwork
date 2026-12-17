---
{
  "title": "Seven live demos, one CMS",
  "author": "loomwork-team",
  "categories": ["announcements"],
  "tags": ["demos", "starters", "sample-content"],
  "published_at": "2026-12-17T12:00:00.000Z",
  "summary": "A coffee roaster, a travel magazine, a restaurant, a SaaS app, a design studio, an event DJ and an e-bike launch: seven fictional businesses on one Loomwork installation.",
  "featured_image": "media:how-step-4-deliver-light.webp",
  "featured_image_alt": "Illustration: content delivered over the API to a website, an app and an AI agent",
  "seo": {
    "title": "Seven live demos, one CMS",
    "description": "Seven fictional businesses on five frameworks (Next.js, Astro, Nuxt, SvelteKit and ASP.NET Core), all served by one Loomwork installation.",
    "og_image": "media:how-step-4-deliver-light.webp",
    "og_image_alt": "Content delivered to many sites",
    "schema_type": "BlogPosting"
  }
}
---
The fastest way to judge a CMS is to look at sites built on it. So there are seven:

- **[Ember & Oak Coffee](https://coffee.loomwork.link)** on Next.js: a shop with a cart and test checkout, brew guides, café locations and French translations.
- **[Wayfarer Journal](https://travel.loomwork.link)** on Astro: long-form travel stories, destinations and itineraries.
- **[Harbor Table](https://restaurant.loomwork.link)** on Nuxt: a menu with dietary flags, events and a catering form.
- **[Relay](https://saas.loomwork.link)** on SvelteKit: features, pricing, a changelog and how-to guides.
- **[Northlight Studio](https://agency.loomwork.link)** on ASP.NET Core: case studies, services, team and careers.
- **[Halcyon Hart](https://dj.loomwork.link)** on SvelteKit: an event DJ with a video hero, a mix player that keeps playing across pages, an events calendar and bookings.
- **[Volta One](https://launch.loomwork.link)** on Astro: an e-bike launch with parallax, scroll-driven animation, an exploded view and pre-orders.

Every business is made up, and every site says so. Nothing can be bought or booked: the shops run their checkout in the payment providers' test modes, and buttons that would take your money explain that they're a demo.

## One installation, one tenant per site

Each demo reads its own tenant's Production environment with its own read key, and one more tenant holds this website. That is the multi-tenant model doing its job: one API, one Admin UI, one database server, and content that never leaks between tenants.

## Look behind them

A read-only visitor login for the Admin UI is part of the launch plan (spec 058), so you can see how each demo is modeled without being able to change it. When it's open, the [demos page](/demos/) shows how to sign in; until then, [ask us for access](/contact/).

## Take one home

Every demo is a package you can [download](/samples/) and import into your own Loomwork, and `npx create-loomwork-site` scaffolds any starter with any sample set:

```bash
npx create-loomwork-site my-site --framework astro --sample harbor-table --yes
```
