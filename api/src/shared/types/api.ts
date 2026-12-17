import { z } from 'zod';
import { DEFAULT_LEVELS, MAX_LEVELS } from '../../config/constants.js';

// Common query parameters shared by the content API endpoints
export const commonQuerySchema = z.object({
  auth_token: z.string().optional(),
  preview: z.coerce.number().optional().transform(val => val === 1),
  levels: z.coerce.number().int().min(1).max(MAX_LEVELS).default(DEFAULT_LEVELS),
  locale: z.string().optional(),
});

export type CommonQuery = z.infer<typeof commonQuerySchema>;

// Standard API response wrapper
export interface ApiResponse<T> {
  data: T;
}

// Async operation response (for write operations)
export interface AsyncResponse {
  status: 'accepted';
  message: string;
  job_id?: string;
}

// Common field schemas
export const slugSchema = z
  .string()
  .min(1)
  .max(255)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Slug must be lowercase alphanumeric with hyphens');

export const titleSchema = z.string().min(1).max(255);

export const contentStatusSchema = z.enum(['draft', 'published', 'scheduled', 'archived']);

export type ContentStatus = z.infer<typeof contentStatusSchema>;
