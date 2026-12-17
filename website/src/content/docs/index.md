---
title: Loomwork developer guide
nav: Overview
description: How Loomwork works and how to build sites and apps on it, from a one-command local install to production deployment.
updated: 2026-12-16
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

## Status

Loomwork is pre-1.0. The content APIs, environments and keys, media storage, webhooks, localization, version history, scheduling, and export, backup and restore are implemented. Some parts are still being built, and their pages say so:

- **SEO, sharing and structured data** (the `seo` block, `/v2/seo/*` routes, redirects) are in development (spec 039). The guide describes the specified behaviour.
- **Starter sites** for five frameworks and **cloud deployment templates** are planned.
- **Admin UI screens** for schema editing, workflow, scheduling, version history and preview links are planned; those features are API-first today.

## Get help

Questions, bugs and ideas go to [GitHub issues](https://github.com/sirforce/loomwork/issues). Report security problems privately: see [Security hardening](/docs/security/).
