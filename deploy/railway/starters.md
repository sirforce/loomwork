# Starter sites on Railway

Each starter has a [`railway.json`](https://docs.railway.com/reference/config-as-code) (config as code):
build with the starter's `Dockerfile`, a health check, restart on failure and, in this repository, watch
paths so a push only redeploys the starters it touches. Railway config files can't hold variables, and a
one-click template is a saved Railway project, so the templates are made once in the Railway UI with the
steps below. The [Loomwork API itself](README.md) is a separate template.

| Starter | Config file (in this repository) | Health check | Port |
|---------|----------------------------------|--------------|------|
| Next.js | `/starters/nextjs/railway.json` | `/robots.txt` | `PORT` (Railway's) |
| Astro (Node server) | `/starters/astro/railway.json` | `/robots.txt` | `PORT` |
| Nuxt | `/starters/nuxt/railway.json` | `/robots.txt` | `PORT` |
| SvelteKit | `/starters/sveltekit/railway.json` | `/robots.txt` | `PORT` |
| ASP.NET Core | `/starters/aspnetcore/railway.json` | `/healthz` | set `PORT=8080` |

The `/robots.txt` checks render through the API, so a deploy only goes live when the site can read
content. A project made with `create-loomwork-site` has `railway.json` at its root pointing at its own
`Dockerfile`; Railway finds it without settings.

## Variables

| Variable | All starters | Template value |
|----------|--------------|----------------|
| `LOOMWORK_API_URL` | required | ask the deployer (or `https://${{api.RAILWAY_PUBLIC_DOMAIN}}` when the template includes the API) |
| `LOOMWORK_READ_TOKEN` | required | ask the deployer |
| `LOOMWORK_PREVIEW_TOKEN` | optional: draft preview | ask the deployer |
| `LOOMWORK_PREVIEW_SECRET` | preview links | `${{ secret(32) }}` |
| `LOOMWORK_WEBHOOK_SECRET` | revalidation webhook | `${{ secret(32) }}` |
| `SITE_URL` | canonical URLs, feeds | `https://${{RAILWAY_PUBLIC_DOMAIN}}` |

Per starter: Next.js `LOOMWORK_MEDIA_ORIGINS`, `LOOMWORK_PRERENDER` (`true` prerenders at build time; the
Dockerfile declares the API variables as build args, and Railway passes service variables to declared
`ARG`s); Astro `LOOMWORK_MEDIA_ORIGINS`, `LOOMWORK_CACHE_TTL`; Nuxt and SvelteKit `LOOMWORK_MEDIA_ORIGIN`
(singular: the public media origin, for their Content-Security-Policy); ASP.NET Core `PORT=8080`. The names
that differ between starters are listed in [starters/README.md](../../starters/README.md); each starter's
`.env.example` has its full list.

After the first deploy, add a webhook in the Admin UI (Settings → Webhooks) to
`https://<site>/api/revalidate` with the `LOOMWORK_WEBHOOK_SECRET` value, so published changes show at once.

## Making the one-click templates (Railway UI, once per starter)

1. **New Project → Deploy from GitHub repo**, pick the Loomwork repository.
2. Service **Settings → Config-as-code**: set the file path to `/starters/<framework>/railway.json`. Leave
   **Root Directory** empty: the starter Dockerfiles build from the repository root because they use the
   workspace client.
3. **Variables**: add the ones above (template values in the last column).
4. **Settings → Networking → Generate Domain** and deploy once to check it works.
5. Create a template from the project (Project **Settings**, or **Templates → New Template**), mark
   `LOOMWORK_API_URL` and `LOOMWORK_READ_TOKEN` as required, add a short description and publish.
6. Copy the template's deploy URL (`https://railway.com/new/template/<code>`, or the `/deploy/<name>`
   URL shown after publishing) and add a **Deploy on Railway** button with it to the "Deploy on Railway"
   section of the starter's README. No template is published yet, so a README must not show a button
   before this step.

Optional: a template with both the Loomwork services ([README.md](README.md)) and a starter, wiring
`LOOMWORK_API_URL` to the gateway's domain, gives a full CMS plus site in one click; the read key still
has to be created in the Admin UI after the first boot.

The `railway.json` files are the ones the loomwork.link demo sites deploy with
([loomwork-link.md](loomwork-link.md)). The one-click template steps above have not been carried out yet, and
the UI steps may be worded differently in Railway's current dashboard.
