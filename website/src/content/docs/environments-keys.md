---
title: Environments and API keys
nav: Environments and keys
description: How environments are provisioned with isolated content and their own keys, and how to create, rotate, extend and revoke API keys without downtime.
updated: 2026-12-23
---

## Provisioning

Creating an environment in the Admin UI does three things:

1. creates a matching **organization** in the CMS API, its own content space;
2. creates a **read key** and a **write key** for it;
3. registers both keys with the API, which stores only their SHA-256 hashes.

The Admin UI keeps an encrypted copy of each key (AES-256-GCM, with a key derived from `KEY_ENCRYPTION_SECRET`) so it can use it for its own requests to the API. A key's value is shown once, when it is created; after that the Admin UI shows only its first characters. The Admin UI talks to the API's provisioning routes (`/v2/internal/*`) with a shared `PROVISIONING_SECRET`; set the same value on both.

If you upgrade an installation whose environments predate provisioning, run `pnpm --filter admin provision:backfill` once.

## Isolation

Content is scoped to an environment by the key that reads or writes it. There is no way for a key to see another environment's pages, posts, collections, media records, webhooks or backups. This is covered by tests, including an end-to-end check that content created in one environment is invisible in another.

## Managing keys

Admins and owners manage keys in **Settings → API Keys**. You can create additional named keys, for example one per site or per CI job, so you can revoke one without affecting the others.

## Rotating keys without downtime

Each key can have a **secondary** key with the same permissions:

1. **Generate a secondary key.** It is valid for a grace period (7 days by default).
2. **Deploy it** to your site or app.
3. **Rotate.** The secondary becomes the primary and the old primary stops working.

If you need longer, **extend** the secondary by 1 to 90 days. A secondary that is never promoted expires on its own. Every step is written to the audit log.

## Setting a key's value

When you migrate a site from another system, you may want to keep the token your site already uses. A super admin can set an explicit key value for any environment, as long as it uses the `cms_read_` or `cms_write_` format followed by 32 hexadecimal characters.

## Good practice

- Give every site and job its own key, named after it.
- Keep write keys on servers and in CI secrets only.
- Use Development keys locally and Production keys only in production deployments.
- Rotate keys when people leave, and on a schedule.
