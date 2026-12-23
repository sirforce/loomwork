import { BlobServiceClient, type ContainerClient } from '@azure/storage-blob';
import type { AzureStorageConfig } from './config.js';
import type { Readable } from 'node:stream';
import type { StorageDriver, StorageListPage, StorageObjectInfo, StorageObjectStream, StoragePutOptions } from './types.js';

export class AzureBlobDriver implements StorageDriver {
  readonly name = 'azure' as const;
  private container: ContainerClient;

  constructor(private config: AzureStorageConfig, container?: ContainerClient) {
    this.container = container ?? BlobServiceClient.fromConnectionString(config.connectionString).getContainerClient(config.container);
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
        ...(options?.cacheControl && { blobCacheControl: options.cacheControl }),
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

  async getStream(key: string): Promise<StorageObjectStream> {
    const res = await this.container.getBlockBlobClient(key).download();
    return { body: res.readableStreamBody as Readable, size: res.contentLength ?? 0, contentType: res.contentType ?? 'application/octet-stream' };
  }

  async list(prefix: string, cursor?: string, limit = 1000): Promise<StorageListPage> {
    if (!prefix) throw new Error('A storage listing needs a prefix');
    const pages = this.container.listBlobsFlat({ prefix }).byPage({ maxPageSize: Math.min(5000, Math.max(1, limit)), ...(cursor && { continuationToken: cursor }) });
    for await (const page of pages) {
      const objects = page.segment.blobItems.map((b) => ({ key: b.name, size: b.properties.contentLength ?? 0, lastModified: b.properties.lastModified ?? null }));
      return { objects, next: page.continuationToken || null };
    }
    return { objects: [], next: null };
  }

  async delete(key: string): Promise<void> {
    await this.container.getBlockBlobClient(key).deleteIfExists();
  }

  publicUrl(key: string): string {
    return `${this.config.publicUrl}/${key}`;
  }
}
