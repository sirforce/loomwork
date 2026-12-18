import { BlobServiceClient, type ContainerClient } from '@azure/storage-blob';
import type { AzureStorageConfig } from './config.js';
import type { StorageDriver, StorageObjectInfo, StoragePutOptions } from './types.js';

export class AzureBlobDriver implements StorageDriver {
  readonly name = 'azure' as const;
  private container: ContainerClient;

  constructor(private config: AzureStorageConfig) {
    this.container = BlobServiceClient.fromConnectionString(config.connectionString).getContainerClient(
      config.container
    );
  }

  async ensureReady(): Promise<void> {
    // Media is served directly from the container, so blobs are publicly readable
    await this.container.createIfNotExists({ access: 'blob' });
  }

  async put(key: string, body: Buffer, contentType: string, options?: StoragePutOptions): Promise<void> {
    // Azure Blob only exposes Content-Type and Content-Disposition as response headers for
    // public blobs. Content-Disposition: attachment is enough to stop SVG from running as a
    // document; CSP and X-Content-Type-Options need a CDN or reverse proxy in front.
    await this.container.getBlockBlobClient(key).uploadData(body, {
      blobHTTPHeaders: {
        blobContentType: contentType,
        ...(options?.contentDisposition && { blobContentDisposition: options.contentDisposition }),
      },
    });
  }

  async get(key: string): Promise<Buffer> {
    return this.container.getBlockBlobClient(key).downloadToBuffer();
  }

  async head(key: string): Promise<StorageObjectInfo> {
    const props = await this.container.getBlockBlobClient(key).getProperties();
    return { size: props.contentLength ?? 0, contentType: props.contentType ?? 'application/octet-stream' };
  }

  async delete(key: string): Promise<void> {
    await this.container.getBlockBlobClient(key).deleteIfExists();
  }

  publicUrl(key: string): string {
    return `${this.config.publicUrl}/${key}`;
  }
}
