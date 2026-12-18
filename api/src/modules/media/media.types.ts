import type { Media } from '@prisma/client';
import { creditsOf, type MediaCredits } from './media-credits.js';

/**
 * Media types
 */
export type MediaType = 'image' | 'video' | 'document' | 'raw';

/**
 * Allowed file extensions by type
 */
export const ALLOWED_EXTENSIONS: Record<MediaType, string[]> = {
  image: ['jpg', 'jpeg', 'png', 'gif', 'webp', 'svg', 'avif'],
  // m4a is ISO-BMFF audio (same container family as mp4); samples ship press mixes as .m4a
  video: ['mp4', 'webm', 'mov', 'avi', 'm4a'],
  // zip is download-only (attachment headers); samples ship a press-photos archive
  document: ['pdf', 'doc', 'docx', 'zip'],
  raw: [],
};

/**
 * Max file sizes in bytes
 */
export const MAX_FILE_SIZES: Record<MediaType, number> = {
  image: 10 * 1024 * 1024, // 10 MB
  video: 100 * 1024 * 1024, // 100 MB
  document: 25 * 1024 * 1024, // 25 MB
  raw: 10 * 1024 * 1024, // 10 MB default
};

/**
 * MIME type to media type mapping
 */
export const MIME_TYPE_MAP: Record<string, MediaType> = {
  'image/jpeg': 'image',
  'image/jpg': 'image',
  'image/png': 'image',
  'image/gif': 'image',
  'image/webp': 'image',
  'image/svg+xml': 'image',
  'image/avif': 'image',
  'video/mp4': 'video',
  'audio/mp4': 'video',
  'video/webm': 'video',
  'video/quicktime': 'video',
  'video/x-msvideo': 'video',
  'application/pdf': 'document',
  'application/msword': 'document',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'document',
  'application/zip': 'document',
};

/**
 * Extension to MIME type mapping
 */
export const EXTENSION_TO_MIME: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  gif: 'image/gif',
  webp: 'image/webp',
  svg: 'image/svg+xml',
  avif: 'image/avif',
  mp4: 'video/mp4',
  m4a: 'audio/mp4',
  webm: 'video/webm',
  mov: 'video/quicktime',
  avi: 'video/x-msvideo',
  pdf: 'application/pdf',
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  zip: 'application/zip',
};

/**
 * Paginated result wrapper
 */
export interface MediaPaginatedResult {
  meta: {
    count: number;
    previous_page: number | null;
    next_page: number | null;
  };
  data: MediaListItem[];
}

/**
 * Media response format for list endpoints
 */
export interface MediaListItem extends MediaCredits {
  id: string;
  filename: string;
  mime_type: string;
  size: number;
  url: string;
  width: number | null;
  height: number | null;
  duration: number | null;
  created_at: string;
}

/**
 * Media response format for single item
 */
export interface MediaDetail extends MediaListItem {
  storage_key: string;
  metadata: Record<string, unknown> | null;
}

/**
 * Options for listing media
 */
export interface ListMediaOptions {
  page: number;
  pageSize: number;
  type?: MediaType | undefined;
  search?: string | undefined;
}

/**
 * Upload options
 */
export interface UploadOptions {
  folder?: string | undefined;
}

/**
 * URL upload input
 */
export interface UrlUploadInput {
  url: string;
  folder?: string;
}

/**
 * Transformation options for Imageflow
 */
export interface TransformOptions {
  width?: number | undefined;
  height?: number | undefined;
  mode?: 'max' | 'crop' | 'pad' | 'stretch' | undefined;
  quality?: number | undefined;
  format?: 'webp' | 'jpg' | 'png' | 'gif' | undefined;
  bgcolor?: string | undefined;
  flip?: 'h' | 'v' | 'hv' | undefined;
  rotate?: 90 | 180 | 270 | undefined;
}

/**
 * Get media type from MIME type
 */
export function getMediaType(mimeType: string): MediaType {
  return MIME_TYPE_MAP[mimeType] || 'raw';
}

/**
 * Get media type from filename extension
 */
export function getMediaTypeFromExtension(filename: string): MediaType | null {
  const ext = filename.split('.').pop()?.toLowerCase();
  if (!ext) return null;

  for (const [type, extensions] of Object.entries(ALLOWED_EXTENSIONS)) {
    if (extensions.includes(ext)) {
      return type as MediaType;
    }
  }

  return null;
}

/**
 * Get MIME type from filename extension
 */
export function getMimeTypeFromExtension(filename: string): string {
  const ext = filename.split('.').pop()?.toLowerCase();
  if (!ext) return 'application/octet-stream';
  return EXTENSION_TO_MIME[ext] || 'application/octet-stream';
}

/**
 * Validate file type
 */
export function isAllowedFileType(filename: string, mimeType?: string): boolean {
  const ext = filename.split('.').pop()?.toLowerCase();
  if (!ext) return false;

  // Check extension
  const allExtensions = Object.values(ALLOWED_EXTENSIONS).flat();
  if (!allExtensions.includes(ext)) return false;

  // Check MIME type if provided
  if (mimeType && !MIME_TYPE_MAP[mimeType]) {
    return false;
  }

  return true;
}

/**
 * Validate file size
 */
export function isAllowedFileSize(size: number, mediaType: MediaType): boolean {
  return size <= MAX_FILE_SIZES[mediaType];
}

/**
 * Format media response from database model
 */
export function formatMediaListItem(media: Media): MediaListItem {
  return {
    id: media.id,
    filename: media.filename,
    mime_type: media.mimeType,
    size: media.size,
    url: media.url,
    width: media.width,
    height: media.height,
    duration: media.duration,
    created_at: media.createdAt.toISOString(),
    ...creditsOf(media),
  };
}

/**
 * Format media detail response
 */
export function formatMediaDetail(media: Media): MediaDetail {
  return {
    id: media.id,
    filename: media.filename,
    mime_type: media.mimeType,
    size: media.size,
    url: media.url,
    width: media.width,
    height: media.height,
    duration: media.duration,
    created_at: media.createdAt.toISOString(),
    ...creditsOf(media),
    storage_key: media.storageKey,
    metadata: media.metadata as Record<string, unknown> | null,
  };
}

/**
 * Generate a unique storage key for a file.
 * `folder` must already have been checked with `isValidFolder` (no `..` or absolute paths).
 */
export function generateStorageKey(
  organizationId: string,
  filename: string,
  folder?: string
): string {
  const uuid = crypto.randomUUID();
  const ext = filename.split('.').pop()?.toLowerCase() || 'bin';
  const safeName = `${uuid}.${ext}`;

  if (folder) {
    return `${organizationId}/${folder}/${safeName}`;
  }
  return `${organizationId}/${safeName}`;
}

/**
 * Extract filename from URL
 */
export function extractFilenameFromUrl(url: string): string {
  try {
    const urlObj = new URL(url);
    const pathname = urlObj.pathname;
    const filename = pathname.split('/').pop() ?? 'file';
    // Remove query params if present
    const cleanFilename = filename.split('?')[0];
    return cleanFilename ?? 'file';
  } catch {
    return 'file';
  }
}
