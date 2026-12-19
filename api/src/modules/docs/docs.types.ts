/** Versioned documentation workspaces (spec 075): what the routes accept. */
import { z } from 'zod';
import { MAX_TREE_DEPTH } from './places.js';
import { accessInputSchema } from '../visitor-access/access.js';

export const DOC_SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
/** A version's label: `2.0`, `next`, `2025-lts`. Never `latest`, which is the alias for whichever is the latest. */
export const DOC_LABEL = /^[A-Za-z0-9][A-Za-z0-9._-]{0,39}$/;
export const MAX_DOC_DEPTH = MAX_TREE_DEPTH;
export const MAX_DOC_PAGES = 5000;

const key = z.string().min(1).max(60).regex(DOC_SLUG, 'A key is lower-case letters, digits and hyphens');
const label = z.string().regex(DOC_LABEL, 'A label is letters, digits, ".", "-" and "_", at most 40 long').refine((v) => v.toLowerCase() !== 'latest', '"latest" is the alias for the latest version, and cannot be a label');
const slug = z.string().min(1).max(100).regex(DOC_SLUG, 'A slug is lower-case letters, digits and hyphens');
const locale = z.string().regex(/^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$/);
/** Where a workspace's pages live on the site. `{path}` is needed; `{workspace}` and `{version}` are there to use. */
export const urlPattern = z
  .string()
  .min(2)
  .max(200)
  .regex(/^\/[A-Za-z0-9/_.{}-]*$/, 'A URL pattern starts with "/" and is letters, digits, "/", "-", "_", "." and the three variables')
  .refine((v) => v.includes('{path}'), 'A URL pattern needs {path}')
  .refine((v) => (v.match(/\{[^}]*\}/g) ?? []).every((m) => ['{workspace}', '{version}', '{path}'].includes(m)), 'The variables are {workspace}, {version} and {path}')
  .refine((v) => !v.includes('//') && !v.includes('..'), 'A URL pattern has no "//" and no ".."');

export const createWorkspaceSchema = z
  .object({
    key,
    name: z.string().trim().min(1).max(100),
    maintainers: z.array(z.string().email().max(254)).max(50).optional(),
    locales: z.object({ locales: z.array(locale).min(1).max(50), default_locale: locale }).strict().nullable().optional(),
    url_pattern: urlPattern.optional(),
  })
  .strict();
export const updateWorkspaceSchema = createWorkspaceSchema.omit({ key: true }).partial().strict();

export const createVersionSchema = z.object({ label, copy_from: z.union([label, z.literal('latest'), z.null()]).optional() }).strict();
export const updateVersionSchema = z
  .object({ label: label.optional(), status: z.enum(['draft', 'published', 'archived']).optional(), indexable: z.boolean().optional() })
  .strict()
  .refine((v) => Object.keys(v).length > 0, 'Nothing to change');

const pageContent = {
  title: z.string().trim().min(1).max(255),
  body: z.string().max(100_000),
  summary: z.string().max(500),
  status: z.enum(['draft', 'published']),
  locale,
  seo: z.record(z.string(), z.unknown()),
  access: accessInputSchema,
  /** The slug of the page it sits under; null for the top */
  parent: slug.nullable(),
  /** Its place among its siblings (0 first). Left out on create: last */
  order: z.number().int().min(0).max(100_000),
};
export const createDocPageSchema = z
  .object({ slug, title: pageContent.title, body: pageContent.body.default(''), summary: pageContent.summary.optional(), status: pageContent.status.default('draft'), locale: pageContent.locale.optional(), seo: pageContent.seo.optional(), access: pageContent.access.optional(), parent: pageContent.parent.optional(), order: pageContent.order.optional() })
  .strict();
export const updateDocPageSchema = z
  .object({ base_version: z.number().int().min(0).max(1_000_000).optional(), slug: slug.optional(), title: pageContent.title.optional(), body: pageContent.body.optional(), summary: pageContent.summary.optional(), status: pageContent.status.optional(), locale: pageContent.locale.optional(), seo: pageContent.seo.optional(), access: pageContent.access.optional(), parent: pageContent.parent.optional(), order: pageContent.order.optional() })
  .strict()
  .refine((v) => Object.keys(v).length > 0, 'Nothing to change');

export const deliveryQuery = z.object({ locale: locale.optional(), preview: z.coerce.number().optional().transform((v) => v === 1), seo: z.enum(['0', '1', 'true', 'false']).optional() });

export type CreateWorkspaceInput = z.infer<typeof createWorkspaceSchema>;
export type UpdateWorkspaceInput = z.infer<typeof updateWorkspaceSchema>;
export type CreateVersionInput = z.infer<typeof createVersionSchema>;
export type UpdateVersionInput = z.infer<typeof updateVersionSchema>;
export type CreateDocPageInput = z.infer<typeof createDocPageSchema>;
export type UpdateDocPageInput = z.infer<typeof updateDocPageSchema>;
