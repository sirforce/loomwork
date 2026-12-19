import { baseVersionSchema } from '../versions/stale.js';
import { accessInputSchema } from '../visitor-access/access.js';
/** The bodies the post routes accept. Also what a hook's changed input is checked against (spec 067). */
import { z } from 'zod';

export const createPostSchema = z.object({
  title: z.string().min(1).max(255),
  slug: z.string().min(1).max(255),
  body: z.string().max(100_000).optional(),
  status: z.enum(['draft', 'published']).default('draft'),
  summary: z.string().optional(),
  featured_image: z.string().url().optional(),
  featured_image_alt: z.string().optional(),
  seo_title: z.string().optional(),
  meta_description: z.string().optional(),
  author: z.string().min(1),
  categories: z.array(z.string()).optional(),
  tags: z.array(z.string()).optional(),
  locale: z.string().default('en'),
  seo: z.record(z.string(), z.unknown()).optional(), // validated in the service (spec 039)
  access: accessInputSchema.optional(), // spec 073
});

export const updatePostSchema = z.object({
  /** Spec 076: the version this save started from; a newer one answers 409 STALE_DRAFT */
  base_version: baseVersionSchema.optional(),
  title: z.string().min(1).max(255).optional(),
  body: z.string().max(100_000).optional(),
  status: z.enum(['draft', 'published']).optional(),
  summary: z.string().optional(),
  featured_image: z.string().url().optional().nullable(),
  featured_image_alt: z.string().optional().nullable(),
  seo_title: z.string().optional().nullable(),
  meta_description: z.string().optional().nullable(),
  author: z.string().min(1).optional(),
  categories: z.array(z.string()).optional(),
  tags: z.array(z.string()).optional(),
  locale: z.string().default('en'),
  seo: z.record(z.string(), z.unknown()).optional(), // validated in the service (spec 039)
  access: accessInputSchema.optional(), // spec 073
  slug: z.string().min(1).max(255).optional(),
});
