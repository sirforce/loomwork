---
title: API reference
description: Every Loomwork API server ships interactive reference docs at /docs and its OpenAPI 3.1 document at /openapi.json and /openapi.yaml.
updated: 2026-12-23
---

The CMS API documents itself. Every route is described with an OpenAPI 3.1 schema, so the reference always matches the server you're running.

## Interactive reference

Open `/docs` on your API server. Locally that's `http://localhost:3800/docs`.

The reference lists every route grouped by area (pages, posts, collections, media, feeds, versions, scheduling, admin routes and more), with parameters, request bodies and response schemas. You can paste a key and send requests from the page, and copy examples for several languages.

The API server also serves:

| Path | What |
|------|------|
| `/docs` | Interactive reference |
| `/docs/errors` | Error codes and what they mean |
| `/docs/sdk-examples` | Request examples in several languages |
| `/openapi.json` | The OpenAPI 3.1 document as JSON |
| `/openapi.yaml` | The same document as YAML |
| `/health`, `/health/ready` | Liveness and readiness checks |
| `/metrics` | Prometheus metrics |

What changed between versions is in [`CHANGELOG.md`](https://github.com/sirforce/loomwork/blob/main/CHANGELOG.md) in the repository, and on this site's [changelog](/changelog/).

## Get the OpenAPI document

```bash
curl -o loomwork-openapi.json http://localhost:3800/openapi.json
```

Use it to generate a client for a language Loomwork doesn't have one for, to import the API into an HTTP client, or to check your integration in CI against the exact server version you deploy.

## Write and admin routes

Besides the delivery routes, the reference covers:

- content writes (`POST`, `PATCH`, `PUT`, `DELETE` on pages, posts, collection items and media);
- `/v2/admin/*`: page types, collections and the component library (each with preview, retired fields, versions and usage), the content report (`/v2/admin/content-model/report/`), authors, locales, organization settings, users, tokens, webhooks, export, import and backups, and the audit log (`/v2/admin/audit/`, `/v2/admin/audit/export.csv`; write key);
- `/v2/content/{type}/{id}/versions/` and `/v2/content/{type}/{id}/schedule/`.

`/v2/internal/*` routes exist only for the Admin UI to provision environments. They need the `PROVISIONING_SECRET` and should not be reachable from the internet. See [Security hardening](/docs/security/).

## Clients

- **TypeScript**: `packages/client` (`@loomwork-cms/client`). See [Delivery API](/docs/delivery-api/#typescript-client).
- **.NET**: `packages/dotnet` (`Loomwork.Client`). See [Delivery API](/docs/delivery-api/#net-client).
