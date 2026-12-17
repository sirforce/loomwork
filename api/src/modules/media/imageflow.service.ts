import crypto from 'crypto';
import { loadEnv } from '../../config/env.js';

/**
 * Imageflow transformation options
 */
export interface ImageflowOptions {
  width?: number | undefined;
  height?: number | undefined;
  mode?: 'max' | 'crop' | 'pad' | 'stretch' | undefined;
  quality?: number | undefined;
  format?: 'webp' | 'jpg' | 'png' | 'gif' | undefined;
  bgcolor?: string | undefined;
  flip?: 'h' | 'v' | 'hv' | undefined;
  rotate?: 90 | 180 | 270 | undefined;
  crop?: { x1: number; y1: number; x2: number; y2: number } | undefined;
}

/**
 * Service for generating Imageflow transformation URLs
 */
export class ImageflowService {
  private baseUrl: string;
  private securityKey: string | undefined;
  private allowUnsigned: boolean;

  constructor() {
    const env = loadEnv();
    this.baseUrl = env.IMAGEFLOW_URL;
    this.securityKey = env.IMAGEFLOW_SECURITY_KEY;
    this.allowUnsigned = env.IMAGEFLOW_ALLOW_UNSIGNED;
  }

  /**
   * Generate a transformation URL for an image
   */
  generateUrl(imageUrl: string, options: ImageflowOptions): string {
    const params = new URLSearchParams();

    // Dimensions
    if (options.width) {
      params.set('w', options.width.toString());
    }
    if (options.height) {
      params.set('h', options.height.toString());
    }

    // Resize mode
    if (options.mode) {
      params.set('mode', options.mode);
    }

    // Quality
    if (options.quality) {
      params.set('quality', options.quality.toString());
    }

    // Format
    if (options.format) {
      params.set('format', options.format);
    }

    // Background color (for padding)
    if (options.bgcolor) {
      params.set('bgcolor', options.bgcolor);
    }

    // Flip
    if (options.flip) {
      params.set('flip', options.flip);
    }

    // Rotate
    if (options.rotate) {
      params.set('rotate', options.rotate.toString());
    }

    // Crop region
    if (options.crop) {
      const { x1, y1, x2, y2 } = options.crop;
      params.set('crop', `${x1},${y1},${x2},${y2}`);
    }

    // Build the URL path from the image URL
    const path = this.extractPath(imageUrl);
    const queryString = params.toString();

    let url = `${this.baseUrl}/${path}`;
    if (queryString) {
      url += `?${queryString}`;
    }

    // Add signature if required
    if (!this.allowUnsigned && this.securityKey) {
      url = this.signUrl(url);
    }

    return url;
  }

  /**
   * Extract path from full R2 URL for Imageflow
   * e.g., https://pub-xxx.r2.dev/org_123/image.jpg -> r2/org_123/image.jpg
   */
  private extractPath(imageUrl: string): string {
    try {
      const url = new URL(imageUrl);
      // Return r2 prefix + path for Imageflow source mapping
      return `r2${url.pathname}`;
    } catch {
      // If not a valid URL, assume it's already a path
      return imageUrl;
    }
  }

  /**
   * Sign URL with HMAC-SHA256
   */
  private signUrl(url: string): string {
    if (!this.securityKey) {
      throw new Error('Security key required for signed URLs');
    }

    const hmac = crypto.createHmac('sha256', this.securityKey);
    hmac.update(url);
    const signature = hmac.digest('base64url');

    const separator = url.includes('?') ? '&' : '?';
    return `${url}${separator}s=${signature}`;
  }
}

/**
 * Check if Imageflow is configured
 */
export function isImageflowConfigured(): boolean {
  const env = loadEnv();
  return !!env.IMAGEFLOW_URL;
}
