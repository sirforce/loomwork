# Demo video: script and storyboard

Two pieces: a 90-second demo for the website, social and Product Hunt, and a 5-minute
walkthrough for the docs and YouTube.

**Recording notes**

- Record on a fresh clone with `docker compose up`, using the Demo tenant and the sample
  content pack (spec 044) once it exists. Until then, create a few realistic demo items by
  hand (fictional business, no real names).
- Record after the rebrand; the admin should say Loomwork, not an older name.
- Hide personal data: blur the generated password, use `admin@loomwork.local`, crop any
  real names from the header.
- 1920×1080, browser at 125% zoom, dark terminal on Night `#14162B`. Captions on (most social
  video plays muted).
- Scenes marked **(after 039)** or **(after 043)** need features still in development. Until
  they ship, use the fallback in the table, or record those scenes later.

## 90-second demo

Total: 90 s. Voiceover is about 210 words.

| # | Time | Scene | On screen | Voiceover | Duration |
|---|---|---|---|---|---|
| 1 | 0:00 | Title | Night background, Weave mark animates in (threads weave in), "loomwork" wordmark; tagline "Weave your content. Ship it anywhere." | "This is Loomwork: an open-source headless CMS you run yourself." | 5 s |
| 2 | 0:05 | One command | Terminal: `docker compose up`; sped-up logs; the "Loomwork is ready" banner (password blurred) | "One command starts everything: the database, storage, the API, a worker and the admin. It even prints your sign-in." | 10 s |
| 3 | 0:15 | Sign in | Admin sign-in page → dashboard | "Sign in, and you're ready to go." | 5 s |
| 4 | 0:20 | Environments | Settings → Environments for the Demo tenant: Development, Staging, Production, each with keys. Highlight each row. | "Every client gets development, staging and production environments. Each one has its own content and its own API keys, so staging never touches production." | 13 s |
| 5 | 0:33 | Content | Content → Pages → open a page: typed fields, rich-text editor; then a post with version history and the schedule control | "Model pages, posts and collections. Editors get rich text, version history, scheduling and approvals." | 12 s |
| 6 | 0:45 | SEO tab **(after 039)** | Open the SEO tab: search result preview, share preview, checklist. *Fallback until 039: show a preview link being created and opened instead; VO: "Share drafts with a preview link before they go live."* | "Search and sharing metadata live with the content, with previews of how it looks in search and social." | 10 s |
| 7 | 0:55 | Backups and export | Click **Export** on a page → Settings → Backups & transfer in Production → import with dry run → report → import | "When it's ready, export it from staging and import it into production, with a dry run first. Backups use the same format." | 13 s |
| 8 | 1:08 | API | `curl` to `/v2/posts/` with a read key; JSON response; flash of the `/docs` reference | "Your sites read it all over a REST API, with typed clients for TypeScript and .NET." | 8 s |
| 9 | 1:16 | Starter site **(after 043)** | Starter site home page and a blog post rendered from the same content. *Fallback until 043: a tiny page in a code editor using `@loomwork-cms/client`, then the page in a browser.* | "Use any framework you like." | 6 s |
| 10 | 1:22 | End card | Mark + wordmark, "Open source · AGPL-3.0", "loomwork.link", repo URL placeholder | "Loomwork. Weave your content. Ship it anywhere." | 8 s |

### Voiceover (continuous, for recording)

> This is Loomwork: an open-source headless CMS you run yourself.
> One command starts everything: the database, storage, the API, a worker and the admin.
> It even prints your sign-in.
> Sign in, and you're ready to go.
> Every client gets development, staging and production environments. Each one has its own
> content and its own API keys, so staging never touches production.
> Model pages, posts and collections. Editors get rich text, version history, scheduling and
> approvals.
> Search and sharing metadata live with the content, with previews of how it looks in search
> and social. *(until 039: Share drafts with a preview link before they go live.)*
> When it's ready, export it from staging and import it into production, with a dry run
> first. Backups use the same format.
> Your sites read it all over a REST API, with typed clients for TypeScript and .NET.
> Use any framework you like.
> Loomwork. Weave your content. Ship it anywhere.

Music: [[OWNER: choose a track with a license that allows this use; keep it under the voice.]]

## 5-minute walkthrough (outline)

| Part | Time | Content |
|---|---|---|
| 1. What Loomwork is | 0:00 to 0:30 | Headless, self-hosted, open source (AGPL-3.0, MIT clients); who it's for (developers, agencies, content teams); version 0.1 and what's still coming |
| 2. Install | 0:30 to 1:15 | Clone; `docker compose up`; what each service is; the ready banner; `.env` for ports; the "local only by default" secrets warning |
| 3. Tenants and environments | 1:15 to 2:00 | The Demo tenant; Development/Staging/Production; API keys per environment (create, read vs. write, rotation); roles per environment on the Team page; tenant branding |
| 4. Content | 2:00 to 3:00 | Page types and a page with components; a collection (FAQ); a blog post with author and tags; rich text; localization; version history and restore; scheduling; a workflow stage; a preview link |
| 5. SEO and sharing **(after 039)** | 3:00 to 3:30 | SEO tab, previews, checklist; site SEO settings; robots.txt and `llms.txt`. *Until 039: skip, or say it's coming and show the spec.* |
| 6. Moving content | 3:30 to 4:10 | Export one item; import into Production with dry run and merge; create and download a backup; restore preview |
| 7. Delivering content | 4:10 to 4:45 | `/docs` reference; `curl`; TypeScript client snippet; webhooks for rebuilds; storage driver setting |
| 8. Wrap-up | 4:45 to 5:00 | Roadmap (SEO, starters, deploy guides); how to contribute; repo and site links |
