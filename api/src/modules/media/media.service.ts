import { Prisma } from '@prisma/client';
import { prisma } from '../../shared/database/client.js';
import { ApiError } from '../../shared/errors/api-error.js';
import { isStorageConfigured } from '../../config/storage.js';
import { OutboundRequestError, outboundRequest } from '../../shared/net/index.js';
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
  generateStorageKey,
  extractFilenameFromUrl,
} from './media.types.js';
import {
  isValidFolder,
  maxBytesForFilename,
  prepareMediaBuffer,
  extensionOf,
} from './content-type.js';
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
   * Upload media from an external URL. The fetch goes through the outbound guard (SSRF), with
   * a timeout, a size cap matching the type's upload limit, and no redirects.
   */
  async uploadFromUrl(
    organizationId: string,
    url: string,
    options: UploadOptions
  ): Promise<MediaDetail> {
    this.assertFolder(options.folder);
    const filename = extractFilenameFromUrl(url);
    if (!extensionOf(filename)) {
      throw ApiError.badRequest('File type not allowed');
    }

    if (!isStorageConfigured()) {
      throw ApiError.internal('Storage is not configured');
    }

    let response;
    try {
      response = await outboundRequest(url, {
        method: 'GET',
        timeoutMs: 30_000,
        maxResponseBytes: maxBytesForFilename(filename),
        maxRedirects: 0,
      });
    } catch (err) {
      if (err instanceof OutboundRequestError) {
        if (err.code === 'TIMEOUT') throw ApiError.badRequest('Timed out fetching file from URL');
        // BLOCKED, INVALID_URL, TOO_LARGE, TOO_MANY_REDIRECTS: safe message for the caller
        throw ApiError.badRequest(err.message);
      }
      throw ApiError.badRequest('Failed to fetch file from URL');
    }

    if (response.status < 200 || response.status >= 300) {
      throw ApiError.badRequest('Failed to fetch file from URL');
    }

    return this.storePrepared(organizationId, filename, response.body, options, { originalUrl: url });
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
    this.assertFolder(options.folder);
    if (!isStorageConfigured()) {
      throw ApiError.internal('Storage is not configured');
    }
    return this.storePrepared(organizationId, filename, buffer, options);
  }

  private assertFolder(folder: string | undefined): void {
    if (!isValidFolder(folder)) {
      throw ApiError.badRequest(
        'Invalid folder: use lowercase letters, digits, hyphens and underscores, with `/` between segments'
      );
    }
  }

  private async storePrepared(
    organizationId: string,
    filename: string,
    buffer: Buffer,
    options: UploadOptions,
    extraMetadata: Record<string, unknown> = {}
  ): Promise<MediaDetail> {
    const prepared = prepareMediaBuffer(filename, buffer);
    if (!prepared.ok) {
      throw ApiError.badRequest(prepared.error.message);
    }
    const { mimeType, mediaType, buffer: body, extension } = prepared.value;
    const storageKey = generateStorageKey(organizationId, filename, options.folder);
    const result = await this.storage.upload(storageKey, body, mimeType);
    const dimensions = await this.getImageDimensions(body, mimeType);
    const duration = mediaType === 'video' ? await this.getVideoDuration(body) : null;

    const media = await prisma.media.create({
      data: {
        organizationId,
        filename,
        mimeType,
        size: body.length,
        url: result.url,
        storageKey: result.key,
        width: dimensions?.width || null,
        height: dimensions?.height || null,
        duration,
        metadata: {
          format: extension,
          ...extraMetadata,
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

    // PNG (signature already checked by prepareMediaBuffer / sniffMediaType)
    if (mimeType === 'image/png') {
      const pngSig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
      if (buffer.length >= 24 && buffer.subarray(0, 8).equals(pngSig)) {
        const width = buffer.readUInt32BE(16);
        const height = buffer.readUInt32BE(20);
        if (width > 0 && height > 0 && width < 0x7fffffff && height < 0x7fffffff) {
          return { width, height };
        }
      }
      return null;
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
