/**
 * Media job types and interfaces
 */

export type MediaAction = 'upload' | 'process' | 'delete' | 'optimize';

/**
 * Base media job data
 */
export interface MediaJobBase {
  action: MediaAction;
  organizationId: string;
  requestId: string;
}

/**
 * Media upload job data
 */
export interface MediaUploadJob extends MediaJobBase {
  action: 'upload';
  data: {
    fileName: string;
    mimeType: string;
    fileSize: number;
    sourceUrl?: string;
    base64Data?: string;
    folder?: string;
    alt?: string;
    caption?: string;
  };
}

/**
 * Media process job data (generate thumbnails, extract metadata)
 */
export interface MediaProcessJob extends MediaJobBase {
  action: 'process';
  mediaId: string;
  operations: {
    generateThumbnails?: boolean;
    extractMetadata?: boolean;
    optimize?: boolean;
  };
}

/**
 * Media delete job data
 */
export interface MediaDeleteJob extends MediaJobBase {
  action: 'delete';
  mediaId: string;
  publicId: string;
}

/**
 * Media optimize job data
 */
export interface MediaOptimizeJob extends MediaJobBase {
  action: 'optimize';
  mediaId: string;
  options?: {
    quality?: number;
    format?: 'webp' | 'avif' | 'auto';
    maxWidth?: number;
    maxHeight?: number;
  };
}

export type MediaJobData = MediaUploadJob | MediaProcessJob | MediaDeleteJob | MediaOptimizeJob;

/**
 * Media job result
 */
export interface MediaJobResult {
  success: boolean;
  mediaId?: string;
  url?: string;
  thumbnails?: Record<string, string>;
  metadata?: Record<string, unknown>;
  error?: string;
}
