---
title: Analytics and consent
nav: Analytics
description: Turn on cookieless PostHog, Plausible, Google Analytics 4 or Google Tag Manager in any starter, with a consent banner only when it is needed.
updated: 2026-12-17
---

The starters have pluggable analytics. Set an environment variable on your site and the provider loads; set none and
nothing loads. Analytics are a site setting, not CMS content: there is nothing to configure in the Admin UI, and the
CMS API never sees your visitors' analytics.

Form funnels (views, starts, completions) are counted separately by the CMS for the form reports; see
[Forms](/docs/forms/#reports-and-exports).

## Choose a provider

| Provider | Variables | Cookies | Consent banner |
|---|---|---|---|
| PostHog (cookieless mode) | `POSTHOG_KEY`, optional `POSTHOG_HOST` (default `https://us.i.posthog.com`) | None | No |
| Plausible | `PLAUSIBLE_DOMAIN` (one domain or a comma-separated list), optional `PLAUSIBLE_SRC` for a self-hosted script | None | No |
| Google Analytics 4 | `GA4_MEASUREMENT_ID` (`G-…`) | Yes, after consent | Yes |
| Google Tag Manager | `GTM_CONTAINER_ID` (`GTM-…`) | Depends on your tags, after consent | Yes |

You can turn on more than one. `LOOMWORK_SITE_ID` (letters, digits, `-` and `_`, up to 40 characters) adds a `site`
property to every event, so several sites can share one project.

The variables have the same names in every starter (no framework prefix): they are read on the server at run time and
only the public parts reach the browser, so you can change them without a rebuild. In the ASP.NET Core starter they
are configuration keys with the same names. A value in the wrong format is ignored.

### PostHog

PostHog runs in its cookieless mode: `cookieless_mode: 'always'`, in-memory persistence, no session recording, no
autocapture, page views on navigation, and person profiles only for identified users. In your PostHog project, turn
on **Settings → Web analytics → Cookieless tracking**, or PostHog drops the events.

### Google Analytics 4 and Tag Manager

These set cookies, so the starters use Google Consent Mode v2: everything starts denied, the scripts load only after
the visitor accepts, and accepting grants analytics and functionality storage only (advertising storage stays
denied). Withdrawing consent tells Google and reloads the page without the scripts; the ASP.NET Core starter also
clears Google's cookies.

## The consent banner

The banner appears only when GA4 or GTM is on. The visitor's choice is stored in a first-party cookie, and a "Cookie
settings" link in the footer reopens the banner. The ASP.NET Core starter's banner works without JavaScript
(`POST /consent`).

| Starter | Cookie | Values | Lifetime |
|---|---|---|---|
| Next.js, Astro | `loomwork_consent` | `granted`, `denied` | 1 year |
| Nuxt, SvelteKit | `lw_consent` | `granted`, `denied` | 180 days |
| ASP.NET Core | `loomwork_consent` | `accepted`, `rejected` | 180 days |

## Track your own events

| Starter | Call |
|---|---|
| Next.js, Astro | `track(event, props)` from `lib/loomwork/analytics`, or `window.loomwork.track(event, props)` |
| Nuxt, SvelteKit | The tracker from `shared/loomwork/analytics-browser.ts` (`createTracker`) |
| ASP.NET Core | `window.loomworkTrack(event, props)`, or a `data-track="name"` attribute on an element |

Events sent before a provider has loaded are queued. The starters already track:

| Events | When |
|---|---|
| Form views, starts and submissions, with `{ form: <key> }` | Next.js and Astro: `form_viewed`, `form_started`, `form_submitted`. Nuxt, SvelteKit and ASP.NET Core: `form_view`, `form_start`, `form_submit`. |
| `view_item`, `add_to_cart`, `remove_from_cart`, `view_cart`, `begin_checkout`, `purchase` | Commerce, mapped to each provider's own ecommerce events (GA4 ecommerce, PostHog's product and order events, Plausible goals with revenue) |
| `share` | A visitor shares a post with the share bar (see [Social links and sharing](/docs/social/)) |

The form event names differ between starters today; use the names of your starter when you build funnels.

## Privacy page

Each starter generates its privacy page from the providers that are on: it names each one, says whether cookies are
set, and explains the consent choice. It also contains a contact address and an operator name. Replace those with your
own before you go live.

## Content Security Policy

The JavaScript starters send no Content Security Policy by default; if you add one, allow the provider's script and
connect origins. The ASP.NET Core starter sends one and adds each provider's origins automatically: PostHog's host and
its assets host, Google's tag and analytics hosts for GA4 and GTM (and a frame for GTM), and the Plausible script's
origin.

## Turnstile

`TURNSTILE_SITE_KEY` is served with the same public site configuration, for spam protection on forms. See
[Forms](/docs/forms/#spam-protection-and-limits).
