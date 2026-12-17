# 052: Launch, live demos and a dogfooded website

Status: in progress (December 2026)

## Goal

Put Loomwork in public. www.loomwork.link runs on Loomwork itself, and five demo sites show the starters with the
sample content on subdomains. Every site has a contact form, privacy-friendly analytics and clear notices. The
repository becomes public.

## Decisions (Brent, 17 Dec 2026)

| Topic | Decision |
|---|---|
| Hosting | Railway: one new project for the CMS (API, worker, Admin UI, Postgres, Valkey) and all six sites. Media in Cloudflare R2. |
| DNS | Cloudflare (loomwork.link). |
| Demos | coffee (Ember & Oak, Next.js), travel (Wayfarer Journal, Astro), restaurant (Harbor Table, Nuxt), saas (Relay, SvelteKit), agency (Northlight Studio, ASP.NET Core). Indexed by search engines, with a clear demo notice. |
| www | Marketing content (home, features, pricing, blog, community) lives in a "Loomwork" tenant. The developer guide stays Markdown in the repo, versioned with the code. |
| Contact | Every site: a form, Cloudflare Turnstile, delivered by Resend to info@loomwork.link. |
| Analytics | One PostHog project, "Loomwork", in PostHog's cookieless mode (`cookieless_mode: 'always'`, with Cookieless tracking on in the project settings), so no consent banner is needed. A `site` property on every event. |
| Notices | Demo banner and footer on demos; on every site, "Built with Loomwork", the AGPL-3.0 source link, and a link to https://brentferree.com/loomwork. |
| Repo | The private repo is renamed `sirforce/loomwork-archive`. `sirforce/loomwork` is published fresh, starting from one initial commit. |

## Hostnames

| Host | Service |
|---|---|
| `www.loomwork.link` (apex redirects here) | website (Astro, server output, Node) |
| `cms.loomwork.link` | Admin UI |
| `api.loomwork.link` | CMS API (and `/docs`) |
| `coffee.`, `travel.`, `restaurant.`, `saas.`, `agency.loomwork.link` | the five starters |
| `media.loomwork.link` | R2 public bucket |

## 1. Forms API (CMS feature)

Sites, including static ones, submit forms through the CMS, so mail delivery, spam checks and storage live in
one place.

`POST /v2/forms/:form/submissions/` takes a read or write key. Body (JSON):

```json
{
  "name": "Ada", "email": "ada@example.com", "message": "Hello",
  "fields": { "company": "optional extra fields, strings only" },
  "page_url": "https://coffee.loomwork.link/contact/",
  "turnstile_token": "<from the widget>",
  "website": ""
}
```

- `form` is a slug (`contact` and so on), `[a-z0-9-]{1,40}`.
- `email` is required and valid. `message` is required, 1 to 5,000 characters. `name` is up to 200 characters.
  `fields` has up to 20 keys, each value a string of up to 1,000 characters.
- **Honeypot:** a non-empty `website` is accepted with 202 but neither stored nor sent.
- **Turnstile:** when `TURNSTILE_SECRET_KEY` is set, the token is verified with Cloudflare
  (`challenges.cloudflare.com/turnstile/v0/siteverify`), passing the client IP. A missing or failed token returns
  `403 TURNSTILE_FAILED`. When the key is unset (local development), verification is skipped.
- **Rate limit:** 5 submissions per IP per 10 minutes per environment, and `429` above that.
- **Storage:** a `FormSubmission` row (organization, form, name, email, message, fields, page URL, user agent,
  created at, notified at, notify error). The IP is not stored.
- **Notification:** when `RESEND_API_KEY` is set, an email goes to the environment's
  `settings.forms.notify_to` (falling back to `FORMS_NOTIFY_TO`). It is sent from `FORMS_FROM`, with
  Reply-To set to the submitter. The subject is `[<site name>] <form> from <name or email>`. The body is plain
  text and includes the page URL. A failed send is recorded and does not fail the request.
- **Response:** `202 { "data": { "received": true } }`.
- Admin: `GET /v2/admin/forms/submissions/?form=&page=` (write key) lists submissions, newest first.

Clients: `@loomwork/client` `forms.submit(form, body)`; `Loomwork.Client` `Forms.SubmitAsync(form, body)`.

## 2. robots.txt rules

`settings.site.robots` is `{ rules: [{ user_agent, allow: string[], disallow: string[] }], extra: string }`.
Rules are written after the default group, and `extra` is appended verbatim (with control characters stripped).
`noindex` still wins. The Admin UI SEO settings page edits these.

## 3. Starters (all five)

Server-side env vars, all optional (unset means the feature is off):

| Variable | Purpose |
|---|---|
| `LOOMWORK_DEMO` | `true` turns on the demo banner and demo footer text |
| `TURNSTILE_SITE_KEY` | public site key for the widget |
| `POSTHOG_KEY`, `POSTHOG_HOST` | analytics (host defaults to `https://us.i.posthog.com`) |
| `LOOMWORK_SITE_ID` | value of the PostHog `site` property (for example `coffee`) |

- **Demo bar** (revised 17 Dec 2026): unmistakable, but compact, so it doesn't push the design down. It is the same
  on every demo, in Loomwork's demo colours, not the sample brand's.
  - **Size and colours:** a slim strip across the top, about 36 px high (two lines at most on small phones), with
    a high-visibility background (signal yellow `#FFD60A` with near-black text `#111`, contrast well above WCAG
    AA) and a thin diagonal-stripe edge so it can't be mistaken for part of the sample's design.
  - **Text:** "**DEMO** · <site name> is a fictional business. Nothing here is real or for sale. · Built with
    Loomwork →", linking to https://www.loomwork.link. It is not dismissible and has `role="note"`.
  - **Badge:** a small fixed "SAMPLE SITE" pill in the bottom-left corner stays visible while scrolling. It
    links to the same page, has the same colours, stays out of the way of content and controls, can't be
    focused before the main content, and is hidden in print.
  - **Unchanged:** the "(Loomwork demo)" title suffix, the JSON-LD description, the inline "Fictitious, for
    demonstration only" notices, and the demo footer text.
  - **Interlinks:** the demo footer links to www.loomwork.link, the demo gallery (www.loomwork.link/demos/), the
    source code, and Brent's project page (https://brentferree.com/loomwork). Every demo links to the others
    through a small "More demos" list in the footer, built from the showcase manifest or an env list
    `LOOMWORK_DEMO_LINKS`.
- **Notices where a real business would take action:** product and price listings, menus, booking and reservation
  calls to action, sign-up and pricing plans, and job or event listings carry a short inline note: "Fictitious,
  for demonstration only". Buttons that would buy, book or sign up don't pretend to work. They lead to a page
  explaining it is a demo.
- **Page titles** on demos end with "(Loomwork demo)", and the site's JSON-LD organization description says it is
  a fictitious demo business. Search results and shared links then show it too.
- **Footer:** "Built with Loomwork" (to https://www.loomwork.link), "Source code (AGPL-3.0)" (to the repo), "Made by
  Brent Ferree" (to https://brentferree.com/loomwork), and links to Contact and Privacy.
- **`/contact`:** the form (name, email, message, hidden honeypot, Turnstile widget). It posts to the site's own
  server route, which calls the CMS forms API with the server-held key, so keys never reach the browser. There's
  a success message and accessible errors. On demos it says messages go to the Loomwork team, not the fictional
  business.
- **`/privacy`:** what is collected (cookieless PostHog page views and basic events, contact submissions stored in
  the CMS and emailed, Turnstile), what isn't (no cookies, no ad tracking, no selling), retention, and the contact
  address info@loomwork.link.
- **PostHog:** loaded only when `POSTHOG_KEY` is set, with `cookieless_mode: 'always'`, `persistence: 'memory'`, `person_profiles:
  'identified_only'`, `capture_pageview: true` (client-side navigations too), and a `site` super property.
- **Astro** gains the Node adapter for the one on-demand contact route. Pages stay prerendered.

## 4. Website (dogfooding)

- Astro switches to Node server output. Marketing pages and the blog come from the "Loomwork" tenant's
  Production environment through `@loomwork/client`, cached in memory (5 minutes), with revalidation through a
  signed webhook.
- If the CMS is unreachable, the build fails loudly, and at runtime the last good copy is served.
- `samples/loomwork-site/` is the website's content as a sample set, so a fresh install can load it.
- Contact, privacy, PostHog and the brentferree.com link work as on the starters.

## 5. Infrastructure

The Railway project `loomwork`:
- Postgres (`cms_content` and `cms_admin` databases), Valkey, `api`, `worker`, `admin`, and migration and
  bootstrap jobs;
- six web services, each built from the repo's Dockerfiles.

Outside Railway:
- Cloudflare: an R2 bucket `loomwork-media` (custom domain `media.`), one Turnstile widget with all six hostnames,
  and the DNS records.
- Resend: sending from the existing verified domain, as `Loomwork Forms <forms@updates.brentferree.com>`, because
  the plan's domain slots are full. Move to loomwork.link later.

Secrets (Resend key, Turnstile secret, R2 keys) are entered by Brent.

## Tests

- **API:** unit tests (validation, honeypot, Turnstile client, Resend client, robots builder) and DB tests
  (storage, admin list, rate limit, notify recorded).
- **Clients:** `forms.submit`.
- **Starters:** unit tests for the banner, footer, contact handler (Turnstile token passed through, errors mapped)
  and PostHog config, plus smoke tests for `/contact` and `/privacy`.
- **Website:** content mapping from CMS responses.

## Lighthouse scores in the marketing (decision, December 2026)

The sample sites' Lighthouse scores go on www and in the marketing kit to show that high scores are achievable
with Loomwork. Only reports from the Railway-hosted sites are used: after deployment, run
`pnpm showcase:lighthouse` (public hosts), and publish the scores with the date measured. Local runs
(`--local`) are for development only and never published.
