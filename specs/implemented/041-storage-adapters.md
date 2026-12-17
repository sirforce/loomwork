# 041 - Storage Adapters (Azure Blob + S3-compatible)

Part of the [open source launch roadmap](../038-open-source-launch-roadmap.md), phase 1.

## Goal

Media storage that works out of the box locally (no cloud account) and deploys
to any major cloud: Azure Blob Storage, or any S3-compatible service.

## Design

- `api/src/shared/storage/`
  - `types.ts`: the `StorageDriver` interface (`ensureReady`, `put`, `get`, `head`, `delete`, `publicUrl`)
  - `config.ts`: `resolveStorageConfig(env)`, which picks and validates the driver
  - `azure.driver.ts`: Azure Blob (`@azure/storage-blob`, MIT); creates the container with public blob read access
  - `s3.driver.ts`: S3-compatible (`@aws-sdk/client-s3`, Apache-2.0); custom endpoint, region and path-style addressing
  - `index.ts`: `getStorageDriver()` (cached) and `resetStorageDriver()` for tests
- `StorageService` (media module) delegates to the driver and prepares the container once per process.
- Local development: Azurite (`mcr.microsoft.com/azure-storage/azurite`, MIT) in every compose file, blob service on port 10000.

## Settings

| Variable | Driver | Notes |
|----------|--------|-------|
| `STORAGE_DRIVER` | all | `azure`, `s3` or `none`; when unset: azure if a connection string is set, else s3 if `S3_BUCKET` is set, else none |
| `AZURE_STORAGE_CONNECTION_STRING` | azure | Azurite's public development string locally |
| `AZURE_STORAGE_CONTAINER` | azure | default `media` |
| `AZURE_STORAGE_PUBLIC_URL` | azure | optional CDN base; defaults to the container URL |
| `S3_ENDPOINT`, `S3_REGION`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`, `S3_BUCKET`, `S3_PUBLIC_URL`, `S3_FORCE_PATH_STYLE` | s3 | omit the endpoint for AWS S3 |
| `R2_*` (legacy) | s3 | mapped to the s3 driver with the R2 endpoint |

## Tests

- `tests/unit/storage/storage-config.test.ts`: driver selection, defaults, legacy R2 mapping, errors
- `tests/unit/storage/storage.service.test.ts`: service behaviour on a driver
- `tests/integration/storage/azure-driver.test.ts`: real round-trip against Azurite (skipped when Azurite is not running)

## Also in this phase

Redis replaced by **Valkey 8** (BSD-3) in all compose files, for licensing. The
service keeps the name `redis` so `REDIS_URL` is unchanged. It uses a new volume
(`cms-valkey-data`) because Valkey cannot read data files written by Redis 7.4 and later.
