import { Worker, Job } from 'bullmq';
import { getRedisConnection, QUEUE_NAMES } from '../queue.config.js';
import { prisma } from '../../shared/database/client.js';
import type {
  MediaJobData,
  MediaJobResult,
  MediaUploadJob,
  MediaProcessJob,
  MediaDeleteJob,
  MediaOptimizeJob,
} from './media.types.js';

let mediaWorker: Worker<MediaJobData, MediaJobResult> | null = null;

/**
 * Process media jobs
 */
async function processMediaJob(job: Job<MediaJobData>): Promise<MediaJobResult> {
  const { action, requestId } = job.data;

  console.log(`Processing media job: ${action}`, { requestId, jobId: job.id });

  try {
    switch (action) {
      case 'upload':
        return await processUpload(job.data as MediaUploadJob);
      case 'process':
        return await processMedia(job.data as MediaProcessJob);
      case 'delete':
        return await processDelete(job.data as MediaDeleteJob);
      case 'optimize':
        return await processOptimize(job.data as MediaOptimizeJob);
      default:
        throw new Error(`Unknown media action: ${action}`);
    }
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : 'Unknown error';
    console.error(`Failed to process media job: ${action}`, {
      requestId,
      jobId: job.id,
      error: errorMessage,
    });
    throw error;
  }
}

/**
 * Process media upload
 */
async function processUpload(job: MediaUploadJob): Promise<MediaJobResult> {
  const { organizationId, data } = job;
  const { fileName, mimeType, fileSize, sourceUrl, folder } = data;

  // In a real implementation, this would:
  // 1. Download from sourceUrl or decode base64Data
  // 2. Upload to cloud storage (R2/S3/Cloudinary)
  // 3. Store metadata in database

  const storageKey = `${organizationId}/${folder || 'uploads'}/${Date.now()}-${fileName}`;

  // For now, create a placeholder record
  const media = await prisma.media.create({
    data: {
      filename: fileName,
      mimeType,
      size: fileSize,
      url: sourceUrl || `https://placeholder.com/${fileName}`,
      storageKey,
      width: null,
      height: null,
      organizationId,
    },
  });

  console.log(`Uploaded media: ${media.id}`, { filename: fileName });

  return {
    success: true,
    mediaId: media.id,
    url: media.url,
  };
}

/**
 * Process media (generate thumbnails, extract metadata)
 */
async function processMedia(job: MediaProcessJob): Promise<MediaJobResult> {
  const { mediaId, operations } = job;

  const media = await prisma.media.findUnique({
    where: { id: mediaId },
  });

  if (!media) {
    return { success: false, error: 'Media not found' };
  }

  const result: MediaJobResult = {
    success: true,
    mediaId,
    thumbnails: {},
    metadata: {},
  };

  if (operations.generateThumbnails) {
    // In a real implementation, generate thumbnails via storage transformations
    result.thumbnails = {
      small: `${media.url}?w=150&h=150`,
      medium: `${media.url}?w=300&h=300`,
      large: `${media.url}?w=600&h=600`,
    };
    console.log(`Generated thumbnails for media: ${mediaId}`);
  }

  if (operations.extractMetadata) {
    // In a real implementation, extract EXIF data, dimensions, etc.
    result.metadata = {
      format: media.mimeType,
      size: media.size,
      width: media.width,
      height: media.height,
    };
    console.log(`Extracted metadata for media: ${mediaId}`);
  }

  if (operations.optimize) {
    // In a real implementation, optimize via cloud service
    console.log(`Optimized media: ${mediaId}`);
  }

  return result;
}

/**
 * Process media deletion
 */
async function processDelete(job: MediaDeleteJob): Promise<MediaJobResult> {
  const { mediaId, publicId } = job;

  // In a real implementation, delete from cloud storage
  console.log(`Deleting from cloud storage: ${publicId}`);

  // Soft delete from database
  await prisma.media.update({
    where: { id: mediaId },
    data: { deletedAt: new Date() },
  });

  console.log(`Deleted media: ${mediaId}`);

  return { success: true, mediaId };
}

/**
 * Process media optimization
 */
async function processOptimize(job: MediaOptimizeJob): Promise<MediaJobResult> {
  const { mediaId, options = {} } = job;

  const media = await prisma.media.findUnique({
    where: { id: mediaId },
  });

  if (!media) {
    return { success: false, error: 'Media not found' };
  }

  // In a real implementation, create optimized version via cloud service
  const optimizedUrl = media.url + '?' + new URLSearchParams({
    ...(options.quality ? { q: options.quality.toString() } : {}),
    ...(options.format ? { f: options.format } : {}),
    ...(options.maxWidth ? { w: options.maxWidth.toString() } : {}),
    ...(options.maxHeight ? { h: options.maxHeight.toString() } : {}),
  }).toString();

  console.log(`Optimized media: ${mediaId}`, { options });

  return {
    success: true,
    mediaId,
    url: optimizedUrl,
  };
}

/**
 * Create the media worker
 */
export function createMediaWorker(): Worker<MediaJobData, MediaJobResult> {
  if (mediaWorker) {
    return mediaWorker;
  }

  mediaWorker = new Worker<MediaJobData, MediaJobResult>(
    QUEUE_NAMES.MEDIA,
    processMediaJob,
    {
      connection: getRedisConnection(),
      concurrency: 3, // Lower concurrency for media processing
    }
  );

  mediaWorker.on('completed', (job) => {
    console.log(`Media job completed: ${job.id}`);
  });

  mediaWorker.on('failed', (job, err) => {
    console.error(`Media job failed: ${job?.id}`, err.message);
  });

  return mediaWorker;
}

/**
 * Close the media worker
 */
export async function closeMediaWorker(): Promise<void> {
  if (mediaWorker) {
    await mediaWorker.close();
    mediaWorker = null;
  }
}
