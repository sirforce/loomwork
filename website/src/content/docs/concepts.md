---
title: Concepts
description: Tenants, environments, users and roles, read and write API keys, and the content types Loomwork stores, explained in one page.
updated: 2026-12-23
---

## Tenants

A **tenant** is an organization using the installation: your company, or one of an agency's clients. Tenants are fully separate. Each has its own members, branding (logo and colours in the Admin UI), environments and content.

A **super admin** manages the whole installation: every tenant, every user, and system-wide reports.

## Environments

Every tenant has environments, by default **Development**, **Staging** and **Production**. Each environment is its own content space in the API:

- its own pages, posts, collections, media, webhooks, locales and settings;
- its own read and write API keys, which only ever see that environment's content.

Content written in Development is invisible in Production until you move it there, with [Copy and sync](/docs/copy-and-sync/) or by [exporting and importing a package](/docs/backups/). See [Environments and keys](/docs/environments-keys/) for how environments are provisioned.

## Users and roles

People sign in to the Admin UI with email and password or Google. Members have a role per tenant, and roles can differ per environment, so an editor can have full access in Development and read-only access in Production.

| Role | Can |
|------|-----|
| Owner | Full control of the tenant and its environments |
| Admin | Manage members, environments, API keys, the content model, webhooks and backups |
| Editor | Create, edit and publish content |
| Viewer | Read content in the Admin UI |

Changes made in the Admin UI and through the API are written to the **audit log**: who did it, what, where and when. Content bodies and secrets are never logged, and each tenant chooses how long entries are kept. See [Audit log and retention](/docs/audit-log/).

## API keys

Sites and apps authenticate with environment API keys. There are two kinds:

| Key | Prefix | Use it for |
|-----|--------|------------|
| Read | `cms_read_` | Fetching content from sites and apps |
| Write | `cms_write_` | Creating and changing content from scripts, imports and CI |

A write key can also read. Send a key as `Authorization: Bearer <key>` (recommended). A read key can also go in the `auth_token` query parameter; a write key is refused there. The API stores only a SHA-256 hash of each key.

Keep write keys on the server. Read keys return published content only; drafts (`preview=1`) need a write key (see [Preview mode](/docs/preview/)).

## Content types

Loomwork has three kinds of content, plus media and blog taxonomies.

### Pages and page types

**Pages** are for most of a site: landing pages, case studies, product pages. A **page type** is a schema (a list of fields) that pages of that type share, for example `case-study` with `client`, `hero_image` and `body`. Pages without a type are **single pages**; in URLs their type is written as `*`. Admins make page types, collections and the components they share under **Settings → Content model**, or through the API.

Pages support every field type, including components and repeaters. See [Content modeling](/docs/content-modeling/).

### Collections

**Collections** hold structured, reusable data: FAQs, team members, locations, menu items. A collection has a key (such as `faq`) and a schema. Items get numeric ids. Collections support every field type except components and are often referenced from pages.

### Blog posts

**Posts** have a fixed schema: title, slug, body (HTML), summary, featured image and alt text, SEO title and description, an **author**, **categories** and **tags**. Authors have a bio, a title and social links.

### Media

The **media library** stores images, video and files in object storage: Azure Blob Storage, or any S3-compatible service. Media gets a public URL you can use anywhere. See [Media and storage](/docs/media-storage/).

### Locales

An environment can have several locales (`en`, `fr`, `zh-CN` and so on), one of them the default. Each item stores a version per locale. See [Localization](/docs/localization/).

## Drafts, versions and publishing

Every page, post and collection item has a status, `draft` or `published`. Saving creates a version, and the version history lets you compare and restore earlier versions. Reads return published content unless you ask for drafts with `preview=1`.

Writes return `202 Accepted`. The content change is applied before that response returns; there is no `job_id`. Some follow-up work, such as webhook delivery, still happens in the background job worker.
