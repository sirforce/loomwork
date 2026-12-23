/** Spec 082: listing, streaming and Cache-Control in the storage drivers, against fake clients. */
import { describe, it, expect, vi } from 'vitest';
import { Readable } from 'node:stream';
import { GetObjectCommand, ListObjectsV2Command, PutObjectCommand } from '@aws-sdk/client-s3';
import { S3Driver } from '../../../src/shared/storage/s3.driver.js';
import { AzureBlobDriver } from '../../../src/shared/storage/azure.driver.js';

const s3Config = { driver: 's3' as const, endpoint: 'http://s3.test', region: 'auto', accessKeyId: 'a', secretAccessKey: 'b', bucket: 'media', publicUrl: 'http://cdn.test', forcePathStyle: true };
const azureConfig = { driver: 'azure' as const, connectionString: 'DefaultEndpointsProtocol=http;AccountName=a;AccountKey=Yg==;BlobEndpoint=http://blob.test/a;', container: 'media', publicUrl: 'http://blob.test/a/media' };

describe('S3 driver', () => {
  it('lists a prefix in pages, with size and age, and passes the cursor on', async () => {
    const send = vi.fn(async (command: unknown) => {
      const input = (command as ListObjectsV2Command).input;
      return input.ContinuationToken
        ? { Contents: [{ Key: 'o/form-uploads/f/3/c.pdf', Size: 3, LastModified: new Date('2026-12-03T00:00:00Z') }], IsTruncated: false }
        : { Contents: [{ Key: 'o/form-uploads/f/1/a.pdf', Size: 1, LastModified: new Date('2026-12-01T00:00:00Z') }, { Key: 'o/form-uploads/f/2/b.pdf', Size: 2, LastModified: new Date('2026-12-02T00:00:00Z') }, { Size: 9 }], IsTruncated: true, NextContinuationToken: 'next-1' };
    });
    const driver = new S3Driver(s3Config, { send } as never);
    const first = await driver.list('o/form-uploads/', undefined, 2);
    expect(send.mock.calls[0]![0]).toBeInstanceOf(ListObjectsV2Command);
    expect((send.mock.calls[0]![0] as ListObjectsV2Command).input).toMatchObject({ Bucket: 'media', Prefix: 'o/form-uploads/', MaxKeys: 2 });
    expect(first).toEqual({
      objects: [
        { key: 'o/form-uploads/f/1/a.pdf', size: 1, lastModified: new Date('2026-12-01T00:00:00Z') },
        { key: 'o/form-uploads/f/2/b.pdf', size: 2, lastModified: new Date('2026-12-02T00:00:00Z') },
      ],
      next: 'next-1',
    });
    const second = await driver.list('o/form-uploads/', first.next!);
    expect((send.mock.calls[1]![0] as ListObjectsV2Command).input).toMatchObject({ ContinuationToken: 'next-1' });
    expect(second.next).toBeNull();
    expect(second.objects).toHaveLength(1);
  });

  it('answers an empty list for a prefix with nothing in it', async () => {
    const driver = new S3Driver(s3Config, { send: vi.fn(async () => ({ IsTruncated: false })) } as never);
    expect(await driver.list('nothing/')).toEqual({ objects: [], next: null });
  });

  it('refuses an empty prefix: a whole bucket is never listed', async () => {
    const send = vi.fn();
    const driver = new S3Driver(s3Config, { send } as never);
    await expect(driver.list('')).rejects.toThrow(/prefix/);
    expect(send).not.toHaveBeenCalled();
  });

  it('keeps Cache-Control with the object', async () => {
    const send = vi.fn(async () => ({}));
    await new S3Driver(s3Config, { send } as never).put('k', Buffer.from('x'), 'application/pdf', { contentDisposition: 'attachment; filename="a.pdf"', cacheControl: 'private, no-store', contentTypeOptions: 'nosniff' });
    const input = (send.mock.calls[0]![0] as PutObjectCommand).input;
    expect(input).toMatchObject({ ContentType: 'application/pdf', ContentDisposition: 'attachment; filename="a.pdf"', CacheControl: 'private, no-store', Metadata: { 'x-content-type-options': 'nosniff' } });
  });

  it('streams an object without reading it whole', async () => {
    const body = Readable.from([Buffer.from('ab'), Buffer.from('cd')]);
    const send = vi.fn(async () => ({ Body: body, ContentLength: 4, ContentType: 'application/pdf' }));
    const out = await new S3Driver(s3Config, { send } as never).getStream('k');
    expect(send.mock.calls[0]![0]).toBeInstanceOf(GetObjectCommand);
    expect(out).toMatchObject({ size: 4, contentType: 'application/pdf' });
    const chunks: Buffer[] = [];
    for await (const c of out.body) chunks.push(c as Buffer);
    expect(Buffer.concat(chunks).toString()).toBe('abcd');
  });
});

describe('Azure driver', () => {
  const blob = (name: string, size: number, day: number) => ({ name, properties: { contentLength: size, lastModified: new Date(Date.UTC(2026, 11, day)) } });

  it('lists a prefix in pages, with size and age, and passes the cursor on', async () => {
    const byPage = vi.fn((settings: { continuationToken?: string; maxPageSize?: number }) => ({
      async *[Symbol.asyncIterator]() {
        yield settings.continuationToken
          ? { segment: { blobItems: [blob('o/form-uploads/f/3/c.pdf', 3, 3)] }, continuationToken: '' }
          : { segment: { blobItems: [blob('o/form-uploads/f/1/a.pdf', 1, 1), blob('o/form-uploads/f/2/b.pdf', 2, 2)] }, continuationToken: 'm-1' };
      },
    }));
    const listBlobsFlat = vi.fn(() => ({ byPage }));
    const driver = new AzureBlobDriver(azureConfig, { listBlobsFlat } as never);
    const first = await driver.list('o/form-uploads/', undefined, 2);
    expect(listBlobsFlat).toHaveBeenCalledWith({ prefix: 'o/form-uploads/' });
    expect(byPage).toHaveBeenCalledWith({ maxPageSize: 2 });
    expect(first).toEqual({
      objects: [
        { key: 'o/form-uploads/f/1/a.pdf', size: 1, lastModified: new Date(Date.UTC(2026, 11, 1)) },
        { key: 'o/form-uploads/f/2/b.pdf', size: 2, lastModified: new Date(Date.UTC(2026, 11, 2)) },
      ],
      next: 'm-1',
    });
    const second = await driver.list('o/form-uploads/', 'm-1');
    expect(byPage.mock.calls[1]![0]).toMatchObject({ continuationToken: 'm-1' });
    expect(second).toEqual({ objects: [{ key: 'o/form-uploads/f/3/c.pdf', size: 3, lastModified: new Date(Date.UTC(2026, 11, 3)) }], next: null });
  });

  it('refuses an empty prefix', async () => {
    const listBlobsFlat = vi.fn();
    await expect(new AzureBlobDriver(azureConfig, { listBlobsFlat } as never).list('')).rejects.toThrow(/prefix/);
    expect(listBlobsFlat).not.toHaveBeenCalled();
  });

  it('keeps Cache-Control with the blob', async () => {
    const uploadData = vi.fn(async () => ({}));
    const driver = new AzureBlobDriver(azureConfig, { getBlockBlobClient: () => ({ uploadData }) } as never);
    await driver.put('k', Buffer.from('x'), 'application/pdf', { contentDisposition: 'attachment; filename="a.pdf"', cacheControl: 'private, no-store', contentTypeOptions: 'nosniff' });
    expect(uploadData).toHaveBeenCalledWith(Buffer.from('x'), { blobHTTPHeaders: { blobContentType: 'application/pdf', blobContentDisposition: 'attachment; filename="a.pdf"', blobCacheControl: 'private, no-store' } });
  });

  it('streams a blob without reading it whole', async () => {
    const download = vi.fn(async () => ({ readableStreamBody: Readable.from([Buffer.from('abcd')]), contentLength: 4, contentType: 'image/png' }));
    const out = await new AzureBlobDriver(azureConfig, { getBlockBlobClient: () => ({ download }) } as never).getStream('k');
    expect(out).toMatchObject({ size: 4, contentType: 'image/png' });
    const chunks: Buffer[] = [];
    for await (const c of out.body) chunks.push(c as Buffer);
    expect(Buffer.concat(chunks).toString()).toBe('abcd');
  });
});
