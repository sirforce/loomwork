/** Versions of page types, collections and components: `…/versions/` (spec 079, 4.6). */
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { adminAuth } from '../../shared/middleware/admin-auth.js';
import { actorWith, parsed } from '../../shared/actor/route.js';
import { accepts, data, documentRoutes, int, list, nullable, obj, oneOf, str, time } from '../../shared/http/route-docs.js';
import { compareVersions, getVersion, listVersions, previewRestore, restoredMeta, restoreVersion } from './history.js';
import type { ModelKind } from './history-store.js';
import { componentUsage, typeUsage } from './usage.js';

const page = (max: number, fallback: number) => z.coerce.number().int().min(1).max(max).default(fallback);
const listQuery = z.object({ page: page(1_000_000, 1), page_size: page(100, 50) }).strict();
const versionNumber = z.coerce.number().int().min(1).max(1_000_000);
const compareQuery = z.object({ from: versionNumber, to: versionNumber }).strict();
const nothing = z.object({}).strict();

const summary = obj({
  added: list(str), removed: list(str), renamed: list(obj({ from: str, to: str })), changed: list(obj({ path: str, settings: list(str) })), reordered: list(str), settings: list(str),
  'returned?': { ...list(obj({ path: str, key: str, retired_at: time })), description: 'Fields that were put back with their values: their place, and the key and time they were taken out under' },
  'component?': obj({ from: str, to: str }),
});
const version = {
  number: int, name: nullable(str), source: { ...oneOf('start', 'change', 'restore', 'import', 'sync', 'install'), description: '`start`: what was there when history began' }, restored_from: nullable(int),
  summary: { ...summary, type: ['object', 'null'], description: 'What changed since the version before, by place in the definition. None for the first' },
  saved_by: { ...obj({ type: str, name: str }), type: ['object', 'null'] }, created_at: time,
};
const definition = { type: 'object', additionalProperties: true, description: 'As it was: `fields`, and of a page type `components` and `seo`' };
const counted = { path: str, items: int, versions: int };
const field = { ...counted, name: nullable(str) };
const changes = obj({
  renamed: list(obj({ ...field, to: str })), retired: list(obj({ ...field, reason: str })), converted: list(obj({ ...field, from: str, to: str })),
  restored: { ...list(obj(counted)), description: 'Fields that come back with the values they had' }, added: { ...list(str), description: 'Fields that come back empty' }, items: int,
});
const problem = obj({ path: str, code: str, message: str });

export const PATHS: Record<ModelKind, { base: string; name: 'id' | 'key'; what: string; tag: string }> = {
  page_type: { base: '/v2/admin/page-types', name: 'id', what: 'page type', tag: 'Admin Page Types' },
  collection: { base: '/v2/admin/collections', name: 'id', what: 'collection', tag: 'Admin Collections' },
  component: { base: '/v2/admin/components', name: 'key', what: 'component', tag: 'Admin Components' },
};
for (const { base, name } of Object.values(PATHS)) {
  const at = `${base}/:${name}/versions`;
  documentRoutes({
    [`GET ${base}/:${name}/usage/`]: {
      response: { 200: data(obj({ items: { ...int, description: 'Items of the type; of a component, pages that hold a block of it' }, fields: { type: 'object', additionalProperties: int, description: 'By place in the definition, such as `price` or `days.spot`: items with something in it' } })) },
    },
    [`GET ${at}/`]: { querystring: accepts(listQuery), response: { 200: obj({ data: list(obj(version)), meta: obj({ count: int, previous_page: nullable(int), next_page: nullable(int) }) }) } },
    [`GET ${at}/compare/`]: { querystring: accepts(compareQuery), response: { 200: data(obj({ from: obj({ ...version, definition }), to: obj({ ...version, definition }), changes: summary })) } },
    [`GET ${at}/:number/`]: { response: { 200: data(obj({ ...version, definition })) } },
    [`POST ${at}/:number/preview/`]: {
      response: { 200: data(obj({ changes, refused_when_next_published: obj({ items: int, by_problem: { type: 'object', additionalProperties: int }, examples: list(obj({ id: str, 'slug?': str, 'item?': int, locale: str, problems: list(problem) })) }), warnings: list(str) })) },
    },
    [`POST ${at}/:number/restore/`]: { response: { 200: data(changes) } },
  });
}

/** Registered with the routes of each kind */
export function historyRoutes(fastify: FastifyInstance, kind: ModelKind): void {
  const { name, what, tag } = PATHS[kind];
  const common = { tags: [tag], security: [{ bearerAuth: [] }] };
  const text = { type: 'string', minLength: 1, maxLength: 100 };
  const one = { type: 'object', required: [name], properties: { [name]: text } };
  const two = { type: 'object', required: [name, 'number'], properties: { [name]: text, number: { type: 'integer', minimum: 1, maximum: 1_000_000 } } };
  type One = { Params: { id: string; key: string } };
  type Two = { Params: { id: string; key: string; number: number } };
  const at = `/:${name}/versions`;

  fastify.get<One>(`/:${name}/usage/`, {
    preHandler: adminAuth(),
    schema: { ...common, params: one, summary: `How many items fill in each field of a ${what}`, description: 'Counted in the newest version of each item, drafts included, trash left out. Counts only. Write key; any role.' },
  }, async (request) => {
    actorWith(request, 'VIEWER', 'reading the content model');
    const organizationId = request.organization!.id;
    return { data: kind === 'component' ? await componentUsage(organizationId, request.params.key) : await typeUsage(kind, organizationId, request.params.id) };
  });

  fastify.get<One>(`${at}/`, {
    preHandler: adminAuth(),
    schema: { ...common, params: one, summary: `Versions of a ${what}`, description: 'Newest first: who changed it, when, and which fields. Write key; any role.' },
  }, async (request) => {
    actorWith(request, 'VIEWER', 'reading the content model');
    const q = parsed(listQuery, request.query, 'query');
    return listVersions(kind, request.organization!.id, request.params[name], q.page, q.page_size);
  });

  fastify.get<One>(`${at}/compare/`, {
    preHandler: adminAuth(),
    schema: { ...common, params: one, summary: `Compare two versions of a ${what}`, description: 'Both definitions, and what is different between them. Renames made on the way are recognised. Write key; any role.' },
  }, async (request) => {
    actorWith(request, 'VIEWER', 'reading the content model');
    const q = parsed(compareQuery, request.query, 'query');
    return { data: await compareVersions(kind, request.organization!.id, request.params[name], q.from, q.to) };
  });

  fastify.get<Two>(`${at}/:number/`, {
    preHandler: adminAuth(),
    schema: { ...common, params: two, summary: `One version of a ${what}`, description: 'Write key; any role.' },
  }, async (request) => {
    actorWith(request, 'VIEWER', 'reading the content model');
    return { data: await getVersion(kind, request.organization!.id, request.params[name], request.params.number) };
  });

  fastify.post<Two>(`${at}/:number/preview/`, {
    preHandler: adminAuth(),
    schema: { ...common, params: two, summary: `What restoring a version of a ${what} would do to content`, description: 'Changes nothing. Admin role.' },
  }, async (request) => {
    actorWith(request, 'ADMIN', `changing a ${what}`);
    parsed(nothing, request.body);
    return { data: await previewRestore(kind, request.organization!.id, request.params[name], request.params.number) };
  });

  fastify.post<Two>(`${at}/:number/restore/`, {
    preHandler: adminAuth(),
    schema: {
      ...common, params: two, summary: `Restore a version of a ${what}`,
      description: `The content goes back with it: renamed fields get their old keys, fields that are newer are retired, and fields that were removed since come back with their values.${kind === 'page_type' ? ' Shared components stay as they are: they have versions of their own.' : ''} The restore is a new version. See \`/preview/\` first. Admin role.`,
    },
  }, async (request) => {
    actorWith(request, 'ADMIN', `changing a ${what}`);
    parsed(nothing, request.body);
    const restored = await restoreVersion(kind, request.organization!.id, request.params[name], request.params.number);
    request.auditContext = { ...request.auditContext, metadata: restoredMeta(request.params.number, restored) };
    return { data: restored };
  });
}
