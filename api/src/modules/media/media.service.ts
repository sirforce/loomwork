import { Prisma } from '@prisma/client';
import { prisma } from '../../shared/database/client.js';
import { ApiError } from '../../shared/errors/api-error.js';
import { isStorageConfigured } from '../../config/storage.js';
import { StorageService } from './storage.service.js';
import { ImageflowService, type ImageflowOptions } from './imageflow.service.js';
import {
  type MediaPaginatedResult,
  type MediaDetail,
  type ListMediaOptions,
  type UploadOptions,
  type TransformOptions,
  formatMediaListItem,
  formatMediaDetail,
  isAllowedFileType,
  getMimeTypeFromExtension,
  generateStorageKey,
  extractFilenameFromUrl,
} from './media.types.js';
import { creditsData, type MediaCreditsInput } from './media-credits.js';

export class MediaService {
  private storage: StorageService;
  private imageflow: ImageflowService;

  constructor() {
    this.storage = new StorageService();
    this.imageflow = new ImageflowService();
  }

  /**
   * List media with pagination and filtering
   */
  async list(organizationId: string, options: ListMediaOptions): Promise<MediaPaginatedResult> {
    const { page, pageSize, type, search } = options;

    const where: Prisma.MediaWhereInput = {
      organizationId,
      deletedAt: null,
    };

    // Filter by type
    if (type) {
      switch (type) {
        case 'image':
          where.mimeType = { startsWith: 'image/' };
          break;
        case 'video':
          where.mimeType = { startsWith: 'video/' };
          break;
        case 'document':
          where.mimeType = { in: ['application/pdf', 'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'] };
          break;
      }
    }

    // Search by filename
    if (search) {
      where.filename = { contains: search, mode: 'insensitive' };
    }

    const [media, total] = await Promise.all([
      prisma.media.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
      prisma.media.count({ where }),
    ]);

    const totalPages = Math.ceil(total / pageSize);

    return {
      meta: {
        count: total,
        previous_page: page > 1 ? page - 1 : null,
        next_page: page < totalPages ? page + 1 : null,
      },
      data: media.map(formatMediaListItem),
    };
  }

  /**
   * Get a single media item by ID
   */
  async get(organizationId: string, mediaId: string): Promise<MediaDetail> {
    const media = await prisma.media.findFirst({
      where: {
        id: mediaId,
        organizationId,
        deletedAt: null,
      },
    });

    if (!media) {
      throw ApiError.notFound('Media not found');
    }

    return formatMediaDetail(media);
  }

  /**
   * Upload media from an external URL
   */
  async uploadFromUrl(
    organizationId: string,
    url: string,
    options: UploadOptions
  ): Promise<MediaDetail> {
    // Validate file type from URL
    const filename = extractFilenameFromUrl(url);
    if (!isAllowedFileType(filename)) {
      throw ApiError.badRequest('File type not allowed');
    }

    if (!isStorageConfigured()) {
      throw ApiError.internal('Storage is not configured');
    }

    // Fetch the file
    const response = await fetch(url);
    if (!response.ok) {
      throw ApiError.badRequest('Failed to fetch file from URL');
    }

    const buffer = Buffer.from(await response.arrayBuffer());
    const mimeType = getMimeTypeFromExtension(filename);
    const storageKey = generateStorageKey(organizationId, filename, options.folder);

    // Upload to R2
    const result = await this.storage.upload(storageKey, buffer, mimeType);

    // Get image dimensions if applicable
    const dimensions = await this.getImageDimensions(buffer, mimeType);

    // Save to database
    const media = await prisma.media.create({
      data: {
        organizationId,
        filename,
        mimeType,
        size: buffer.length,
        url: result.url,
        storageKey: result.key,
        width: dimensions?.width || null,
        height: dimensions?.height || null,
        metadata: {
          originalUrl: url,
        },
      },
    });

    return formatMediaDetail(media);
  }

  /**
   * Upload media from a buffer (for multipart uploads)
   */
  async uploadBuffer(
    organizationId: string,
    buffer: Buffer,
    filename: string,
    options: UploadOptions
  ): Promise<MediaDetail> {
    // Validate file type
    if (!isAllowedFileType(filename)) {
      throw ApiError.badRequest('File type not allowed');
    }

    if (!isStorageConfigured()) {
      throw ApiError.internal('Storage is not configured');
    }

    const mimeType = getMimeTypeFromExtension(filename);
    const storageKey = generateStorageKey(organizationId, filename, options.folder);

    // Upload to R2
    const result = await this.storage.upload(storageKey, buffer, mimeType);

    // Get image dimensions if applicable
    const dimensions = await this.getImageDimensions(buffer, mimeType);

    // Get video duration if applicable
    const duration = mimeType.startsWith('video/') ? await this.getVideoDuration(buffer) : null;

    // Save to database
    const media = await prisma.media.create({
      data: {
        organizationId,
        filename,
        mimeType,
        size: buffer.length,
        url: result.url,
        storageKey: result.key,
        width: dimensions?.width || null,
        height: dimensions?.height || null,
        duration,
        metadata: {
          format: filename.split('.').pop()?.toLowerCase(),
        },
      },
    });

    return formatMediaDetail(media);
  }

  /**
   * Edit a media item's credit and licence fields (spec 063). Only the fields sent change.
   */
  async updateCredits(organizationId: string, mediaId: string, input: MediaCreditsInput): Promise<MediaDetail> {
    const media = await prisma.media.findFirst({ where: { id: mediaId, organizationId, deletedAt: null } });
    if (!media) {
      throw ApiError.notFound('Media not found');
    }
    const updated = await prisma.media.update({ where: { id: mediaId }, data: creditsData(input) });
    return formatMediaDetail(updated);
  }

  /**
   * Soft delete a media item
   */
  async delete(organizationId: string, mediaId: string): Promise<void> {
    const media = await prisma.media.findFirst({
      where: {
        id: mediaId,
        organizationId,
        deletedAt: null,
      },
    });

    if (!media) {
      throw ApiError.notFound('Media not found');
    }

    // Soft delete in database
    await prisma.media.update({
      where: { id: mediaId },
      data: { deletedAt: new Date() },
    });

    // Note: We don't delete from R2 immediately to preserve CDN cache
    // A cleanup job can handle permanent deletion later
  }

  /**
   * Get transformation URL for a media item using Imageflow
   */
  async getTransformationUrl(
    organizationId: string,
    mediaId: string,
    options: TransformOptions
  ): Promise<{ url: string }> {
    const media = await prisma.media.findFirst({
      where: {
        id: mediaId,
        organizationId,
        deletedAt: null,
      },
    });

    if (!media) {
      throw ApiError.notFound('Media not found');
    }

    // Transformations only work on images
    if (!media.mimeType.startsWith('image/')) {
      throw ApiError.badRequest('Transformations only available for images');
    }

    // Convert TransformOptions to ImageflowOptions
    const imageflowOptions: ImageflowOptions = {
      width: options.width,
      height: options.height,
      mode: options.mode,
      quality: options.quality,
      format: options.format,
      bgcolor: options.bgcolor,
      flip: options.flip,
      rotate: options.rotate,
    };

    const url = this.imageflow.generateUrl(media.url, imageflowOptions);
    return { url };
  }

  /**
   * Get image dimensions from buffer
   */
  private async getImageDimensions(
    buffer: Buffer,
    mimeType: string
  ): Promise<{ width: number; height: number } | null> {
    if (!mimeType.startsWith('image/')) {
      return null;
    }

    try {
      // Simple dimension extraction from common image formats
      // For production, consider using a library like 'image-size'
      const dimensions = this.parseImageDimensions(buffer, mimeType);
      return dimensions;
    } catch {
      return null;
    }
  }

  /**
   * Parse image dimensions from buffer
   * Basic implementation for common formats
   */
  private parseImageDimensions(
    buffer: Buffer,
    mimeType: string
  ): { width: number; height: number } | null {
    // JPEG
    if (mimeType === 'image/jpeg' || mimeType === 'image/jpg') {
      return this.parseJpegDimensions(buffer);
    }

    // PNG
    if (mimeType === 'image/png') {
      if (buffer.length >= 24) {
        const width = buffer.readUInt32BE(16);
        const height = buffer.readUInt32BE(20);
        return { width, height };
      }
    }

    // GIF
    if (mimeType === 'image/gif') {
      if (buffer.length >= 10) {
        const width = buffer.readUInt16LE(6);
        const height = buffer.readUInt16LE(8);
        return { width, height };
      }
    }

    // WebP
    if (mimeType === 'image/webp') {
      return this.parseWebpDimensions(buffer);
    }

    return null;
  }

  /**
   * Parse JPEG dimensions
   */
  private parseJpegDimensions(buffer: Buffer): { width: number; height: number } | null {
    let offset = 2;
    while (offset < buffer.length) {
      if (buffer[offset] !== 0xff) {
        return null;
      }
      const marker = buffer[offset + 1];
      // SOF markers
      if (marker !== undefined && marker >= 0xc0 && marker <= 0xc3) {
        const height = buffer.readUInt16BE(offset + 5);
        const width = buffer.readUInt16BE(offset + 7);
        return { width, height };
      }
      const length = buffer.readUInt16BE(offset + 2);
      offset += 2 + length;
    }
    return null;
  }

  /**
   * Parse WebP dimensions
   */
  private parseWebpDimensions(buffer: Buffer): { width: number; height: number } | null {
    if (buffer.length < 30) return null;

    const signature = buffer.slice(0, 4).toString('ascii');
    if (signature !== 'RIFF') return null;

    const format = buffer.slice(8, 12).toString('ascii');
    if (format !== 'WEBP') return null;

    const chunk = buffer.slice(12, 16).toString('ascii');
    if (chunk === 'VP8 ') {
      // Lossy WebP
      const width = buffer.readUInt16LE(26) & 0x3fff;
      const height = buffer.readUInt16LE(28) & 0x3fff;
      return { width, height };
    } else if (chunk === 'VP8L') {
      // Lossless WebP
      const bits = buffer.readUInt32LE(21);
      const width = (bits & 0x3fff) + 1;
      const height = ((bits >> 14) & 0x3fff) + 1;
      return { width, height };
    }

    return null;
  }

  /**
   * Get video duration (placeholder - needs proper implementation)
   */
  private async getVideoDuration(_buffer: Buffer): Promise<number | null> {
    // For production, use a library like 'fluent-ffmpeg' or 'ffprobe'
    // This is a placeholder that returns null
    return null;
  }
}
