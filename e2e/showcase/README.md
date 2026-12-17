# Showcase end-to-end tests

Playwright tests for the **local** loomwork.link showcase started with `pnpm showcase:local`: the API, the
Admin UI, the www marketing site and the seven demo sites. They click through every site the way a visitor
would and record every individual check, so two runs can be compared check by check.

Nothing here starts, stops or changes the stack. The tests do write: each run sends a few form submissions
(marked "E2E Showcase Test", `e2e-showcase@example.com`) and switches the super admin's active tenant.

## Run

```bash
pnpm showcase:local                 # the stack (once, elsewhere)
pnpm install                        # @playwright/test for this package
pnpm test:showcase-e2e              # one run → e2e/showcase/results/run-<time>/
pnpm test:showcase-e2e:twice        # two runs, 12 min apart, then reports/compare-<date>.md
pnpm test:showcase-e2e:compare <run-a> <run-b>   # compare any two runs

# Or directly, for one project or test while working on the suite
cd e2e/showcase
RUN_ID=dev pnpm exec playwright test --project=forms
RUN_ID=dev E2E_CRAWL_CAP=20 pnpm exec playwright test --project=crawl -g "crawl dj"
E2E_FORMS_DRY_RUN=1 pnpm exec playwright test --project=forms   # fill forms but never submit
```

`scripts/run.mjs` runs every project, then `admin` on its own, so the Admin entries screens see the
submissions of the same run.

## Configuration

| Variable | Default | |
|---|---|---|
| `E2E_API_URL`, `E2E_ADMIN_URL`, `E2E_MEDIA_URL` | `http://localhost:3970`, `:3971`, `:10170` | |
| `E2E_WWW_URL`, `E2E_COFFEE_URL`, `E2E_TRAVEL_URL`, `E2E_RESTAURANT_URL`, `E2E_SAAS_URL`, `E2E_AGENCY_URL`, `E2E_DJ_URL`, `E2E_LAUNCH_URL` | `:4508`, `:4509`, `:4502` … `:4507` | site base URLs |
| `E2E_ADMIN_PASSWORD`, `E2E_VISITOR_PASSWORD` | read from `.showcase/local-stack.env` | never printed |
| `SHOWCASE_DIR` | the `.showcase` folder of this checkout or of the main worktree | |
| `E2E_CRAWL_CAP` | 250 | pages per site; links over the cap are still checked with HEAD/GET |
| `E2E_WORKERS` | 6 | |
| `E2E_CHANNEL` | bundled Chromium | e.g. `chrome` (H.264/AAC media) |
| `E2E_FORMS_DRY_RUN` | off | `1`: never submit |
| `E2E_RUN_GAP_SECONDS` | 720 | minimum time between the starts of the two runs |

## What is checked

| Project | What |
|---|---|
| `crawl` | Breadth-first from `/` through every same-origin link of each of the 8 sites: status < 400, no console or page errors, no failed requests to the stack, one `<h1>`, `<title>`, canonical, `og:title`, `og:description`, `<html lang>`, images decoded (naturalWidth > 0), media sources and downloads answer HEAD/GET, external links well-formed (never fetched); on demos every title ends with "(Loomwork demo)" and every page has the demo bar, on www none does. |
| `demo-marking` | The demo bar (wording, `role="note"`, link, signal yellow, top, compact, at most two lines on a 360 px phone, not dismissible), the fixed SAMPLE SITE badge (bottom-left, after scrolling, focus order, hidden in print), the "Fictitious, for demonstration only" notes on listings, the demo footer links and the "More demos" list (all other demos, not this one), www not marked, the demo gallery. |
| `forms` | Every `/contact`: renders, empty submit shows errors and moves focus, a real submission reaches its ending and arrives in the CMS (count +1, not spam). Harbor Table catering (steps, estimate, large-party ending), Northlight project brief, Halcyon Hart booking (booked date → "already booked", normal date → estimate ending, wedding-only add-on hidden), Volta test ride (dusk ending, routed to the Ashvale studio), www newsletter. |
| `commerce` | Each shop: listing and notice, variant picker (SKU, `?sku=`), Product JSON-LD, add to cart and the header badge, the cart (quote, subtotal, quantity, removal), an unknown SKU's problem, and the checkout area (demo notice, no provider buttons locally). |
| `features` | Halcyon Hart: video hero and reduced motion, persistent player across a client-side navigation, consent-gated Spotify/Mixcloud, `.ics`, press kit. Volta: colour switcher → pre-order `?sku=` and image, image sequence by keyboard, counters, reduced motion, no-JS. Ember & Oak `/fr`, Wayfarer gallery/map, Relay pricing. |
| `banners` | Notification banners (spec 061): Ember & Oak's site-wide dismissible notice (under the demo bar, above the header; dismissal kept in `localStorage`, no cookie, across navigation and reloads), Harbor Table's "Closed Mondays" only on `/reservations` (collapse/expand, `aria-expanded`, slim bar, remembered), Relay's maintenance warning (no buttons), none on www; without JavaScript the banner shows with no buttons; on a 360 px phone it fits and wraps. |
| `social` | Social links and sharing (spec 062): footer social links on every demo (a "Social media" nav, named links, `rel="me"`, 44 px, reserved `.example` placeholders, decorative icons), none on www; a share bar on a post in every demo whose links all carry the canonical URL, no scripts from social networks, "Copy link" once the script runs, links only without JavaScript; the full Open Graph / X card set on a post (article), a product (og:type product, price) and a Wayfarer destination (own image and alt, share bar). |
| `media` | Media metadata and discovery (spec 063): a product page and a post on Ember & Oak carry an `ImageObject` with `creditText` (a photo credited to its photographer), Halcyon Hart's home carries a `VideoObject` with name, description, thumbnail, content URL and upload date, and image entries in www's sitemap and in a demo's pages sitemap. |
| `admin` | Super admin: sign-in, tenant switcher (8 tenants), a demo tenant's pages, collections, media, forms (builder, pipeline, entries with this run's submissions), orders, commerce settings, audit log, sample content. Demo visitor: banner, no Loomwork tenant, masked entries and API answers, exports and writes refused, API keys screen. |
| `api` | `/health`, `/docs/`, `/openapi.json` (forms and commerce paths). |
| `a11y` | Basic rules on key pages: lang, one h1, image alt, labelled controls, named links and buttons, skip link. (axe-core is MPL-2.0, which this project doesn't use.) |

## Results

Each run writes `results/<run>/checks.ndjson` (one line per check: category, site, check, URL, pass/fail/skip,
evidence), `playwright.json` and screenshots of failed tests. `results/` is gitignored. `scripts/compare.mjs`
turns two runs into a Markdown report: counts per site and category, consistent failures, flaky checks and
skips.

## Safety

- Only the local stack and Cloudflare's Turnstile script are fetched; every other host (Spotify, Mixcloud,
  fonts, analytics) is blocked in the browser (`lib/fixtures.ts`). External links are checked by shape only.
- Traces and videos are off: they would record typed passwords. Evidence passes through `scrub()`, which
  removes the stack's secrets and API keys.
- Form submissions wait at least 6 seconds (faster ones are marked as spam) and stay within the API's
  rate limit of 5 per visitor per environment per 10 minutes.
- The Admin UI's tenant switch applies to every session of the user, including a browser where the super
  admin is signed in: after a run, the active tenant there is Harbor Table / Production.
