import { describe, it, expect, vi, beforeEach } from 'vitest';

// Mock env config
vi.mock('../../../src/config/env.js', () => ({
  loadEnv: vi.fn(() => ({
    R2_ACCOUNT_ID: 'test-account',
    R2_ACCESS_KEY_ID: 'test-key',
    R2_SECRET_ACCESS_KEY: 'test-secret',
    R2_BUCKET_NAME: 'test-bucket',
    R2_PUBLIC_URL: 'https://pub-test.r2.dev',
    IMAGEFLOW_URL: 'http://localhost:8080',
    IMAGEFLOW_SECURITY_KEY: undefined,
    IMAGEFLOW_ALLOW_UNSIGNED: true,
  })),
}));

// Mock the storage driver
vi.mock('../../../src/shared/storage/index.js', () => {
  const driver = {
    name: 's3',
    ensureReady: vi.fn(async () => {}),
    put: vi.fn(async () => {}),
    get: vi.fn(async () => Buffer.from('')),
    head: vi.fn(async () => ({ size: 0, contentType: 'application/octet-stream' })),
    delete: vi.fn(async () => {}),
    publicUrl: (key: string) => `https://pub-test.r2.dev/${key}`,
  };
  return { getStorageDriver: vi.fn(() => driver), resetStorageDriver: vi.fn() };
});

// Mock prisma before importing the service
vi.mock('../../../src/shared/database/client.js', () => ({
  prisma: {
    media: {
      findMany: vi.fn(),
      findFirst: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      count: vi.fn(),
    },
  },
}));

// Mock fetch for URL uploads
const mockFetch = vi.fn();
global.fetch = mockFetch;

import { prisma } from '../../../src/shared/database/client.js';
import { MediaService } from '../../../src/modules/media/media.service.js';

describe('MediaService', () => {
  let service: MediaService;
  const orgId = 'org-1';

  beforeEach(() => {
    vi.clearAllMocks();
    service = new MediaService();
  });

  describe('list', () => {
    it('lists media with pagination', async () => {
      const mockMedia = [
        {
          id: 'media-1',
          filename: 'image.jpg',
          mimeType: 'image/jpeg',
          size: 123456,
          url: 'https://pub-test.r2.dev/org-1/image.jpg',
          storageKey: 'org-1/image.jpg',
          width: 800,
          height: 600,
          duration: null,
          metadata: null,
          organizationId: 'org-1',
          createdAt: new Date('2024-01-15'),
          deletedAt: null,
        },
      ];

      vi.mocked(prisma.media.findMany).mockResolvedValue(mockMedia as never);
      vi.mocked(prisma.media.count).mockResolvedValue(1);

      const result = await service.list(orgId, {
        page: 1,
        pageSize: 20,
      });

      expect(result.meta.count).toBe(1);
      expect(result.meta.previous_page).toBeNull();
      expect(result.meta.next_page).toBeNull();
      expect(result.data).toHaveLength(1);
      expect(result.data[0].filename).toBe('image.jpg');
    });

    it('filters by media type', async () => {
      vi.mocked(prisma.media.findMany).mockResolvedValue([]);
      vi.mocked(prisma.media.count).mockResolvedValue(0);

      await service.list(orgId, {
        page: 1,
        pageSize: 20,
        type: 'image',
      });

      expect(prisma.media.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            mimeType: { startsWith: 'image/' },
          }),
        })
      );
    });

    it('filters by video type', async () => {
      vi.mocked(prisma.media.findMany).mockResolvedValue([]);
      vi.mocked(prisma.media.count).mockResolvedValue(0);

      await service.list(orgId, {
        page: 1,
        pageSize: 20,
        type: 'video',
      });

      expect(prisma.media.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            mimeType: { startsWith: 'video/' },
          }),
        })
      );
    });

    it('searches by filename', async () => {
      vi.mocked(prisma.media.findMany).mockResolvedValue([]);
      vi.mocked(prisma.media.count).mockResolvedValue(0);

      await service.list(orgId, {
        page: 1,
        pageSize: 20,
        search: 'hero',
      });

      expect(prisma.media.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            filename: { contains: 'hero', mode: 'insensitive' },
          }),
        })
      );
    });

    it('calculates pagination correctly', async () => {
      vi.mocked(prisma.media.findMany).mockResolvedValue([]);
      vi.mocked(prisma.media.count).mockResolvedValue(50);

      const result = await service.list(orgId, {
        page: 2,
        pageSize: 20,
      });

      expect(result.meta.count).toBe(50);
      expect(result.meta.previous_page).toBe(1);
      expect(result.meta.next_page).toBe(3);
    });
  });

  describe('get', () => {
    it('returns a single media item', async () => {
      const mockMedia = {
        id: 'media-1',
        filename: 'image.jpg',
        mimeType: 'image/jpeg',
        size: 123456,
        url: 'https://pub-test.r2.dev/org-1/image.jpg',
        storageKey: 'org-1/image.jpg',
        width: 800,
        height: 600,
        duration: null,
        metadata: { format: 'jpg' },
        organizationId: 'org-1',
        createdAt: new Date('2024-01-15'),
        deletedAt: null,
      };

      vi.mocked(prisma.media.findFirst).mockResolvedValue(mockMedia as never);

      const result = await service.get(orgId, 'media-1');

      expect(result.id).toBe('media-1');
      expect(result.filename).toBe('image.jpg');
      expect(result.storage_key).toBe('org-1/image.jpg');
    });

    it('throws NOT_FOUND when media does not exist', async () => {
      vi.mocked(prisma.media.findFirst).mockResolvedValue(null);

      await expect(service.get(orgId, 'not-found')).rejects.toThrow('Media not found');
    });
  });

  describe('uploadFromUrl', () => {
    it('throws error for invalid file type', async () => {
      await expect(
        service.uploadFromUrl(orgId, 'https://example.com/file.exe', {})
      ).rejects.toThrow('File type not allowed');
    });

    it('refuses a path-traversal folder', async () => {
      await expect(
        service.uploadFromUrl(orgId, 'https://example.com/a.png', { folder: '../other-org' })
      ).rejects.toThrow(/Invalid folder/);
    });
  });

  describe('uploadBuffer', () => {
    it('refuses a path-traversal folder before storing', async () => {
      await expect(
        service.uploadBuffer(orgId, Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), 'a.png', {
          folder: '../../x',
        })
      ).rejects.toThrow(/Invalid folder/);
    });
  });

  describe('delete', () => {
    it('soft deletes media', async () => {
      const mockMedia = {
        id: 'media-1',
        storageKey: 'org-1/image.jpg',
        organizationId: 'org-1',
        deletedAt: null,
      };

      vi.mocked(prisma.media.findFirst).mockResolvedValue(mockMedia as never);
      vi.mocked(prisma.media.update).mockResolvedValue({} as never);

      await service.delete(orgId, 'media-1');

      expect(prisma.media.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 'media-1' },
          data: expect.objectContaining({
            deletedAt: expect.any(Date),
          }),
        })
      );
    });

    it('throws NOT_FOUND when media does not exist', async () => {
      vi.mocked(prisma.media.findFirst).mockResolvedValue(null);

      await expect(service.delete(orgId, 'not-found')).rejects.toThrow('Media not found');
    });
  });

  describe('getTransformationUrl', () => {
    it('generates Imageflow transformation URL', async () => {
      const mockMedia = {
        id: 'media-1',
        url: 'https://pub-test.r2.dev/org-1/image.jpg',
        mimeType: 'image/jpeg',
        organizationId: 'org-1',
        deletedAt: null,
      };

      vi.mocked(prisma.media.findFirst).mockResolvedValue(mockMedia as never);

      const result = await service.getTransformationUrl(orgId, 'media-1', {
        width: 300,
        height: 200,
        mode: 'crop',
        quality: 85,
        format: 'webp',
      });

      expect(result.url).toContain('w=300');
      expect(result.url).toContain('h=200');
      expect(result.url).toContain('mode=crop');
      expect(result.url).toContain('quality=85');
      expect(result.url).toContain('format=webp');
    });

    it('throws NOT_FOUND for non-existent media', async () => {
      vi.mocked(prisma.media.findFirst).mockResolvedValue(null);

      await expect(
        service.getTransformationUrl(orgId, 'not-found', { width: 300 })
      ).rejects.toThrow('Media not found');
    });

    it('throws error for non-image media', async () => {
      const mockMedia = {
        id: 'media-1',
        url: 'https://pub-test.r2.dev/org-1/video.mp4',
        mimeType: 'video/mp4',
        organizationId: 'org-1',
        deletedAt: null,
      };

      vi.mocked(prisma.media.findFirst).mockResolvedValue(mockMedia as never);

      await expect(
        service.getTransformationUrl(orgId, 'media-1', { width: 300 })
      ).rejects.toThrow('Transformations only available for images');
    });
  });
});

describe('Media Type Utilities', () => {
  it('isAllowedFileType validates extensions', async () => {
    const { isAllowedFileType } = await import('../../../src/modules/media/media.types.js');

    expect(isAllowedFileType('image.jpg')).toBe(true);
    expect(isAllowedFileType('image.png')).toBe(true);
    expect(isAllowedFileType('video.mp4')).toBe(true);
    expect(isAllowedFileType('document.pdf')).toBe(true);
    expect(isAllowedFileType('file.exe')).toBe(false);
    expect(isAllowedFileType('file.txt')).toBe(false);
  });

  it('getMediaType returns correct type from MIME', async () => {
    const { getMediaType } = await import('../../../src/modules/media/media.types.js');

    expect(getMediaType('image/jpeg')).toBe('image');
    expect(getMediaType('video/mp4')).toBe('video');
    expect(getMediaType('application/pdf')).toBe('document');
    expect(getMediaType('unknown/type')).toBe('raw');
  });

  it('getMimeTypeFromExtension returns correct MIME type', async () => {
    const { getMimeTypeFromExtension } = await import('../../../src/modules/media/media.types.js');

    expect(getMimeTypeFromExtension('image.jpg')).toBe('image/jpeg');
    expect(getMimeTypeFromExtension('image.png')).toBe('image/png');
    expect(getMimeTypeFromExtension('video.mp4')).toBe('video/mp4');
    expect(getMimeTypeFromExtension('document.pdf')).toBe('application/pdf');
    expect(getMimeTypeFromExtension('file.unknown')).toBe('application/octet-stream');
  });

  it('generateStorageKey creates unique key', async () => {
    const { generateStorageKey } = await import('../../../src/modules/media/media.types.js');

    const key1 = generateStorageKey('org-1', 'image.jpg');
    const key2 = generateStorageKey('org-1', 'image.jpg');

    expect(key1).toMatch(/^org-1\/[a-f0-9-]+\.jpg$/);
    expect(key2).toMatch(/^org-1\/[a-f0-9-]+\.jpg$/);
    expect(key1).not.toBe(key2); // Each call generates a unique UUID
  });

  it('generateStorageKey includes folder when provided', async () => {
    const { generateStorageKey } = await import('../../../src/modules/media/media.types.js');

    const key = generateStorageKey('org-1', 'image.jpg', 'blog');

    expect(key).toMatch(/^org-1\/blog\/[a-f0-9-]+\.jpg$/);
  });

  it('extractFilenameFromUrl extracts filename correctly', async () => {
    const { extractFilenameFromUrl } = await import('../../../src/modules/media/media.types.js');

    expect(extractFilenameFromUrl('https://example.com/path/image.jpg')).toBe('image.jpg');
    expect(extractFilenameFromUrl('https://example.com/image.jpg?query=1')).toBe('image.jpg');
    expect(extractFilenameFromUrl('invalid-url')).toBe('file');
  });
});

describe('ImageflowService', () => {
  it('generates URL with all transformation options', async () => {
    const { ImageflowService } = await import('../../../src/modules/media/imageflow.service.js');
    const imageflow = new ImageflowService();

    const url = imageflow.generateUrl('https://pub-test.r2.dev/org-1/image.jpg', {
      width: 400,
      height: 300,
      mode: 'crop',
      quality: 80,
      format: 'webp',
      bgcolor: 'ffffff',
      flip: 'h',
      rotate: 90,
    });

    expect(url).toContain('w=400');
    expect(url).toContain('h=300');
    expect(url).toContain('mode=crop');
    expect(url).toContain('quality=80');
    expect(url).toContain('format=webp');
    expect(url).toContain('bgcolor=ffffff');
    expect(url).toContain('flip=h');
    expect(url).toContain('rotate=90');
  });

  it('generates minimal URL with only width', async () => {
    const { ImageflowService } = await import('../../../src/modules/media/imageflow.service.js');
    const imageflow = new ImageflowService();

    const url = imageflow.generateUrl('https://pub-test.r2.dev/org-1/image.jpg', {
      width: 200,
    });

    expect(url).toContain('w=200');
    expect(url).not.toContain('h=');
    expect(url).not.toContain('mode=');
  });

  it('extracts path from R2 URL correctly', async () => {
    const { ImageflowService } = await import('../../../src/modules/media/imageflow.service.js');
    const imageflow = new ImageflowService();

    const url = imageflow.generateUrl('https://pub-test.r2.dev/org-1/folder/image.jpg', {
      width: 100,
    });

    // Should contain r2 prefix + original path
    expect(url).toContain('r2/org-1/folder/image.jpg');
  });
});
