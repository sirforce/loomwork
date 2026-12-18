import { resolveStorageConfig, type StorageConfig } from './config.js';
import type { StorageDriver } from './types.js';
import { AzureBlobDriver } from './azure.driver.js';
import { S3Driver } from './s3.driver.js';

export type { StorageDriver, StorageObjectInfo, StoragePutOptions } from './types.js';
export { resolveStorageConfig, type StorageConfig } from './config.js';

let cached: StorageDriver | null | undefined;

export function createStorageDriver(config: StorageConfig): StorageDriver | null {
  switch (config.driver) {
    case 'azure':
      return new AzureBlobDriver(config);
    case 's3':
      return new S3Driver(config);
    default:
      return null;
  }
}

/** The configured driver, or null when no storage is configured. */
export function getStorageDriver(): StorageDriver | null {
  if (cached === undefined) {
    cached = createStorageDriver(resolveStorageConfig(process.env));
  }
  return cached;
}

/** For tests. */
export function resetStorageDriver(driver?: StorageDriver | null): void {
  cached = driver;
}
