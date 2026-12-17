---
title: Media and storage
description: Store media in Azure Blob Storage (Azurite locally) or any S3-compatible service, set public URLs and CDNs, and transform images.
updated: 2026-12-16
---

The media library keeps files in object storage and metadata (file name, type, size, dimensions, folder) in the content database. Each file gets a public URL you can use in content and on your sites.

## Choose a driver

Set `STORAGE_DRIVER` on the API and the worker:

| Driver | Use it for |
|--------|------------|
| `azure` | Azure Blob Storage, and **Azurite** for local development |
| `s3` | Any S3-compatible service: AWS S3, Cloudflare R2, Backblaze B2, DigitalOcean Spaces, Google Cloud Storage (interoperability mode), MinIO and other self-hosted stores |
| `none` | No uploads (reads still work) |

When `STORAGE_DRIVER` is unset, Loomwork picks `azure` if `AZURE_STORAGE_CONNECTION_STRING` is set, otherwise `s3` if `S3_BUCKET` is set, otherwise `none`.

## Azure Blob Storage and Azurite

| Variable | Default | Notes |
|----------|---------|-------|
| `AZURE_STORAGE_CONNECTION_STRING` | | Your storage account's connection string |
| `AZURE_STORAGE_CONTAINER` | `media` | Created on first use, with public read access for blobs |
| `AZURE_STORAGE_PUBLIC_URL` | the container URL | Set it to a CDN base URL to serve media through a CDN |

`docker compose up` runs **Azurite**, Microsoft's open-source storage emulator, on port 10000 and configures the API for it. `api/.env.example` contains Azurite's public development connection string for running the API outside Docker. Uploads work on a fresh clone with no cloud account.

## S3-compatible storage

| Variable | Notes |
|----------|-------|
| `S3_BUCKET` | Bucket name |
| `S3_REGION` | For example `us-east-1`; `auto` for R2 |
| `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY` | Credentials with read and write access to the bucket |
| `S3_ENDPOINT` | Leave unset for AWS S3; set it for other services, such as `https://<account-id>.r2.cloudflarestorage.com` |
| `S3_PUBLIC_URL` | Public base URL for files (your CDN or the bucket's public domain) |
| `S3_FORCE_PATH_STYLE` | `true` for MinIO and other services that need path-style URLs |

Older `R2_*` settings are still read and mapped to the S3 driver.

The bucket must allow public reads of media objects, or sit behind a CDN that can read it. Media is public by design, so don't upload private files to the media library.

## Uploading

In the Admin UI, open **Content → Media** to upload, search and filter by type, in grid or list view. Through the API, `POST /v2/media/` with a write key accepts a multipart file upload or JSON `{ "url": "https://…" }` to import a file from a URL.

## Credit and licence

Each media record has optional `credit`, `creator`, `creator_url`, `license`, `license_url` and
`acquire_license_page` fields. Editors set them in **Content → Media** (select a file, then **Credit and licence**);
through the API, `PATCH /v2/media/{id}/` with a write key changes the fields you send (an empty string clears one).
They feed the `ImageObject` and `VideoObject` structured data in each item's [`seo` block](/docs/seo/), and export
and backup packages carry them. Importing a sample set fills them in from its credits.

## Image transformations

`GET /v2/media/{id}/transform?w=800&h=450&mode=crop&format=webp&quality=80` returns a URL for a resized or converted image. Transformations use an optional Imageflow server (`IMAGEFLOW_URL`); it is not part of the default Docker setup. Without it, serve originals or resize in your front end or CDN.

## Moving media

[Export packages](/docs/backups/) can carry media inline. Importing such a package re-uploads every file to the target environment's storage and rewrites every URL in the content, so you can move between storage providers by exporting and importing.
