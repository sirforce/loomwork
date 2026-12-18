import type { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import { z } from 'zod';
import { apiAuth } from '../../shared/middleware/api-auth.js';
import { ApiError } from '../../shared/errors/api-error.js';
import { MediaService } from './media.service.js';
import { mediaCreditsSchema } from './media-credits.js';
import {
  type MediaType,
  MAX_FILE_SIZES,
} from './media.types.js';
import { isValidFolder } from './content-type.js';

const mediaService = new MediaService();

// Query schemas
const listQuerySchema = z.object({
  page: z.coerce.number().int().positive().default(1),
  page_size: z.coerce.number().int().min(1).max(100).default(20),
  type: z.enum(['image', 'video', 'document']).optional(),
  search: z.string().optional(),
});

// Imageflow transformation query schema
const transformQuerySchema = z.object({
  w: z.coerce.number().int().positive().optional(),
  h: z.coerce.number().int().positive().optional(),
  mode: z.enum(['max', 'crop', 'pad', 'stretch']).optional(),
  quality: z.coerce.number().int().min(1).max(100).optional(),
  format: z.enum(['webp', 'jpg', 'png', 'gif']).optional(),
  bgcolor: z.string().regex(/^[0-9a-fA-F]{6}$/).optional(),
  flip: z.enum(['h', 'v', 'hv']).optional(),
  rotate: z.coerce.number().refine((v) => [90, 180, 270].includes(v)).optional(),
});

// Body schemas
const folderSchema = z
  .string()
  .max(255)
  .refine(isValidFolder, {
    message:
      'Invalid folder: use lowercase letters, digits, hyphens and underscores, with `/` between segments',
  });

const urlUploadSchema = z.object({
  url: z.string().url(),
  folder: folderSchema.optional(),
});

export async function mediaRoutes(fastify: FastifyInstance): Promise<void> {
  // Register multipart support for file uploads
  await fastify.register(import('@fastify/multipart'), {
    limits: {
      fileSize: MAX_FILE_SIZES.video, // Use largest limit
    },
  });

  /**
   * GET /v2/media/
   * List media assets
   */
  fastify.get('/', {
    preHandler: apiAuth('READ'),
    schema: {
      tags: ['Media'],
      summary: 'List media assets',
      security: [{ apiKeyQuery: [] }, { bearerAuth: [] }],
      querystring: {
        type: 'object',
        properties: {
          page: { type: 'integer', default: 1 },
          page_size: { type: 'integer', default: 20, maximum: 100 },
          type: { type: 'string', enum: ['image', 'video', 'document'] },
          search: { type: 'string' },
        },
      },
    },
  }, async (request: FastifyRequest, _reply: FastifyReply) => {
    const validation = listQuerySchema.safeParse(request.query);
    if (!validation.success) {
      throw ApiError.badRequest('Invalid query parameters', {
        errors: validation.error.flatten().fieldErrors,
      });
    }

    const { page, page_size, type, search } = validation.data;
    const organizationId = request.organization!.id;

    return mediaService.list(organizationId, {
      page,
      pageSize: page_size,
      type: type as MediaType | undefined,
      search,
    });
  });

  /**
   * GET /v2/media/:id/
   * Get single media asset
   */
  fastify.get<{ Params: { id: string } }>('/:id/', {
    preHandler: apiAuth('READ'),
    schema: {
      tags: ['Media'],
      summary: 'Get single media asset',
      security: [{ apiKeyQuery: [] }, { bearerAuth: [] }],
      params: {
        type: 'object',
        required: ['id'],
        properties: {
          id: { type: 'string' },
        },
      },
    },
  }, async (request, _reply) => {
    const { id } = request.params;
    const organizationId = request.organization!.id;

    const media = await mediaService.get(organizationId, id);
    return { data: media };
  });

  /**
   * GET /v2/media/:id/transform
   * Get transformed media URL using Imageflow
   */
  fastify.get<{ Params: { id: string } }>('/:id/transform', {
    preHandler: apiAuth('READ'),
    schema: {
      tags: ['Media'],
      summary: 'Get transformed media URL',
      description: 'Generate a transformation URL using Imageflow. Supports resize, crop, format conversion, and more.',
      security: [{ apiKeyQuery: [] }, { bearerAuth: [] }],
      params: {
        type: 'object',
        required: ['id'],
        properties: {
          id: { type: 'string' },
        },
      },
      querystring: {
        type: 'object',
        properties: {
          w: { type: 'integer', description: 'Target width' },
          h: { type: 'integer', description: 'Target height' },
          mode: { type: 'string', enum: ['max', 'crop', 'pad', 'stretch'], description: 'Resize mode: max (fit within), crop (fill), pad (fit with padding), stretch' },
          quality: { type: 'integer', minimum: 1, maximum: 100, description: 'Output quality (1-100)' },
          format: { type: 'string', enum: ['webp', 'jpg', 'png', 'gif'], description: 'Output format' },
          bgcolor: { type: 'string', pattern: '^[0-9a-fA-F]{6}$', description: 'Background color for padding (hex without #)' },
          flip: { type: 'string', enum: ['h', 'v', 'hv'], description: 'Flip: h (horizontal), v (vertical), hv (both)' },
          rotate: { type: 'integer', enum: [90, 180, 270], description: 'Rotation angle' },
        },
      },
    },
  }, async (request, _reply) => {
    const validation = transformQuerySchema.safeParse(request.query);
    if (!validation.success) {
      throw ApiError.badRequest('Invalid query parameters', {
        errors: validation.error.flatten().fieldErrors,
      });
    }

    const { id } = request.params;
    const { w, h, mode, quality, format, bgcolor, flip, rotate } = validation.data;
    const organizationId = request.organization!.id;

    return mediaService.getTransformationUrl(organizationId, id, {
      width: w,
      height: h,
      mode,
      quality,
      format,
      bgcolor,
      flip,
      rotate: rotate as 90 | 180 | 270 | undefined,
    });
  });

  /**
   * POST /v2/media/
   * Upload media (multipart or URL)
   */
  fastify.post('/', {
    preHandler: apiAuth('WRITE'),
    schema: {
      tags: ['Media'],
      summary: 'Upload media',
      description: 'Upload via multipart form or provide a URL to fetch. Files are stored in the configured storage (Azure Blob or any S3-compatible service).',
      security: [{ bearerAuth: [] }],
      consumes: ['multipart/form-data', 'application/json'],
      response: {
        201: {
          type: 'object',
          properties: {
            data: {
              type: 'object',
              properties: {
                id: { type: 'string' },
                filename: { type: 'string' },
                mime_type: { type: 'string' },
                size: { type: 'integer' },
                url: { type: 'string' },
                storage_key: { type: 'string' },
                width: { type: 'integer', nullable: true },
                height: { type: 'integer', nullable: true },
                duration: { type: 'number', nullable: true },
                created_at: { type: 'string' },
              },
            },
          },
        },
      },
    },
  }, async (request: FastifyRequest, reply: FastifyReply) => {
    const organizationId = request.organization!.id;
    const contentType = request.headers['content-type'] || '';

    // Handle multipart form upload
    if (contentType.includes('multipart/form-data')) {
      const data = await request.file();

      if (!data) {
        throw ApiError.badRequest('No file provided');
      }

      // Read file into buffer (per-type size and content checks happen in uploadBuffer)
      const chunks: Buffer[] = [];
      for await (const chunk of data.file) {
        chunks.push(chunk);
      }
      const buffer = Buffer.concat(chunks);

      const folder = (data.fields.folder as { value?: string })?.value;
      if (folder !== undefined && !isValidFolder(folder)) {
        throw ApiError.badRequest(
          'Invalid folder: use lowercase letters, digits, hyphens and underscores, with `/` between segments'
        );
      }

      const media = await mediaService.uploadBuffer(organizationId, buffer, data.filename, {
        folder,
      });

      reply.status(201);
      return { data: media };
    }

    // Handle JSON body with URL
    const validation = urlUploadSchema.safeParse(request.body);
    if (!validation.success) {
      throw ApiError.badRequest('Invalid request body', {
        errors: validation.error.flatten().fieldErrors,
      });
    }

    const { url, folder } = validation.data;

    const media = await mediaService.uploadFromUrl(organizationId, url, { folder });

    reply.status(201);
    return { data: media };
  });

  /**
   * PATCH /v2/media/:id/
   * Edit credit and licence fields (spec 063)
   */
  fastify.patch<{ Params: { id: string } }>('/:id/', {
    preHandler: apiAuth('WRITE'),
    schema: {
      tags: ['Media'],
      summary: 'Edit media credit and licence',
      description:
        'Sets the credit line, creator, creator URL, licence name, licence URL and acquire-licence page of a media item. ' +
        'They feed ImageObject and VideoObject structured data (creditText, creator, license, acquireLicensePage). ' +
        'Send only the fields to change; an empty string or null clears one. URLs must be http(s).',
      security: [{ bearerAuth: [] }],
      params: {
        type: 'object',
        required: ['id'],
        properties: {
          id: { type: 'string' },
        },
      },
      body: {
        type: 'object',
        additionalProperties: false,
        properties: {
          credit: { type: ['string', 'null'], maxLength: 500 },
          creator: { type: ['string', 'null'], maxLength: 500 },
          creator_url: { type: ['string', 'null'], maxLength: 500 },
          license: { type: ['string', 'null'], maxLength: 500 },
          license_url: { type: ['string', 'null'], maxLength: 500 },
          acquire_license_page: { type: ['string', 'null'], maxLength: 500 },
        },
      },
    },
  }, async (request, _reply) => {
    const parsed = mediaCreditsSchema.safeParse(request.body ?? {});
    if (!parsed.success) {
      throw ApiError.badRequest(parsed.error.issues.map((i) => `${i.path.join('.') || 'body'}: ${i.message}`).join('; '));
    }
    const media = await mediaService.updateCredits(request.organization!.id, request.params.id, parsed.data);
    return { data: media };
  });

  /**
   * DELETE /v2/media/:id/
   * Soft delete media
   */
  fastify.delete<{ Params: { id: string } }>('/:id/', {
    preHandler: apiAuth('WRITE'),
    schema: {
      tags: ['Media'],
      summary: 'Delete media',
      description: 'Soft deletes the media record. The file remains in R2 for CDN cache purposes and can be permanently deleted by a cleanup job.',
      security: [{ bearerAuth: [] }],
      params: {
        type: 'object',
        required: ['id'],
        properties: {
          id: { type: 'string' },
        },
      },
    },
  }, async (request, reply) => {
    const { id } = request.params;
    const organizationId = request.organization!.id;

    await mediaService.delete(organizationId, id);

    reply.status(204).send();
  });
}
