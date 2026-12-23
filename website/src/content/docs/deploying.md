---
title: Deploying
description: What a production Loomwork installation needs, and how it maps to a Docker host, Azure, AWS, Google Cloud and platform hosts. Ready-made templates live in deploy/.
updated: 2026-12-17
---

> **Templates.** Ready-made deployment templates are in [`deploy/`](https://github.com/sirforce/loomwork/tree/main/deploy): a production compose file for a single Docker host, an Azure template, Terraform for AWS and Google Cloud, and files for Fly.io, Render and Railway. Each has its own README. This page describes the shape of a deployment so you can adapt them or build your own.

## What runs

| Component | Image (built from the repo) | Needs |
|-----------|-----------------------------|-------|
| CMS API | `api/Dockerfile`, target `runtime` | Content database, Valkey, storage |
| Job worker | Same image, command `node dist/jobs/worker.js` | Same as the API |
| Admin UI | `admin/Dockerfile`, target `runtime` | Admin database, the API (private URL) |
| Content migrations | `api/Dockerfile`, target `migrate` | Run on every deploy, before the API starts |
| Admin migrations and bootstrap | `admin/Dockerfile`, target `tools` | Run on every deploy; bootstrap only once |
| Admin audit prune | `admin/Dockerfile`, target `tools`, command `node_modules/.bin/tsx scripts/audit-prune.ts` | Admin database; run once a day (a scheduled job) |

Plus managed services:

- **PostgreSQL 15 or later** with two databases, content and admin (one server is fine);
- a **Redis-protocol store**: Valkey (BSD-3) or a managed equivalent, for the job queue;
- **object storage**: Azure Blob Storage or an S3-compatible service (see [Media and storage](/docs/media-storage/)).

Only the API (for your sites) and the Admin UI (for editors) need public HTTPS endpoints. Keep the databases, Valkey and the API's `/v2/internal/*` routes private.

## Settings

| Setting | Where | Notes |
|---------|-------|-------|
| `DATABASE_URL` | API, worker, content migrations | Content database |
| `ADMIN_DATABASE_URL` | API, worker | Admin database |
| `DATABASE_URL` | Admin UI, admin migrations | Admin database |
| `REDIS_URL` | API, worker | Valkey or Redis-protocol URL |
| `JWT_SECRET` | API, worker | Random, 32+ bytes |
| `PROVISIONING_SECRET` | API, worker, Admin UI | Same value everywhere |
| `BETTER_AUTH_SECRET`, `KEY_ENCRYPTION_SECRET` | Admin UI | Random; never change `KEY_ENCRYPTION_SECRET` casually (see [Security](/docs/security/)) |
| `CMS_API_URL` | Admin UI | The API's private URL |
| `BETTER_AUTH_URL`, `NEXT_PUBLIC_APP_URL` | Admin UI | The Admin UI's public URL; `NEXT_PUBLIC_APP_URL` is also a build argument |
| `CORS_ORIGINS` | API | Origins allowed to call the API from browsers |
| `TRUST_PROXY` | API | Set when TLS terminates in front of the API so rate limits and visitor IP use the real client |
| `STORAGE_DRIVER` and storage settings | API, worker | See [Media and storage](/docs/media-storage/) |
| `AUDIT_RETENTION_UNSCOPED` | API, worker, Admin UI | Optional: how long to keep audit entries that belong to no tenant (`30d` … `730d`); unset keeps them |
| Form email (`RESEND_API_KEY`, `FORMS_FROM`, optional `FORMS_NOTIFY_TO`) and form spam protection (`TURNSTILE_SECRET_KEY`) | API, worker | Optional; see [Forms](/docs/forms/#email-notifications) |
| `FORM_UPLOAD_GRACE_HOURS`, `FORM_UPLOAD_SWEEP_SCHEDULE` | API, worker | Optional: hours a form upload that nothing uses is kept (24; at least 1), and when the daily sweep of form uploads runs (a cron pattern, UTC; `40 4 * * *`). See [Forms](/docs/forms/#what-happens-to-a-file) |
| `COMMERCE_SECRET_KEY` | API, worker | Required to sell; see [Checkout and payments](/docs/commerce/#api-settings) |
| Email (`RESEND_API_KEY`, `EMAIL_FROM`: password reset, verification, invitations) and Google sign-in (`GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`) | Admin UI | Optional |

Generate secrets with `openssl rand -hex 32`.

## Targets

### Any Docker host

The simplest production setup: one virtual machine with Docker, the services above, a reverse proxy (such as Caddy) for HTTPS, and nightly database backups. The root `docker-compose.yml` is a good starting point, but it is built for local use: replace every default secret, use real storage, and don't publish database ports.

### Azure

API, worker and Admin UI on **Azure Container Apps**, **Azure Database for PostgreSQL Flexible Server**, **Azure Blob Storage** (the `azure` driver), and a Valkey container or Azure's managed Redis-protocol cache. Store secrets in Key Vault.

### AWS

**ECS on Fargate** for the three services, **RDS for PostgreSQL**, **S3** (the `s3` driver with no endpoint) and **ElastiCache** with Valkey. Store secrets in Secrets Manager.

### Google Cloud

**Cloud Run** for the API and Admin UI (the worker needs to run continuously: use a minimum instance count of one, or run it elsewhere), **Cloud SQL for PostgreSQL**, and **Cloud Storage** through its S3-compatible interoperability API (the `s3` driver with an endpoint and HMAC keys).

### Platform hosts

Railway, Render and Fly.io can each run the three containers with managed PostgreSQL and a Redis-protocol service. Pair them with any object storage provider.

## On every deploy

1. Build and push the images (or pull released ones once they're published).
2. Run content migrations, then admin migrations.
3. Start or roll the API, worker and Admin UI.
4. On the first deploy only, run the bootstrap with `LOOMWORK_ADMIN_EMAIL` and `LOOMWORK_ADMIN_PASSWORD` set (and `LOOMWORK_DEMO_TENANT=false`).

## Scheduled jobs

The worker schedules its own daily jobs, including the API's audit prune and the sweep of form uploads (files nothing uses, and files past an environment's retention, are removed; they cannot be recovered). The Admin UI has one job you schedule yourself: `audit:prune`, which deletes Admin audit entries older than each tenant's retention setting. Run it once a day with your platform's scheduler (a cron job, a scheduled container task, or a cron service), using the admin `tools` image and the admin `DATABASE_URL`. It does nothing for tenants that keep entries forever, the default. Pruned entries cannot be recovered; see [Audit log and retention](/docs/audit-log/#retention-and-pruning).

## Scaling

The API is stateless: run as many instances as you need behind a load balancer. Workers can scale out too; jobs are distributed through the queue. Put a CDN in front of media, and cache delivery responses in your sites, revalidating with [webhooks](/docs/webhooks/).

## Monitoring

Use `/health` for liveness and `/health/ready` for readiness checks, and scrape `/metrics` with Prometheus. Restrict `/metrics` to your monitoring network.
