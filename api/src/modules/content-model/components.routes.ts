/** `/v2/admin/components/`: the component library of an environment (spec 079, 4.2). */
import { modelPresenceRoutes } from '../presence/presence.routes.js';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { ApiError } from '../../shared/errors/api-error.js';
import { adminAuth } from '../../shared/middleware/admin-auth.js';
import { actorWith, parsed } from '../../shared/actor/route.js';
import { accepts, data, documentRoutes, int, list, nullable, obj, str } from '../../shared/http/route-docs.js';
import { changesDoc, changesMeta, previewDocs, purgeQuery, renamesSchema, restoreBody, restoredDoc, retiredDocs } from './change-type.routes.js';
import { createComponent, deleteComponent, getComponent, listComponentRetired, listComponents, previewComponentChange, purgeComponentRetired, rekeyComponent, restoreComponentRetired, separateComponent, updateComponent, type ComponentChange } from './components.js';
import { historyRoutes } from './history.routes.js';
import type { ComponentDefinition } from './library.js';
import { componentDefinition, componentKey, problemsByPath } from './schema.js';

const createBody = componentDefinition.extend({ key: componentKey }).strict();
const changeBody = z.object({
  name: componentDefinition.shape.name.nullable(), description: componentDefinition.shape.description.nullable(),
  fields: componentDefinition.shape.fields.optional(), renames: renamesSchema.optional(),
}).strict();
const updateBody = changeBody.extend({ key: componentKey.optional(), base_version: z.number().int().min(0).max(1_000_000).optional() }).strict();
const keyBody = z.object({ key: componentKey }).strict();

const FIELDS = { type: 'array', items: { type: 'object', additionalProperties: true }, description: 'As the fields of a page type' };
const component = obj({
  key: str, name: nullable(str), description: nullable(str), fields: list({ type: 'object', additionalProperties: true }),
  version: { ...int, description: 'The number of its newest version' },
  used_by: { ...list(str), description: 'Page types that show it, by slug' },
  differs_in: { ...list(str), description: 'Page types with a definition of their own under this key. They do not change with the library' },
  created_at: str, updated_at: str,
});
const RENAMES = { type: 'object', additionalProperties: { type: 'string' }, description: 'Fields whose key changes, by their path in the component as it is (`headline`, `slides.title`) and their new key' };
const changeShape = { name: { type: ['string', 'null'] }, description: { type: ['string', 'null'] }, fields: { ...FIELDS, description: 'The whole new list. A field left out is retired, as in a page type' }, renames: RENAMES };
const moved = { items: int, versions: int };
const P = '/v2/admin/components';
documentRoutes({
  [`GET ${P}/`]: { response: { 200: obj({ data: list(component) }) } },
  [`GET ${P}/:key/`]: { response: { 200: data(component) } },
  [`POST ${P}/`]: { body: { type: 'object', required: ['key', 'fields'], properties: { key: { type: 'string', description: 'Small letters, digits, `_` and `-`. It names the block in content' }, name: { type: 'string' }, description: { type: 'string' }, fields: FIELDS } }, response: { 201: data(component) } },
  [`PATCH ${P}/:key/`]: {
    body: { type: 'object', properties: { ...changeShape, base_version: { type: 'integer', description: 'The `version` this change was made to. When there is a newer one, nothing is saved (409 `STALE_MODEL`)' }, key: { type: 'string', description: 'A new key, sent alone: the blocks in content are renamed with it' } } },
    response: { 200: obj({ data: component, 'changes?': changesDoc, 'renamed?': obj({ from: str, key: str, ...moved, page_types: list(str) }) }) },
  },
  [`POST ${P}/:key/preview/`]: { body: { type: 'object', properties: changeShape }, ...previewDocs },
  [`DELETE ${P}/:key/`]: { querystring: accepts(purgeQuery), response: { 200: data(obj({ key: str, items: { ...int, description: 'Pages whose content still has blocks of it' } })) } },
  [`GET ${P}/:key/retired-fields/`]: retiredDocs,
  [`POST ${P}/:key/retired-fields/:fieldId/restore/`]: { body: accepts(restoreBody), response: { 200: restoredDoc } },
  [`DELETE ${P}/:key/retired-fields/:fieldId/`]: { querystring: accepts(purgeQuery), response: { 200: restoredDoc } },
  'POST /v2/admin/page-types/:id/components/:key/separate/': { body: accepts(keyBody), response: { 200: data(obj({ page_type: str, from: str, key: str, ...moved })) } },
});

/** A body of field definitions: what is wrong with it is named by its path */
function checked<T>(schema: z.ZodType<T>, body: unknown): T {
  const result = schema.safeParse(body ?? {});
  if (!result.success) throw ApiError.badRequest('Invalid request body', { errors: problemsByPath(result.error) });
  return result.data;
}

const name = { type: 'string', minLength: 1, maxLength: 100 };
const one = { type: 'object', required: ['key'], properties: { key: name } };
const two = { type: 'object', required: ['key', 'fieldId'], properties: { key: name, fieldId: name } };
type One = { Params: { key: string } };
type Two = { Params: { key: string; fieldId: string } };

export function componentsRoutes(fastify: FastifyInstance): Promise<void> {
  const common = { tags: ['Admin Components'], security: [{ bearerAuth: [] }] };
  const what = 'changing a component';
  historyRoutes(fastify, 'component');
  modelPresenceRoutes(fastify, 'component');

  fastify.get('/', {
    preHandler: adminAuth(undefined, { allowReadKey: true }),
    schema: { ...common, summary: 'List the component library', description: 'The blocks that page types can offer, with which page types use each. Any key.' },
  }, async (request) => ({ data: await listComponents(request.organization!.id) }));

  fastify.get<One>('/:key/', {
    preHandler: adminAuth(undefined, { allowReadKey: true }),
    schema: { ...common, params: one, summary: 'Get a component', description: 'Any key.' },
  }, async (request) => ({ data: await getComponent(request.organization!.id, request.params.key) }));

  fastify.post('/', {
    preHandler: adminAuth(),
    schema: { ...common, summary: 'Add a component to the library', description: 'Page types offer it once a component field or picker names it. Admin role.' },
  }, async (request, reply) => {
    actorWith(request, 'ADMIN', what);
    const { key, ...definition } = checked(createBody, request.body);
    reply.status(201);
    return { data: await createComponent(request.organization!.id, key, definition as unknown as ComponentDefinition) };
  });

  fastify.patch<One>('/:key/', {
    preHandler: adminAuth(),
    schema: {
      ...common, params: one, summary: 'Change a component for every page type that shares it',
      description: 'The content of all of them changes with it, by the rules of a page type: `renames` moves values, a removed field is retired. See `/preview/` first. A new `key` is sent alone: 409 `COMPONENT_KEY_TAKEN` when it is in use, 409 `COMPONENT_DIFFERS` while a page type has a definition of its own under the old one. 409 `STALE_MODEL` when `base_version` is not the newest version. Admin role.',
    },
  }, async (request) => {
    actorWith(request, 'ADMIN', what);
    const { key, ...change } = checked(updateBody, request.body);
    const organizationId = request.organization!.id;
    if (key !== undefined && key !== request.params.key) {
      if (Object.values(change).some((v) => v !== undefined)) throw ApiError.validationError({ key: ['Change the key in a request of its own'] });
      const renamed = await rekeyComponent(organizationId, request.params.key, key);
      request.auditContext = { ...request.auditContext, metadata: renamed };
      return { data: await getComponent(organizationId, key), renamed };
    }
    const changes = await updateComponent(organizationId, request.params.key, change as ComponentChange);
    request.auditContext = { ...request.auditContext, metadata: { ...changesMeta(changes), page_types: changes.page_types.map((t) => t.slug) } };
    return { data: await getComponent(organizationId, request.params.key), changes };
  });

  fastify.post<One>('/:key/preview/', {
    preHandler: adminAuth(),
    schema: { ...common, params: one, summary: 'What a change to a component would do to content', description: 'Takes the body of the update, without `key`, and changes nothing. Admin role.' },
  }, async (request) => {
    actorWith(request, 'ADMIN', what);
    return { data: await previewComponentChange(request.organization!.id, request.params.key, checked(changeBody, request.body) as ComponentChange) };
  });

  fastify.delete<One>('/:key/', {
    preHandler: adminAuth(),
    schema: {
      ...common, params: one, summary: 'Delete a component',
      description: 'Refused while a page type or another component offers it (409 `COMPONENT_IN_USE`). While pages still hold blocks of it, `confirm` has to be its key (409 `COMPONENT_HAS_CONTENT`, which lists them); the blocks stay in the content. Admin role.',
    },
  }, async (request) => {
    actorWith(request, 'ADMIN', what);
    return { data: await deleteComponent(request.organization!.id, request.params.key, parsed(purgeQuery, request.query, 'query').confirm) };
  });

  fastify.get<One>('/:key/retired-fields/', {
    preHandler: adminAuth(),
    schema: { ...common, params: one, summary: 'Fields taken out of a component whose values are kept', description: 'Counted over every page type that shares it. Write key; any role.' },
  }, async (request) => {
    actorWith(request, 'VIEWER', 'reading the content model');
    return { data: await listComponentRetired(request.organization!.id, request.params.key) };
  });

  fastify.post<Two>('/:key/retired-fields/:fieldId/restore/', {
    preHandler: adminAuth(),
    schema: { ...common, params: two, summary: 'Put a retired field back into a component with its values', description: 'In every page type that shares it. When its key is in use again, send another `key` (409 `FIELD_KEY_TAKEN` otherwise). Admin role.' },
  }, async (request) => {
    actorWith(request, 'ADMIN', what);
    const restored = await restoreComponentRetired(request.organization!.id, request.params.key, request.params.fieldId, parsed(restoreBody, request.body).key);
    request.auditContext = { ...request.auditContext, metadata: restored };
    return { data: restored };
  });

  fastify.delete<Two>('/:key/retired-fields/:fieldId/', {
    preHandler: adminAuth(),
    schema: { ...common, params: two, summary: "Delete a component's retired field for good", description: '`confirm` has to be the key of the field. Only a backup made before still has the values. Admin role.' },
  }, async (request) => {
    actorWith(request, 'ADMIN', what);
    const purged = await purgeComponentRetired(request.organization!.id, request.params.key, request.params.fieldId, parsed(purgeQuery, request.query, 'query').confirm);
    request.auditContext = { ...request.auditContext, metadata: purged };
    return { data: purged };
  });
  return Promise.resolve();
}

/** Registered with the page type routes: `/v2/admin/page-types/:id/components/:key/separate/` */
export function separateRoute(fastify: FastifyInstance): void {
  fastify.post<{ Params: { id: string; key: string } }>('/:id/components/:key/separate/', {
    preHandler: adminAuth(),
    schema: {
      tags: ['Admin Page Types'], security: [{ bearerAuth: [] }], params: { type: 'object', required: ['id', 'key'], properties: { id: { ...name, maxLength: 64 }, key: name } },
      summary: 'Give a page type a component of its own',
      description: "The page type's definition gets the `key` you send, in the type, in the blocks of its pages and in the library; other page types keep the component as it is. Sites have to know the new block name. For a definition that differs from the library's, or to change a shared component for one page type. Admin role.",
    },
  }, async (request) => {
    actorWith(request, 'ADMIN', 'changing a page type');
    const separated = await separateComponent(request.organization!.id, request.params.id, request.params.key, checked(keyBody, request.body).key);
    request.auditContext = { ...request.auditContext, metadata: separated };
    return { data: separated };
  });
}
