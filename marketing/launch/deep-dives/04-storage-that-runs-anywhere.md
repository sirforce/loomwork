# Deep dive 4: storage that runs anywhere

**Status:** ready to publish after a technical review against `specs/implemented/041-storage-adapters.md` and `api/src/shared/storage/`.
**Audience:** developers and operators deciding where to run Loomwork.
**Length target:** 1,000 to 1,400 words.
**Angle:** your laptop should behave like production, and production should be wherever you want it.

## Outline

1. **The local-upload problem.** CMSs that need a cloud bucket before you can upload an image.
2. **One interface, two drivers.** Azure Blob and S3-compatible.
3. **Local by default.** Azurite inside Docker Compose.
4. **Choosing a driver.** `STORAGE_DRIVER` and the settings for each.
5. **Moving between them.** Packages re-upload media and rewrite URLs.
6. **The rest of the stack.** PostgreSQL, Valkey, containers; permissive licenses only.
7. **What's next.** Deploy guides; built-in resizing.

## Draft

### Uploads should work on day one

A common first-run experience with self-hosted software: everything starts, you try to
upload an image, and it fails because there's no cloud bucket configured. Loomwork's
local setup includes storage, so uploads work the first time you run `docker compose up`.

### One interface, two drivers

Media storage sits behind a small interface (put, get, head, delete). Two drivers
implement it:

- **Azure Blob**, for Azure Storage in the cloud and the **Azurite** emulator locally.
- **S3-compatible**, for AWS S3, Cloudflare R2 and other services that speak the S3 API,
  including self-hosted ones.

You choose with one setting: `STORAGE_DRIVER=azure` or `STORAGE_DRIVER=s3`. Earlier
R2-specific settings keep working through the S3 driver.

### Local by default

Docker Compose runs Azurite alongside PostgreSQL and Valkey, and the API uses the Azure
driver against it. Uploaded media is served from
`http://localhost:10000/devstoreaccount1/media`. Your local setup uses the same code path
as a production install on Azure, and the S3 driver is a one-setting change.

The settings, from `api/.env.example`:

| Driver | Settings |
|---|---|
| `azure` | `AZURE_STORAGE_CONNECTION_STRING`, `AZURE_STORAGE_CONTAINER`, optional `AZURE_STORAGE_PUBLIC_URL` |
| `s3` | `S3_BUCKET`, `S3_REGION`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`, optional `S3_ENDPOINT` (omit for AWS S3), `S3_PUBLIC_URL`, `S3_FORCE_PATH_STYLE` |

If `STORAGE_DRIVER` isn't set, Loomwork picks `azure` when a connection string is present,
then `s3` when a bucket is set.

[[OWNER: confirm which S3-compatible services you've tested yourself before publishing.
Only name services you've actually verified.]]

### Moving between storage backends

Because Loomwork packages can carry media inline, moving from one backend to another is an
export and an import. Media is re-uploaded to the target's storage and every URL in the
content is rewritten.

### The rest of the stack

Everything else is standard: PostgreSQL 15+ for content and for the admin, Valkey for the
job queue, and containers for the API, the worker and the admin. Valkey was chosen over
newer Redis releases because it's BSD-licensed; a license audit in CI keeps every
dependency permissively licensed.

### What's next

- Deploy guides and templates for a Docker host, Azure, AWS, Google Cloud and hosting
  platforms (in progress, spec 046).
- A lightweight built-in image resize path, so thumbnails and share images work without
  an extra image service (planned).
