# Product Hunt kit

Draft only; nothing has been submitted. Check Product Hunt's current listing rules and
image sizes before scheduling.

## Name

Loomwork

## Tagline (≤ 60 characters)

Primary: **Open-source headless CMS with real environments** (47)

Alternatives:
- Self-hosted headless CMS for every client you run (49)
- Weave your content. Ship it anywhere. (37)
- A headless CMS in one command. Open source. (43)

## Description (≤ 260 characters)

> Loomwork is an open-source headless CMS you host yourself. One install runs many
> clients, each with isolated dev, staging and production environments. Workflow,
> scheduling, backups and a REST API with TypeScript and .NET clients. Starts with
> one command.

(255 characters; re-count after any edit.)

## Topics

Open Source · Developer Tools · Content Management · [[OWNER: pick from PH's current list]]

## Links

- Website: loomwork.link [[OWNER: confirm live]]
- GitHub: [[OWNER: public repo URL]]

## Pricing

Free (open source, AGPL-3.0). Commercial license available.

## Maker comment

Hi Product Hunt 👋 I'm [[OWNER: name]], and I made Loomwork.

I build and run websites for clients, and I wanted one place to keep all of their
content, with a real staging step before anything goes live. So I built a headless CMS
around that idea and released it under the AGPL-3.0, with MIT clients and starters.

**What you get today**
- Many clients (tenants) in one install, each with development, staging and production
  environments: separate content, keys and roles
- Page types, collections and blog posts, with a rich-text editor and localization
- Version history, scheduling, approval workflows and preview links
- One file format for backups, exports and imports
- Media on Azure Blob or any S3-compatible storage
- A REST API with an OpenAPI reference, and TypeScript and .NET clients
- `docker compose up` runs it all locally

**What's coming**
It's version 0.1. Next up: SEO, Open Graph and structured data in the content model, then
starter sites for Next.js, Astro, Nuxt, SvelteKit and ASP.NET Core, then deploy guides.

I'd love to hear what you'd build with it, and what's missing.

## Gallery (shot list)

Size: 1270 × 760. The cover is ready; the rest need capturing from a local install after
the rebrand, using demo content only (no real names or emails; crop the signed-in user).

| # | Image | Source | Caption |
|---|---|---|---|
| 1 | Cover | `marketing/assets/png/producthunt-1270x760.png` (ready) | The open-source CMS that holds it all together |
| 2 | Terminal: `docker compose up` ending in the "Loomwork is ready" banner (password blurred) | Capture | One command to a running CMS |
| 3 | Environments page for the Demo tenant: Development, Staging, Production with keys | Capture: Settings → Environments | Every client gets dev, staging and production |
| 4 | Page editor with typed fields and the rich-text editor | Capture: Content → Pages → an item | Structured content, edited in one place |
| 5 | Workflow / scheduling on an item | Capture | Approvals and scheduling built in |
| 6 | Backups & transfer page with an import dry-run report | Capture: Settings → Backups & transfer | One format for backup, export and import |
| 7 | API reference at `/docs` | Capture: `http://localhost:3800/docs` | A REST API with an OpenAPI reference |
| 8 | Code: `@loomwork-cms/client` reading posts | Code screenshot on Night background | Typed clients for TypeScript and .NET |
| 9 | SEO tab with search and share previews | **Only after spec 039 ships** | Search and sharing, built into the content |

Thumbnail (240 × 240): `brand/logo/app-icon.svg` rendered to PNG.

## Launch-day notes

- Ask people you know to check it out, but don't ask for upvotes; PH penalizes it.
- Reply to every comment that day.
