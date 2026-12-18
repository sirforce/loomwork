import { describe, it, expect, vi, beforeEach } from 'vitest';
import { StorageService } from '../../../src/modules/media/storage.service.js';
import { resetStorageDriver, type StorageDriver } from '../../../src/shared/storage/index.js';
import { isStorageConfigured } from '../../../src/config/storage.js';

function fakeDriver(): StorageDriver & { ensureReady: ReturnType<typeof vi.fn>; put: ReturnType<typeof vi.fn> } {
  return {
    name: 'azure',
    ensureReady: vi.fn(async () => {}),
    put: vi.fn(async () => {}),
    get: vi.fn(async () => Buffer.from('x')),
    head: vi.fn(async () => ({ size: 1, contentType: 'image/png' })),
    delete: vi.fn(async () => {}),
    publicUrl: (key: string) => `http://blob.test/media/${key}`,
  } as never;
}

describe('StorageService on a storage driver', () => {
  let driver: ReturnType<typeof fakeDriver>;

  beforeEach(() => {
    driver = fakeDriver();
    resetStorageDriver(driver);
  });

  it('uploads through the driver and returns the public URL', async () => {
    const result = await new StorageService().upload('org-1/a.png', Buffer.from('png'), 'image/png');

    expect(driver.put).toHaveBeenCalledWith('org-1/a.png', Buffer.from('png'), 'image/png', undefined);
    expect(result).toEqual({ key: 'org-1/a.png', url: 'http://blob.test/media/org-1/a.png' });
  });

  it('prepares the container once before the first upload', async () => {
    const service = new StorageService();
    await service.upload('a', Buffer.from('1'), 'text/plain');
    await service.upload('b', Buffer.from('2'), 'text/plain');
    expect(driver.ensureReady).toHaveBeenCalledTimes(1);
  });

  it('reports metadata and deletes through the driver', async () => {
    const service = new StorageService();
    expect(await service.getMetadata('a')).toEqual({ size: 1, contentType: 'image/png' });
    await service.delete('a');
    expect(driver.delete).toHaveBeenCalledWith('a');
  });

  it('is configured only when a driver exists', () => {
    expect(isStorageConfigured()).toBe(true);
    resetStorageDriver(null);
    expect(isStorageConfigured()).toBe(false);
  });

  it('fails clearly when no storage is configured', async () => {
    resetStorageDriver(null);
    await expect(new StorageService().upload('a', Buffer.from('1'), 'text/plain')).rejects.toThrow(
      /Storage is not configured/
    );
  });
});
