import {
  S3Client,
  PutObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  DeleteObjectCommand,
  CreateBucketCommand,
  HeadBucketCommand,
} from '@aws-sdk/client-s3';
import type { S3StorageConfig } from './config.js';
import type { StorageDriver, StorageObjectInfo, StoragePutOptions } from './types.js';

export class S3Driver implements StorageDriver {
  readonly name = 's3' as const;
  private client: S3Client;

  constructor(private config: S3StorageConfig, client?: S3Client) {
    this.client =
      client ??
      new S3Client({
        region: config.region,
        ...(config.endpoint && { endpoint: config.endpoint }),
        forcePathStyle: config.forcePathStyle,
        credentials: { accessKeyId: config.accessKeyId, secretAccessKey: config.secretAccessKey },
      });
  }

  async ensureReady(): Promise<void> {
    try {
      await this.client.send(new HeadBucketCommand({ Bucket: this.config.bucket }));
    } catch {
      // Managed services usually need buckets created up front; this helps local emulators
      await this.client.send(new CreateBucketCommand({ Bucket: this.config.bucket })).catch(() => {});
    }
  }

  async put(key: string, body: Buffer, contentType: string, options?: StoragePutOptions): Promise<void> {
    // S3 returns Content-Type and Content-Disposition on GET. CSP and X-Content-Type-Options go in
    // object metadata (a CDN in front can promote them); Content-Disposition: attachment already
    // stops SVG from running as a document on the media origin.
    const metadata: Record<string, string> = {};
    if (options?.contentSecurityPolicy) metadata['content-security-policy'] = options.contentSecurityPolicy;
    if (options?.contentTypeOptions) metadata['x-content-type-options'] = options.contentTypeOptions;
    await this.client.send(
      new PutObjectCommand({
        Bucket: this.config.bucket,
        Key: key,
        Body: body,
        ContentType: contentType,
        ...(options?.contentDisposition && { ContentDisposition: options.contentDisposition }),
        ...(Object.keys(metadata).length > 0 && { Metadata: metadata }),
      })
    );
  }

  async get(key: string): Promise<Buffer> {
    const res = await this.client.send(new GetObjectCommand({ Bucket: this.config.bucket, Key: key }));
    return Buffer.from(await res.Body!.transformToByteArray());
  }

  async head(key: string): Promise<StorageObjectInfo> {
    const res = await this.client.send(new HeadObjectCommand({ Bucket: this.config.bucket, Key: key }));
    return { size: res.ContentLength ?? 0, contentType: res.ContentType ?? 'application/octet-stream' };
  }

  async delete(key: string): Promise<void> {
    await this.client.send(new DeleteObjectCommand({ Bucket: this.config.bucket, Key: key }));
  }

  publicUrl(key: string): string {
    return `${this.config.publicUrl}/${key}`;
  }
}
