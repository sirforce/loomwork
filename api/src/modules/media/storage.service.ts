import { getStorageDriver, type StorageDriver, type StoragePutOptions } from '../../shared/storage/index.js';
import { objectHeadersFor } from './content-type.js';

export interface StorageUploadResult {
  url: string;
  key: string;
}

export interface StorageMetadata {
  size: number;
  contentType: string;
}

const prepared = new WeakSet<StorageDriver>();

/**
 * Media file storage, backed by the configured storage driver
 * (Azure Blob / Azurite, or any S3-compatible service).
 */
export class StorageService {
  private async driver(): Promise<StorageDriver> {
    const driver = getStorageDriver();
    if (!driver) {
      throw new Error(
        'Storage is not configured: set AZURE_STORAGE_CONNECTION_STRING (Azure/Azurite) or the S3_* settings'
      );
    }
    if (!prepared.has(driver)) {
      await driver.ensureReady();
      prepared.add(driver);
    }
    return driver;
  }

  async upload(key: string, body: Buffer, contentType: string): Promise<StorageUploadResult> {
    const driver = await this.driver();
    const headers = objectHeadersFor(contentType);
    const options: StoragePutOptions = {
      ...(headers.contentDisposition && { contentDisposition: headers.contentDisposition }),
      ...(headers.contentSecurityPolicy && { contentSecurityPolicy: headers.contentSecurityPolicy }),
      ...(headers.contentTypeOptions && { contentTypeOptions: headers.contentTypeOptions }),
    };
    await driver.put(key, body, headers.contentType, Object.keys(options).length ? options : undefined);
    return { url: driver.publicUrl(key), key };
  }

  async download(key: string): Promise<Buffer> {
    return (await this.driver()).get(key);
  }

  async delete(key: string): Promise<void> {
    await (await this.driver()).delete(key);
  }

  async getMetadata(key: string): Promise<StorageMetadata> {
    return (await this.driver()).head(key);
  }

  getPublicUrl(key: string): string {
    const driver = getStorageDriver();
    if (!driver) throw new Error('Storage is not configured');
    return driver.publicUrl(key);
  }
}
