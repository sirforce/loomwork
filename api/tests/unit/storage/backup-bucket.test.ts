import { describe, it, expect, vi } from 'vitest';
import { PutObjectCommand, ListObjectsV2Command, GetObjectCommand, DeleteObjectCommand } from '@aws-sdk/client-s3';
import { BackupBucket, backupBucketConfig, isBackupBucketConfigured } from '../../../src/shared/storage/backup-bucket.js';

const full = {
  BACKUP_S3_ENDPOINT: 'https://example-account.r2.example',
  BACKUP_S3_BUCKET: 'loomwork-backups',
  BACKUP_S3_ACCESS_KEY_ID: 'id',
  BACKUP_S3_SECRET_ACCESS_KEY: 'secret',
};

describe('backup bucket config (spec 058 §5)', () => {
  it('is configured only with a bucket and both credentials', () => {
    expect(isBackupBucketConfigured(full)).toBe(true);
    expect(isBackupBucketConfigured({ ...full, BACKUP_S3_BUCKET: '' })).toBe(false);
    expect(isBackupBucketConfigured({ ...full, BACKUP_S3_SECRET_ACCESS_KEY: undefined })).toBe(false);
    expect(isBackupBucketConfigured({})).toBe(false);
  });

  it('ignores the media storage settings', () => {
    expect(isBackupBucketConfigured({ S3_BUCKET: 'media', S3_ACCESS_KEY_ID: 'a', S3_SECRET_ACCESS_KEY: 'b' })).toBe(false);
  });

  it('defaults the region to auto and uses path-style addressing with an endpoint', () => {
    expect(backupBucketConfig(full)).toEqual({
      endpoint: 'https://example-account.r2.example',
      bucket: 'loomwork-backups',
      accessKeyId: 'id',
      secretAccessKey: 'secret',
      region: 'auto',
      forcePathStyle: true,
    });
    expect(backupBucketConfig({ ...full, BACKUP_S3_ENDPOINT: undefined, BACKUP_S3_REGION: 'eu-west-1' })).toMatchObject({
      region: 'eu-west-1',
      forcePathStyle: false,
    });
  });
});

describe('BackupBucket', () => {
  const config = backupBucketConfig(full)!;

  it('puts objects privately, never with a public ACL', async () => {
    const send = vi.fn().mockResolvedValue({});
    await new BackupBucket(config, { send }).put('a/b/2026-12-17.loomwork.json.gz', Buffer.from('x'));
    const cmd = send.mock.calls[0]![0] as PutObjectCommand;
    expect(cmd).toBeInstanceOf(PutObjectCommand);
    expect(cmd.input).toMatchObject({ Bucket: 'loomwork-backups', Key: 'a/b/2026-12-17.loomwork.json.gz', ContentType: 'application/gzip' });
    expect(cmd.input.ACL).toBeUndefined();
  });

  it('lists every page under a prefix', async () => {
    const send = vi
      .fn()
      .mockResolvedValueOnce({ Contents: [{ Key: 'a/1', Size: 3, LastModified: new Date('2026-12-01') }], IsTruncated: true, NextContinuationToken: 't2' })
      .mockResolvedValueOnce({ Contents: [{ Key: 'a/2', Size: 4 }], IsTruncated: false });
    const items = await new BackupBucket(config, { send }).list('a/');
    expect(items.map((i) => [i.key, i.size])).toEqual([['a/1', 3], ['a/2', 4]]);
    const second = send.mock.calls[1]![0] as ListObjectsV2Command;
    expect(second).toBeInstanceOf(ListObjectsV2Command);
    expect(second.input).toMatchObject({ Bucket: 'loomwork-backups', Prefix: 'a/', ContinuationToken: 't2' });
  });

  it('gets and deletes objects', async () => {
    const send = vi.fn().mockResolvedValueOnce({ Body: { transformToByteArray: async () => new Uint8Array([1, 2]) } }).mockResolvedValueOnce({});
    const bucket = new BackupBucket(config, { send });
    expect(await bucket.get('k')).toEqual(Buffer.from([1, 2]));
    await bucket.delete('k');
    expect(send.mock.calls[0]![0]).toBeInstanceOf(GetObjectCommand);
    expect(send.mock.calls[1]![0]).toBeInstanceOf(DeleteObjectCommand);
    expect((send.mock.calls[1]![0] as DeleteObjectCommand).input).toEqual({ Bucket: 'loomwork-backups', Key: 'k' });
  });

  it('returns null for a missing object', async () => {
    const err = Object.assign(new Error('nope'), { name: 'NoSuchKey' });
    const send = vi.fn().mockRejectedValue(err);
    expect(await new BackupBucket(config, { send }).get('missing')).toBeNull();
  });
});
