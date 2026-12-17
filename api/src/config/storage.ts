import { getStorageDriver } from '../shared/storage/index.js';

/**
 * Whether file storage is configured (Azure Blob / Azurite, or S3-compatible).
 * See src/shared/storage/config.ts for the settings each driver needs.
 */
export function isStorageConfigured(): boolean {
  return getStorageDriver() !== null;
}
