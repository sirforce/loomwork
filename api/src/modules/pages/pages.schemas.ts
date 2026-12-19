/** The bodies the page routes accept. Also what a hook's changed input is checked against (spec 067). */
import { baseVersionSchema } from '../versions/stale.js';
import { z } from 'zod';
import { accessInputSchema } from '../visitor-access/access.js';

export const createPageSchema = z.object({
  page_type: z.string().nullable(),
  slug: z.string().min(1).max(255).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
  status: z.enum(['draft', 'published']).default('draft'),
  fields: z.record(z.string(), z.unknown()),
  locale: z.string().default('en'),
  seo: z.record(z.string(), z.unknown()).optional(), // validated in the service (spec 039)
  access: accessInputSchema.optional(), // spec 073
});

export const updatePageSchema = z.object({
  /** Spec 076: the version this save started from; a newer one answers 409 STALE_DRAFT */
  base_version: baseVersionSchema.optional(),
  status: z.enum(['draft', 'published']).optional(),
  fields: z.record(z.string(), z.unknown()).optional(),
  locale: z.string().default('en'),
  seo: z.record(z.string(), z.unknown()).optional(), // validated in the service (spec 039)
  slug: z.string().min(1).max(255).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/).optional(),
  access: accessInputSchema.optional(), // spec 073
});
