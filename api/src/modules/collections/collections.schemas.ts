import { baseVersionSchema } from '../versions/stale.js';
import { accessInputSchema } from '../visitor-access/access.js';
/** The bodies the collection item routes accept. Also what a hook's changed input is checked against (spec 067). */
import { z } from 'zod';

export const createItemSchema = z.object({
  key: z.string().min(1).max(255),
  status: z.enum(['draft', 'published']).default('draft'),
  fields: z.record(z.string(), z.unknown()),
  locale: z.string().default('en'),
  seo: z.record(z.string(), z.unknown()).optional(), // validated in the service (spec 039)
  access: accessInputSchema.optional(), // spec 073
});

export const updateItemSchema = z.object({
  /** Spec 076: the version this save started from; a newer one answers 409 STALE_DRAFT */
  base_version: baseVersionSchema.optional(),
  status: z.enum(['draft', 'published']).optional(),
  fields: z.record(z.string(), z.unknown()).optional(),
  locale: z.string().default('en'),
  seo: z.record(z.string(), z.unknown()).optional(), // validated in the service (spec 039)
  access: accessInputSchema.optional(), // spec 073
});
