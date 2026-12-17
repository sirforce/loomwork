import { describe, it, expect } from 'vitest';
import { resolveStorageConfig } from '../../../src/shared/storage/config.js';

const AZURITE =
  'DefaultEndpointsProtocol=http;AccountName=devstoreaccount1;AccountKey=Eby8vdM02xNOcqFlqUwJPLlmEtlCDXJ1OUzFT50uSRZ6IFsuFq2UVErCz4I6tq/K1SZFPTOtr/KBHBeksoGMGw==;BlobEndpoint=http://127.0.0.1:10000/devstoreaccount1;';

describe('resolveStorageConfig', () => {
  it('uses Azure when STORAGE_DRIVER=azure', () => {
    const cfg = resolveStorageConfig({
      STORAGE_DRIVER: 'azure',
      AZURE_STORAGE_CONNECTION_STRING: AZURITE,
      AZURE_STORAGE_CONTAINER: 'media',
    });
    expect(cfg).toMatchObject({ driver: 'azure', container: 'media' });
    // Public URL defaults to the container URL derived from the connection string
    expect(cfg.driver === 'azure' && cfg.publicUrl).toBe('http://127.0.0.1:10000/devstoreaccount1/media');
  });

  it('defaults to Azure when only an Azure connection string is set', () => {
    expect(resolveStorageConfig({ AZURE_STORAGE_CONNECTION_STRING: AZURITE }).driver).toBe('azure');
  });

  it('uses a generic S3 endpoint', () => {
    const cfg = resolveStorageConfig({
      STORAGE_DRIVER: 's3',
      S3_ENDPOINT: 'http://localhost:9000',
      S3_ACCESS_KEY_ID: 'a',
      S3_SECRET_ACCESS_KEY: 'b',
      S3_BUCKET: 'media',
      S3_PUBLIC_URL: 'http://localhost:9000/media',
      S3_FORCE_PATH_STYLE: 'true',
    });
    expect(cfg).toEqual({
      driver: 's3',
      endpoint: 'http://localhost:9000',
      region: 'auto',
      accessKeyId: 'a',
      secretAccessKey: 'b',
      bucket: 'media',
      publicUrl: 'http://localhost:9000/media',
      forcePathStyle: true,
    });
  });

  it('maps legacy Cloudflare R2 settings onto the S3 driver', () => {
    const cfg = resolveStorageConfig({
      R2_ACCOUNT_ID: 'acct',
      R2_ACCESS_KEY_ID: 'a',
      R2_SECRET_ACCESS_KEY: 'b',
      R2_BUCKET_NAME: 'cms-media',
      R2_PUBLIC_URL: 'https://media.example.com',
    });
    expect(cfg).toMatchObject({
      driver: 's3',
      endpoint: 'https://acct.r2.cloudflarestorage.com',
      bucket: 'cms-media',
      publicUrl: 'https://media.example.com',
    });
  });

  it('reports no storage when nothing is configured', () => {
    expect(resolveStorageConfig({})).toEqual({ driver: 'none' });
  });

  it('rejects an explicit driver whose settings are missing', () => {
    expect(() => resolveStorageConfig({ STORAGE_DRIVER: 'azure' })).toThrow(/AZURE_STORAGE_CONNECTION_STRING/);
    expect(() => resolveStorageConfig({ STORAGE_DRIVER: 's3' })).toThrow(/S3_BUCKET/);
  });
});
