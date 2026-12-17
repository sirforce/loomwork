/**
 * Private S3-compatible bucket for nightly backups (spec 058 §5).
 *
 * Configured only from BACKUP_S3_*, separately from media storage, so backups
 * never land in the public media bucket. Objects are written without an ACL
 * (private by default); the bucket itself must have no public access.
 */
import {
  S3Client,
  PutObjectCommand,
  GetObjectCommand,
  DeleteObjectCommand,
  ListObjectsV2Command,
  type ListObjectsV2CommandOutput,
} from '@aws-sdk/client-s3';

export interface BackupBucketConfig {
  endpoint?: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
  region: string;
  forcePathStyle: boolean;
}

export interface BackupObject {
  key: string;
  size: number;
  lastModified: Date | null;
}

/** The part of S3Client used here; tests pass a mock. */
export interface BackupS3Client {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  send(command: any): Promise<any>;
}

type Env = Record<string, string | undefined>;

export function backupBucketConfig(env: Env = process.env): BackupBucketConfig | null {
  const bucket = env.BACKUP_S3_BUCKET?.trim();
  const accessKeyId = env.BACKUP_S3_ACCESS_KEY_ID?.trim();
  const secretAccessKey = env.BACKUP_S3_SECRET_ACCESS_KEY?.trim();
  if (!bucket || !accessKeyId || !secretAccessKey) return null;
  const endpoint = env.BACKUP_S3_ENDPOINT?.trim() || undefined;
  return {
    ...(endpoint && { endpoint }),
    bucket,
    accessKeyId,
    secretAccessKey,
    region: env.BACKUP_S3_REGION?.trim() || 'auto',
    forcePathStyle: !!endpoint,
  };
}

export function isBackupBucketConfigured(env: Env = process.env): boolean {
  return backupBucketConfig(env) !== null;
}

function isNotFound(error: unknown): boolean {
  const e = error as { name?: string; $metadata?: { httpStatusCode?: number } };
  return e?.name === 'NoSuchKey' || e?.name === 'NotFound' || e?.$metadata?.httpStatusCode === 404;
}

export class BackupBucket {
  private client: BackupS3Client;

  constructor(private config: BackupBucketConfig, client?: BackupS3Client) {
    this.client =
      client ??
      new S3Client({
        region: config.region,
        ...(config.endpoint && { endpoint: config.endpoint }),
        forcePathStyle: config.forcePathStyle,
        credentials: { accessKeyId: config.accessKeyId, secretAccessKey: config.secretAccessKey },
      });
  }

  async put(key: string, body: Buffer, contentType = 'application/gzip'): Promise<void> {
    await this.client.send(new PutObjectCommand({ Bucket: this.config.bucket, Key: key, Body: body, ContentType: contentType }));
  }

  async list(prefix: string): Promise<BackupObject[]> {
    const items: BackupObject[] = [];
    let token: string | undefined;
    do {
      const res = (await this.client.send(
        new ListObjectsV2Command({ Bucket: this.config.bucket, Prefix: prefix, ...(token && { ContinuationToken: token }) })
      )) as ListObjectsV2CommandOutput;
      for (const o of res.Contents ?? []) {
        if (o.Key) items.push({ key: o.Key, size: o.Size ?? 0, lastModified: o.LastModified ?? null });
      }
      token = res.IsTruncated ? res.NextContinuationToken : undefined;
    } while (token);
    return items;
  }

  /** The object's bytes, or null when it does not exist. */
  async get(key: string): Promise<Buffer | null> {
    try {
      const res = await this.client.send(new GetObjectCommand({ Bucket: this.config.bucket, Key: key }));
      return Buffer.from(await res.Body!.transformToByteArray());
    } catch (error) {
      if (isNotFound(error)) return null;
      throw error;
    }
  }

  async delete(key: string): Promise<void> {
    await this.client.send(new DeleteObjectCommand({ Bucket: this.config.bucket, Key: key }));
  }
}

let cached: BackupBucket | null | undefined;

/** The configured backup bucket, or null when BACKUP_S3_* is not set. */
export function getBackupBucket(): BackupBucket | null {
  if (cached === undefined) {
    const config = backupBucketConfig();
    cached = config ? new BackupBucket(config) : null;
  }
  return cached;
}

/** Tests: replace (or with undefined, reset) the shared bucket. */
export function setBackupBucket(bucket: BackupBucket | null | undefined): void {
  cached = bucket;
}
