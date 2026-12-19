/**
 * SEO routes (spec 039).
 *
 * Public (read key): /v2/seo/site/, robots.txt, llms.txt, llms-full.txt,
 * sitemap.xml, sitemaps/{name}.xml, redirects/.
 * Admin: /v2/admin/seo/site/, /v2/admin/seo/audit/, /v2/admin/redirects/.
 */
import type { FastifyInstance, FastifyReply } from 'fastify';
import { z } from 'zod';
import { apiAuth } from '../../shared/middleware/api-auth.js';
import { adminAuth } from '../../shared/middleware/admin-auth.js';
import { ApiError } from '../../shared/errors/api-error.js';
import { changedTemplateProblems, redirectInputSchema, redirectUpdateSchema, siteSettingsSchema } from './seo.schemas.js';
import { getStoredSite, loadSeoContext, saveSite } from './site.service.js';
import { bannersForRead } from './banners.js';
import { resolveSharing } from './social.js';
import type { SiteSettings } from './seo.types.js';
import { SEO_VARIABLES } from '@loomwork-cms/forms';
import { requestShareCards } from '../share-cards/request.js';
import { auditSeo, llmsFullTxt, llmsTxt, robotsTxt, sitemapFor, sitemapIndex } from './seo.service.js';
import {
  activeRedirects,
  createRedirect,
  deleteRedirect,
  listRedirects,
  lookupRedirect,
  updateRedirect,
} from './redirects.service.js';

const fieldErrors = (e: z.ZodError) => e.flatten().fieldErrors as Record<string, string[]>;

function text(reply: FastifyReply, type: string, body: string) {
  return reply.type(type).header('Cache-Control', 'public, max-age=300').send(body);
}

/** Public SEO outputs, registered under /v2/seo. */
export async function seoPublicRoutes(fastify: FastifyInstance): Promise<void> {
  const read = { preHandler: apiAuth('READ') };
  const tags = ['SEO'];
  const security = [{ apiKeyQuery: [] }, { bearerAuth: [] }];

  fastify.get(
    '/site/',
    {
      ...read,
      schema: {
        tags,
        security,
        summary: 'Public site settings',
        description:
          'Banners (spec 061) are filtered to those active now; `banners_next_change_at` is the next scheduled start or end, so caches can expire then. With `preview=1` (write key) every banner is returned with its window. `sharing` (spec 062) always comes with its defaults filled in.',
        querystring: { type: 'object', properties: { preview: { type: 'string' } } },
      },
    },
    async (request) => {
      const { site: stored } = await loadSeoContext(request.organization!.id);
      const site = { ...stored, sharing: resolveSharing(stored.sharing) };
      if (!Array.isArray(site.banners)) return { data: site };
      const { preview } = request.query as { preview?: string };
      const read = bannersForRead(site.banners, new Date(), { preview: preview === '1' || preview === 'true' });
      return { data: { ...site, ...read } };
    }
  );

  fastify.get('/robots.txt', { ...read, schema: { tags, security, summary: 'robots.txt for the site' } }, async (request, reply) =>
    text(reply, 'text/plain; charset=utf-8', await robotsTxt(request.organization!.id))
  );

  fastify.get('/llms.txt', { ...read, schema: { tags, security, summary: 'llms.txt: summary and key links' } }, async (request, reply) =>
    text(reply, 'text/plain; charset=utf-8', await llmsTxt(request.organization!.id))
  );

  fastify.get('/llms-full.txt', { ...read, schema: { tags, security, summary: 'llms-full.txt: the full Markdown corpus' } }, async (request, reply) =>
    text(reply, 'text/plain; charset=utf-8', await llmsFullTxt(request.organization!.id))
  );

  fastify.get('/sitemap.xml', { ...read, schema: { tags, security, summary: 'Sitemap index' } }, async (request, reply) =>
    text(reply, 'application/xml; charset=utf-8', await sitemapIndex(request.organization!.id))
  );

  fastify.get<{ Params: { file: string } }>(
    '/sitemaps/:file',
    { ...read, schema: { tags, security, summary: 'Child sitemap: pages.xml, posts.xml or <collection-key>.xml' } },
    async (request, reply) => {
      const name = request.params.file.replace(/\.xml$/, '');
      const xml = await sitemapFor(request.organization!.id, name);
      if (xml === null) throw ApiError.notFound('Sitemap', name);
      return text(reply, 'application/xml; charset=utf-8', xml);
    }
  );

  fastify.get(
    '/redirects/',
    {
      ...read,
      schema: {
        tags,
        security,
        summary: 'Active redirects; with ?path= returns the match for that path (and counts a hit)',
        querystring: {
          type: 'object',
          properties: { path: { type: 'string', maxLength: 2048 } },
        },
      },
    },
    async (request) => {
      const { path } = request.query as { path?: string };
      const organizationId = request.organization!.id;
      if (path !== undefined) {
        if (path.length > 2048) {
          throw new ApiError({ status: 400, code: 'BAD_REQUEST', message: 'path must be at most 2048 characters' });
        }
        const match = await lookupRedirect(organizationId, path);
        if (!match) {
          throw new ApiError({ status: 404, code: 'NOT_FOUND', message: `No redirect matches the path '${path}'` });
        }
        return { data: match };
      }
      return { data: await activeRedirects(organizationId) };
    }
  );
}

/** Admin SEO settings and audit, registered under /v2/admin/seo. */
export async function adminSeoRoutes(fastify: FastifyInstance): Promise<void> {
  const tags = ['Admin SEO'];

  fastify.get('/site/', { preHandler: adminAuth(), schema: { tags, summary: 'Site SEO settings (stored values)' } }, async (request) => ({
    data: await getStoredSite(request.user.organizationId),
  }));

  fastify.put(
    '/site/',
    { preHandler: adminAuth(['OWNER', 'ADMIN']), schema: { tags, summary: 'Replace the site SEO settings' } },
    async (request) => {
      const parsed = siteSettingsSchema.safeParse(request.body ?? {});
      if (!parsed.success) throw ApiError.validationError(fieldErrors(parsed.error));
      // Spec 072: a template this save sets or changes names only variables that exist
      const next = parsed.data as SiteSettings;
      const stored = await getStoredSite(request.user.organizationId);
      const errors: Record<string, string[]> = {};
      for (const [k, v] of Object.entries(changedTemplateProblems(next.seo_defaults, stored.seo_defaults))) errors[`seo_defaults.${k}`] = v;
      for (const [k, v] of Object.entries(changedTemplateProblems(next.posts, stored.posts, { fields: new Set<string>(), oldTitleNames: true }))) errors[`posts.${k}`] = v;
      if (Object.keys(errors).length) throw ApiError.validationError(errors);
      const saved = await saveSite(request.user.organizationId, next);
      // Spec 070: name, base URL, logo and theme are on every share card; the hash decides what is redrawn
      void requestShareCards(request.user.organizationId);
      return { data: saved };
    }
  );

  fastify.get('/variables/', { preHandler: adminAuth(), schema: { tags, summary: 'The variables SEO text may use (spec 072)' } }, (_request, reply) =>
    reply.send({
      data: {
        variables: SEO_VARIABLES.map((v) => ({ name: v.name, written: `{${v.name}}`, description: v.description })),
        fields: ['title', 'description', 'og_title', 'og_description', 'og_image_alt'],
        type_templates: ['title_template', 'description_template'],
      },
    })
  );

  fastify.get(
    '/audit/',
    {
      preHandler: adminAuth(),
      schema: {
        tags,
        summary: 'SEO findings across the environment',
        querystring: { type: 'object', properties: { environment: { type: 'string' } } },
      },
    },
    async (request) => {
      const { environment } = request.query as { environment?: string };
      return { data: await auditSeo(request.user.organizationId, { production: environment?.toLowerCase() === 'production' }) };
    }
  );
}

const listQuery = z.object({
  q: z.string().max(200).optional(),
  page: z.coerce.number().int().positive().default(1),
  page_size: z.coerce.number().int().min(1).max(200).default(50),
});

/** Redirect management, registered under /v2/admin/redirects. */
export async function adminRedirectsRoutes(fastify: FastifyInstance): Promise<void> {
  const tags = ['Admin Redirects'];
  const write = adminAuth(['OWNER', 'ADMIN', 'EDITOR']);

  fastify.get('/', { preHandler: adminAuth(), schema: { tags, summary: 'List redirects' } }, async (request) => {
    const parsed = listQuery.safeParse(request.query);
    if (!parsed.success) throw ApiError.validationError(fieldErrors(parsed.error));
    return listRedirects(request.user.organizationId, { q: parsed.data.q, page: parsed.data.page, pageSize: parsed.data.page_size });
  });

  fastify.post('/', { preHandler: write, schema: { tags, summary: 'Create a redirect' } }, async (request, reply) => {
    const parsed = redirectInputSchema.safeParse(request.body ?? {});
    if (!parsed.success) throw ApiError.validationError(fieldErrors(parsed.error));
    reply.status(201);
    return { data: await createRedirect(request.user.organizationId, parsed.data) };
  });

  fastify.patch<{ Params: { id: string } }>('/:id/', { preHandler: write, schema: { tags, summary: 'Update a redirect' } }, async (request) => {
    const parsed = redirectUpdateSchema.safeParse(request.body ?? {});
    if (!parsed.success) throw ApiError.validationError(fieldErrors(parsed.error));
    return { data: await updateRedirect(request.user.organizationId, request.params.id, parsed.data) };
  });

  fastify.delete<{ Params: { id: string } }>('/:id/', { preHandler: write, schema: { tags, summary: 'Delete a redirect' } }, async (request, reply) => {
    await deleteRedirect(request.user.organizationId, request.params.id);
    reply.status(204).send();
  });
}
