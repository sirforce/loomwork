/**
 * Versioned documentation workspaces (spec 075).
 * Delivery under /v2/docs (read key); management under /v2/admin/docs (write key, roles in the handlers).
 */
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { z } from 'zod';
import { apiAuth } from '../../shared/middleware/api-auth.js';
import { adminAuth } from '../../shared/middleware/admin-auth.js';
import { ApiError } from '../../shared/errors/api-error.js';
import { actorWith } from '../../shared/actor/route.js';
import { accepts, bool, data, documentRoutes, int, list, nullable, obj, oneOf, str, time } from '../../shared/http/route-docs.js';
import { docsService, maintains } from './docs.service.js';
import { DOC_LABEL, DOC_SLUG, createDocPageSchema, createVersionSchema, createWorkspaceSchema, deliveryQuery, updateDocPageSchema, updateVersionSchema, updateWorkspaceSchema } from './docs.types.js';

const WHAT = 'managing documentation';

function parsed<T extends z.ZodTypeAny>(schema: T, value: unknown): z.infer<T> {
  const result = schema.safeParse(value ?? {});
  if (result.success) return result.data;
  const flat = result.error.flatten();
  const fields = flat.fieldErrors as Record<string, string[]>;
  throw ApiError.validationError(Object.keys(fields).length ? fields : { body: flat.formErrors.length ? flat.formErrors : ['Not valid'] });
}

/** Path parameters are names: anything that is not one is a thing that does not exist */
const named = (value: unknown, pattern: RegExp, what: string): string => {
  if (typeof value !== 'string' || !pattern.test(value)) throw ApiError.notFound(what);
  return value;
};
const keyOf = (request: FastifyRequest) => named((request.params as { workspace?: unknown }).workspace, DOC_SLUG, 'Documentation workspace');
const labelOf = (request: FastifyRequest) => named((request.params as { label?: unknown }).label, DOC_LABEL, 'Version');
const slugOf = (request: FastifyRequest) => named((request.params as { slug?: unknown }).slug, DOC_SLUG, 'Doc page');

const loose = (description: string) => ({ type: 'object', additionalProperties: true, description });
const versionDoc = obj({ label: str, status: oneOf('draft', 'published', 'archived'), is_latest: bool, indexable: { ...bool, description: 'Whether search engines may index it. The latest version always is; an older one only when marked' }, published_at: nullable(time), created_at: time });
const workspaceDoc = obj({
  key: str,
  name: str,
  url_pattern: { ...str, description: 'Where its pages live on the site: `/docs/{workspace}/{version}/{path}`' },
  locales: { ...loose('Its own locales, when they differ from the environment\'s'), type: ['object', 'null'] },
  latest: { ...nullable(str), description: 'The label of the latest version' },
  versions: list(versionDoc),
  'maintainers?': list(str),
  'created_at?': time,
  'updated_at?': time,
});
const adminPageDoc = obj({
  id: { ...str, description: 'The page\'s id, for the id-based routes (history, review notes, workflow)' },
  slug: str,
  page_slug: { ...str, description: 'Its slug as a page: what the page editor and `/v2/pages/*/{slug}/` use' },
  path: str,
  parent: nullable(str),
  order: int,
  depth: int,
  title: str,
  status: oneOf('draft', 'published'),
  has_unpublished_changes: bool,
  text_version: { ...int, description: 'The newest version of its text in the default locale. Send it as `base_version` when saving (spec 076)' },
  access: obj({ mode: oneOf('public', 'restricted'), tags: list(str) }),
  updated: time,
});
const treeNode = { type: 'object', additionalProperties: true, description: '`slug`, `path`, `title`, `summary`, `children` (the same shape, in order)' };

documentRoutes({
  'GET /v2/docs/': { response: { 200: data(list(workspaceDoc)) } },
  'GET /v2/docs/:workspace/': { response: { 200: data(workspaceDoc) } },
  'GET /v2/docs/:workspace/:version/': { querystring: accepts(deliveryQuery), response: { 200: data(obj({ workspace: obj({ key: str, name: str }), version: versionDoc, locale: str, pages: list(treeNode) })) } },
  'GET /v2/admin/docs/': { response: { 200: data(list(workspaceDoc)) } },
  'POST /v2/admin/docs/': { body: accepts(createWorkspaceSchema), response: { 201: data(workspaceDoc) } },
  'GET /v2/admin/docs/:workspace/': { response: { 200: data(workspaceDoc) } },
  'PATCH /v2/admin/docs/:workspace/': { body: accepts(updateWorkspaceSchema), response: { 200: data(workspaceDoc) } },
  'DELETE /v2/admin/docs/:workspace/': { response: { 200: obj({ deleted: bool }) } },
  'POST /v2/admin/docs/:workspace/versions/': { body: accepts(createVersionSchema), response: { 201: data(obj({ version: versionDoc, copied: { ...int, description: 'Pages copied from the source version, as drafts' }, copied_from: nullable(str) })) } },
  'PATCH /v2/admin/docs/:workspace/versions/:label/': { body: accepts(updateVersionSchema), response: { 200: data(workspaceDoc) } },
  'DELETE /v2/admin/docs/:workspace/versions/:label/': { response: { 200: obj({ deleted: bool, pages: int }) } },
  'POST /v2/admin/docs/:workspace/versions/:label/make-latest/': { response: { 200: data(workspaceDoc) } },
  'GET /v2/admin/docs/:workspace/versions/:label/pages/': { response: { 200: data(obj({ version: versionDoc, pages: list(adminPageDoc) })) } },
  'POST /v2/admin/docs/:workspace/versions/:label/pages/': { body: accepts(createDocPageSchema), response: { 201: data(adminPageDoc) } },
  'PATCH /v2/admin/docs/:workspace/versions/:label/pages/:slug/': { body: accepts(updateDocPageSchema), response: { 200: data(adminPageDoc) } },
  'DELETE /v2/admin/docs/:workspace/versions/:label/pages/:slug/': { response: { 200: obj({ deleted: bool }) } },
  'POST /v2/admin/docs/review-workflow/': { response: { 200: data(obj({ installed: { ...bool, description: 'False when it was there already' }, workflow: obj({ id: str, name: str }) })) } },
});

/** Delivery: /v2/docs */
export function docsRoutes(fastify: FastifyInstance): Promise<void> {
  const tags = ['Docs'];
  const org = (request: FastifyRequest) => request.organization!.id;
  const query = (request: FastifyRequest) => {
    const q = parsed(deliveryQuery, request.query);
    // (Preview needs a write key: the key check refuses it for a read key before this is reached)
    return { locale: q.locale, preview: q.preview === true && request.tokenType === 'WRITE', seo: q.seo !== '0' && q.seo !== 'false' };
  };

  fastify.get('/', { preHandler: apiAuth('READ'), schema: { tags, summary: 'Documentation workspaces and their published versions' } }, async (request) => ({ data: await docsService.workspaces(org(request), query(request).preview) }));

  fastify.get('/:workspace/', { preHandler: apiAuth('READ'), schema: { tags, summary: 'One documentation workspace' } }, async (request) => ({ data: await docsService.workspaceDelivered(org(request), keyOf(request), query(request).preview) }));

  fastify.get('/:workspace/:version/', {
    preHandler: apiAuth('READ'),
    schema: { tags, summary: 'A version and its tree of pages', description: '`version` is a label or `latest`. Drafts with a write key and `preview=1`.' },
  }, async (request) => {
    const q = query(request);
    const version = named((request.params as { version?: unknown }).version, DOC_LABEL, 'Documentation');
    return { data: await docsService.tree(org(request), keyOf(request), version, q) };
  });

  fastify.get('/:workspace/:version/*', {
    preHandler: apiAuth('READ'),
    schema: {
      tags,
      summary: 'A doc page by its path',
      description:
        '`/v2/docs/{workspace}/{version}/{path}/`, where the path is the page\'s ancestors and itself (`guides/install/linux`). `version` is a label or `latest`. The answer has `slug`, `path`, `title`, `fields`, `access`, `seo`, `breadcrumbs`, `previous`, `next`, `workspace`, `version`, and `latest` (the label of the latest version and this page\'s path there, or null).',
    },
  }, async (request) => {
    const q = query(request);
    const version = named((request.params as { version?: unknown }).version, DOC_LABEL, 'Documentation');
    const wild = (request.params as { '*'?: unknown })['*'];
    const rest = typeof wild === 'string' ? wild : '';
    const path = rest.split('/').filter(Boolean);
    if (path.length === 0 || path.length > 12 || path.some((segment) => !DOC_SLUG.test(segment))) throw ApiError.notFound('Documentation page');
    return { data: await docsService.page(org(request), keyOf(request), version, path, q) };
  });

  return Promise.resolve();
}

/** Management: /v2/admin/docs */
export function docsAdminRoutes(fastify: FastifyInstance): Promise<void> {
  const tags = ['Admin'];
  const org = (request: FastifyRequest) => request.user.organizationId;
  /** Versions are for those who look after the workspace: its maintainers, and Admins */
  const maintainer = async (request: FastifyRequest) => {
    const actor = actorWith(request, 'EDITOR', WHAT);
    const workspace = await docsService.workspaceRow(org(request), keyOf(request));
    if (!maintains(actor, workspace)) throw ApiError.forbidden('Only this workspace\'s maintainers and Admins can change its versions');
  };

  fastify.get('/', { preHandler: adminAuth(), schema: { tags, summary: 'Documentation workspaces, with every version' } }, async (request) => {
    actorWith(request, 'VIEWER', WHAT);
    return { data: await docsService.listWorkspaces(org(request)) };
  });

  fastify.post('/', { preHandler: adminAuth(), schema: { tags, summary: 'Create a documentation workspace' } }, async (request, reply) => {
    actorWith(request, 'ADMIN', WHAT);
    return reply.code(201).send({ data: await docsService.createWorkspace(org(request), parsed(createWorkspaceSchema, request.body)) });
  });

  // Registered before the routes with :workspace, which it would otherwise be read as
  fastify.post('/review-workflow/', {
    preHandler: adminAuth(),
    schema: { tags, summary: 'Install the two-stage documentation review', description: 'A workflow definition with a content review and a technical review, for the existing review engine. Installing it twice changes nothing.' },
  }, async (request) => {
    actorWith(request, 'ADMIN', WHAT);
    return { data: await docsService.installReviewWorkflow(org(request)) };
  });

  fastify.get('/:workspace/', { preHandler: adminAuth(), schema: { tags, summary: 'One workspace' } }, async (request) => {
    actorWith(request, 'VIEWER', WHAT);
    return { data: await docsService.getWorkspace(org(request), keyOf(request)) };
  });

  fastify.patch('/:workspace/', { preHandler: adminAuth(), schema: { tags, summary: 'Change a workspace: name, maintainers, locales, URL pattern' } }, async (request) => {
    actorWith(request, 'ADMIN', WHAT);
    return { data: await docsService.updateWorkspace(org(request), keyOf(request), parsed(updateWorkspaceSchema, request.body)) };
  });

  fastify.delete('/:workspace/', { preHandler: adminAuth(), schema: { tags, summary: 'Delete an empty workspace' } }, async (request) => {
    actorWith(request, 'ADMIN', WHAT);
    await docsService.deleteWorkspace(org(request), keyOf(request));
    return { deleted: true };
  });

  fastify.post('/:workspace/versions/', {
    preHandler: adminAuth(),
    schema: { tags, summary: 'Create a version', description: 'A draft version with a copy, as drafts, of the pages of `copy_from` (the latest version when left out; `null` for none).' },
  }, async (request, reply) => {
    await maintainer(request);
    return reply.code(201).send({ data: await docsService.createVersion(org(request), keyOf(request), parsed(createVersionSchema, request.body)) });
  });

  fastify.patch('/:workspace/versions/:label/', { preHandler: adminAuth(), schema: { tags, summary: 'Change a version: publish, archive, rename, mark as indexable' } }, async (request) => {
    await maintainer(request);
    return { data: await docsService.updateVersion(org(request), keyOf(request), labelOf(request), parsed(updateVersionSchema, request.body)) };
  });

  fastify.delete('/:workspace/versions/:label/', { preHandler: adminAuth(), schema: { tags, summary: 'Delete a draft version', description: 'Its pages go to the trash.' } }, async (request) => {
    await maintainer(request);
    return { deleted: true, ...(await docsService.deleteVersion(org(request), keyOf(request), labelOf(request))) };
  });

  fastify.post('/:workspace/versions/:label/make-latest/', { preHandler: adminAuth(), schema: { tags, summary: 'Make a published version the latest', description: 'Exactly one version of a workspace is the latest.' } }, async (request) => {
    await maintainer(request);
    return { data: await docsService.makeLatest(org(request), keyOf(request), labelOf(request)) };
  });

  fastify.get('/:workspace/versions/:label/pages/', { preHandler: adminAuth(), schema: { tags, summary: 'The pages of a version, drafts too, in tree order' } }, async (request) => {
    actorWith(request, 'VIEWER', WHAT);
    return { data: await docsService.adminPages(org(request), keyOf(request), labelOf(request)) };
  });

  fastify.post('/:workspace/versions/:label/pages/', { preHandler: adminAuth(), schema: { tags, summary: 'Create a doc page' } }, async (request, reply) => {
    actorWith(request, 'EDITOR', WHAT);
    return reply.code(201).send({ data: await docsService.createPage(org(request), keyOf(request), labelOf(request), parsed(createDocPageSchema, request.body)) });
  });

  fastify.patch('/:workspace/versions/:label/pages/:slug/', { preHandler: adminAuth(), schema: { tags, summary: 'Change a doc page: its text, its place, its name' } }, async (request) => {
    actorWith(request, 'EDITOR', WHAT);
    return { data: await docsService.updatePage(org(request), keyOf(request), labelOf(request), slugOf(request), parsed(updateDocPageSchema, request.body)) };
  });

  fastify.delete('/:workspace/versions/:label/pages/:slug/', { preHandler: adminAuth(), schema: { tags, summary: 'Move a doc page to the trash', description: 'The pages under it move up to where it was.' } }, async (request) => {
    actorWith(request, 'EDITOR', WHAT);
    await docsService.deletePage(org(request), keyOf(request), labelOf(request), slugOf(request));
    return { deleted: true };
  });

  return Promise.resolve();
}
