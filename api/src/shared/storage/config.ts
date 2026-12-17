/**
 * Storage configuration: which driver to use and its settings.
 *
 * Drivers:
 *  - azure: Azure Blob Storage (Azurite locally)
 *  - s3:    any S3-compatible service (AWS S3, Cloudflare R2, Backblaze B2, ...)
 *
 * Legacy R2_* variables are mapped onto the s3 driver.
 */

export interface AzureStorageConfig {
  driver: 'azure';
  connectionString: string;
  container: string;
  publicUrl: string;
}

export interface S3StorageConfig {
  driver: 's3';
  endpoint: string | undefined;
  region: string;
  accessKeyId: string;
  secretAccessKey: string;
  bucket: string;
  publicUrl: string;
  forcePathStyle: boolean;
}

export type StorageConfig = AzureStorageConfig | S3StorageConfig | { driver: 'none' };

type EnvLike = Record<string, string | undefined>;

function blobEndpoint(connectionString: string): string {
  const parts = Object.fromEntries(
    connectionString
      .split(';')
      .filter(Boolean)
      .map((p) => {
        const i = p.indexOf('=');
        return [p.slice(0, i), p.slice(i + 1)];
      })
  );
  if (parts.BlobEndpoint) return parts.BlobEndpoint.replace(/\/+$/, '');
  const protocol = parts.DefaultEndpointsProtocol || 'https';
  const suffix = parts.EndpointSuffix || 'core.windows.net';
  return `${protocol}://${parts.AccountName}.blob.${suffix}`;
}

function azureConfig(env: EnvLike): AzureStorageConfig {
  const connectionString = env.AZURE_STORAGE_CONNECTION_STRING;
  if (!connectionString) {
    throw new Error('STORAGE_DRIVER=azure requires AZURE_STORAGE_CONNECTION_STRING');
  }
  const container = env.AZURE_STORAGE_CONTAINER || 'media';
  return {
    driver: 'azure',
    connectionString,
    container,
    publicUrl: (env.AZURE_STORAGE_PUBLIC_URL || `${blobEndpoint(connectionString)}/${container}`).replace(/\/+$/, ''),
  };
}

function s3Config(env: EnvLike): S3StorageConfig {
  const legacyR2 = !env.S3_BUCKET && !!env.R2_ACCOUNT_ID;
  const bucket = env.S3_BUCKET || (legacyR2 ? env.R2_BUCKET_NAME || 'cms-media' : undefined);
  const accessKeyId = env.S3_ACCESS_KEY_ID || env.R2_ACCESS_KEY_ID;
  const secretAccessKey = env.S3_SECRET_ACCESS_KEY || env.R2_SECRET_ACCESS_KEY;
  const publicUrl = env.S3_PUBLIC_URL || env.R2_PUBLIC_URL;
  const missing = [
    !bucket && 'S3_BUCKET',
    !accessKeyId && 'S3_ACCESS_KEY_ID',
    !secretAccessKey && 'S3_SECRET_ACCESS_KEY',
    !publicUrl && 'S3_PUBLIC_URL',
  ].filter(Boolean);
  if (missing.length) {
    throw new Error(`STORAGE_DRIVER=s3 requires ${missing.join(', ')}`);
  }
  return {
    driver: 's3',
    endpoint: env.S3_ENDPOINT || (legacyR2 ? `https://${env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com` : undefined),
    region: env.S3_REGION || 'auto',
    accessKeyId: accessKeyId!,
    secretAccessKey: secretAccessKey!,
    bucket: bucket!,
    publicUrl: publicUrl!.replace(/\/+$/, ''),
    forcePathStyle: env.S3_FORCE_PATH_STYLE === 'true',
  };
}

export function resolveStorageConfig(env: EnvLike): StorageConfig {
  const explicit = env.STORAGE_DRIVER?.toLowerCase();
  if (explicit === 'azure') return azureConfig(env);
  if (explicit === 's3') return s3Config(env);
  if (explicit === 'none') return { driver: 'none' };
  if (explicit) throw new Error(`Unknown STORAGE_DRIVER "${env.STORAGE_DRIVER}" (use azure, s3 or none)`);

  if (env.AZURE_STORAGE_CONNECTION_STRING) return azureConfig(env);
  if (env.S3_BUCKET || (env.R2_ACCOUNT_ID && env.R2_ACCESS_KEY_ID && env.R2_SECRET_ACCESS_KEY && env.R2_PUBLIC_URL)) {
    return s3Config(env);
  }
  return { driver: 'none' };
}
