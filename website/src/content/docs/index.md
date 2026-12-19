---
title: Loomwork developer guide
nav: Overview
description: How Loomwork works and how to build sites and apps on it, from a one-command local install to production deployment.
updated: 2026-12-17
---

Loomwork is an open-source, self-hosted headless CMS. The server is licensed under the AGPL-3.0; the clients and starters you build sites with are MIT. Editors work in the **Admin UI**; your sites and apps read content from the **CMS API** over REST. One installation can serve many organizations (tenants), and each tenant has separate **Development**, **Staging** and **Production** environments with their own content and API keys.

## What you get

| Part | What it is | Built with |
|------|------------|------------|
| CMS API (`api/`) | REST API for pages, blog posts, collections and media, plus webhooks, versions, scheduling and export | Fastify, PostgreSQL (Prisma), BullMQ jobs on Valkey |
| Job worker | Webhook delivery, scheduled publishing, media processing, cleanup | Same codebase, `worker` process |
| Admin UI (`admin/`) | Tenants, environments, users and roles, API keys, content editing, media, webhooks, backups, audit log | Next.js, BetterAuth, shadcn/ui |
| Clients (`packages/`) | TypeScript client and .NET client with head-tag helpers | No runtime dependencies (TypeScript); .NET 8+ |

## Start here

1. **[Quick start](/docs/quick-start/)**: run everything with `docker compose up`.
2. **[Concepts](/docs/concepts/)**: tenants, environments, keys and content types.
3. **[Delivery API](/docs/delivery-api/)**: fetch content with curl, the TypeScript client or the .NET client.
4. **[Rendering SEO](/docs/seo/)**: put the API's resolved `seo` block into your page `<head>`.
5. **[Deploying](/docs/deploying/)**: what a production installation needs.

## Find a topic

| Group | Pages |
|-------|-------|
| Content | [Content modeling](/docs/content-modeling/), [Localization](/docs/localization/), [Media and storage](/docs/media-storage/), [Workflow, scheduling and versions](/docs/workflow-scheduling/) |
| Forms and commerce | [Forms](/docs/forms/), [Products](/docs/products/), [Checkout and payments](/docs/commerce/), [Orders](/docs/orders/) |
| Site settings | [Rendering SEO](/docs/seo/), [Sitemaps, robots.txt and llms.txt](/docs/sitemaps-robots-llms/), [Social links and sharing](/docs/social/), [Banners](/docs/banners/), [Themes](/docs/themes/), [Analytics](/docs/analytics/) |
| Delivery | [Delivery API](/docs/delivery-api/), [API reference](/docs/api-reference/), [Preview](/docs/preview/), [Webhooks](/docs/webhooks/) |
| Operating | [Environments and keys](/docs/environments-keys/), [Team and roles](/docs/team-roles/), [Audit log](/docs/audit-log/), [Backups](/docs/backups/), [Deploying](/docs/deploying/), [Security](/docs/security/) |
| Build | [CLI tools](/docs/cli/), [Build with AI agents](/docs/build-with-ai/), [Contributing](/docs/contributing/) |

## Status

Loomwork 1.0 ships the content APIs, environments and keys, media storage, webhooks, localization, version history, scheduling, SEO and structured data, forms, commerce, site themes, banners, the audit log, and export, backup and restore. Starter sites cover Next.js, Astro, Nuxt, SvelteKit and ASP.NET Core. Deployment templates are in [`deploy/`](https://github.com/sirforce/loomwork/tree/main/deploy). The [features](/features/) page marks what is available and what is only partly available.

Still planned (API exists or is reserved; Admin UI screens are not ready yet):

- schema modelling UI for page types and collection schemas;
- Admin UI screens for approval workflows, bulk operations, scheduling, version history and preview links. Their APIs work today: see [Workflow and scheduling](/docs/workflow-scheduling/) and [Preview mode](/docs/preview/).

## Get help

Questions, bugs and ideas go to [GitHub issues](https://github.com/sirforce/loomwork/issues). Report security problems privately to [info@loomwork.link](mailto:info@loomwork.link); see [Security hardening](/docs/security/).
