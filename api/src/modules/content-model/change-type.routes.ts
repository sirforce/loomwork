/** Previewing a change to a page type or collection, and its retired fields (spec 079, 4.4 and 4.7). */
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { ApiError } from '../../shared/errors/api-error.js';
import { adminAuth } from '../../shared/middleware/admin-auth.js';
import { actorWith, parsed } from '../../shared/actor/route.js';
import { accepts, data, documentRoutes, int, list, nullable, obj, oneOf, str } from '../../shared/http/route-docs.js';
import { restoreRetired } from './components.js';
import { listRetired, previewTypeChange, purgeRetired, type TypeChanges, type TypeKind } from './change-type.js';
import type { Schema } from './groups.js';
import { collectionSchemaDefinition, componentVersionsSchema, pageTypeSchemaDefinition, problemsByPath } from './schema.js';

const fieldKey = z.string().min(1).max(100).regex(/^[a-z][a-z0-9_]*$/);
export const renamesSchema = z.record(z.string().min(1).max(500), fieldKey).refine((r) => Object.keys(r).length <= 200, 'At most 200 at once');
export const restoreBody = z.object({ key: fieldKey.optional() }).strict();
export const purgeQuery = z.object({ confirm: z.string().max(100).default('') }).strict();

/** For the audit log: which fields, and how much content. Names only. */
export const changesMeta = (c: TypeChanges) => ({
  renamed: c.renamed.map((r) => `${r.path} -> ${r.to}`), retired: c.retired.map((r) => r.path), converted: c.converted.map((r) => r.path), added: c.added, items: c.items, versions: c.versions,
});

const counted = { path: { ...str, description: 'Its place in the type: `price`, `days.place`, `components.hero.headline`' }, name: nullable(str), items: int, versions: int };
const problem = obj({ path: str, code: str, message: str });
export const changesDoc = obj({
  renamed: list(obj({ ...counted, to: str })),
  retired: list(obj({ ...counted, reason: oneOf('removed', 'type_changed') })),
  converted: list(obj({ ...counted, from: str, to: str })),
  added: list(str),
  items: { ...int, description: 'Items whose stored content changes' },
  versions: int,
  'page_types?': { ...list(obj({ slug: str, items: int, versions: int })), description: 'Of a component: the page types that share it' },
});
export const previewDocs = {
  response: {
    200: data(
      obj({
        changes: changesDoc,
        refused_when_next_published: {
          ...obj({
            items: int, by_problem: { type: 'object', additionalProperties: int },
            examples: list(obj({ id: str, 'slug?': str, 'item?': int, locale: str, problems: list(problem) })),
          }),
          description: 'Items that fit the type now and would not after the change. At most 50 examples',
        },
        warnings: list(str),
      })
    ),
  },
};
export const retiredDocs = { response: { 200: obj({ data: list(obj({ id: str, path: str, key: str, definition: { type: 'object', additionalProperties: true }, reason: oneOf('removed', 'type_changed'), retired_at: str, items: int, versions: int })) }) } };
export const restoredDoc = data(obj({ path: str, items: int, versions: int }));

const PREFIX: Record<TypeKind, string> = { page_type: '/v2/admin/page-types', collection: '/v2/admin/collections' };
const previewBody = (kind: TypeKind) => z.object({ schema: kind === 'page_type' ? pageTypeSchemaDefinition : collectionSchemaDefinition, renames: renamesSchema.optional(), ...(kind === 'page_type' && { component_versions: componentVersionsSchema.optional() }) }).strict();
const previewShape = { type: 'object', required: ['schema'], properties: { schema: { type: 'object', additionalProperties: true, description: 'The whole new schema, as for the update itself' }, renames: { type: 'object', additionalProperties: { type: 'string' }, description: 'As for the update itself' } } };

for (const kind of ['page_type', 'collection'] as const) {
  documentRoutes({
    [`POST ${PREFIX[kind]}/:id/preview/`]: { body: previewShape, ...previewDocs },
    [`GET ${PREFIX[kind]}/:id/retired-fields/`]: retiredDocs,
    [`POST ${PREFIX[kind]}/:id/retired-fields/:fieldId/restore/`]: { body: accepts(restoreBody), response: { 200: restoredDoc } },
    [`DELETE ${PREFIX[kind]}/:id/retired-fields/:fieldId/`]: { querystring: accepts(purgeQuery), response: { 200: restoredDoc } },
  });
}

/** Registered with the page type and the collection routes, for each. */
export function typeChangeRoutes(fastify: FastifyInstance, kind: TypeKind): void {
  const what = kind === 'page_type' ? 'page type' : 'collection';
  const common = { tags: [kind === 'page_type' ? 'Admin Page Types' : 'Admin Collections'], security: [{ bearerAuth: [] }] };
  const id = { type: 'string', minLength: 1, maxLength: 64 };
  const one = { type: 'object', required: ['id'], properties: { id } };
  const two = { type: 'object', required: ['id', 'fieldId'], properties: { id, fieldId: id } };
  type One = { Params: { id: string } };
  type Two = { Params: { id: string; fieldId: string } };

  fastify.post<One>('/:id/preview/', {
    preHandler: adminAuth(),
    schema: {
      ...common, params: one, summary: `What a change to a ${what} would do to its content`,
      description: `Takes the body of the update and changes nothing. Tells which fields' values would move, be retired or be converted, in how many items, and which items could no longer be published as they are. Admin role.`,
    },
  }, async (request) => {
    actorWith(request, 'ADMIN', `changing a ${what}`);
    const body = previewBody(kind).safeParse(request.body);
    if (!body.success) throw ApiError.badRequest('Invalid request body', { errors: problemsByPath(body.error) });
    return { data: await previewTypeChange(kind, request.organization!.id, request.params.id, { schema: body.data.schema as unknown as Schema, renames: body.data.renames, component_versions: (body.data as { component_versions?: Record<string, number> }).component_versions }) };
  });

  fastify.get<One>('/:id/retired-fields/', {
    preHandler: adminAuth(),
    schema: {
      ...common, params: one, summary: `Fields taken out of a ${what} whose values are kept`,
      description: 'A field that is removed, or whose type changes to one that cannot hold its values, is listed here while content held values in it, with how many. The values themselves are not shown. Write key; any role.',
    },
  }, async (request) => {
    actorWith(request, 'VIEWER', 'reading the content model');
    return { data: await listRetired(kind, request.organization!.id, request.params.id) };
  });

  fastify.post<Two>('/:id/retired-fields/:fieldId/restore/', {
    preHandler: adminAuth(),
    schema: {
      ...common, params: two, summary: 'Put a retired field back with its values',
      description: 'The field returns to the end of the list it was in. Content saved since gets the last value it had. When its key is in use again, send another `key` (409 `FIELD_KEY_TAKEN` otherwise). 409 `NO_PLACE_FOR_FIELD` when the list it was in is gone, 409 `COMPONENT_MISSING` when it uses components that are gone: put those back first. Admin role.',
    },
  }, async (request) => {
    actorWith(request, 'ADMIN', `changing a ${what}`);
    const restored = await restoreRetired(kind, request.organization!.id, request.params.id, request.params.fieldId, parsed(restoreBody, request.body).key);
    request.auditContext = { ...request.auditContext, metadata: restored };
    return { data: restored };
  });

  fastify.delete<Two>('/:id/retired-fields/:fieldId/', {
    preHandler: adminAuth(),
    schema: {
      ...common, params: two, summary: "Delete a retired field's values for good",
      description: '`confirm` has to be the key of the field. Only a backup made before still has the values. Admin role.',
    },
  }, async (request) => {
    actorWith(request, 'ADMIN', `changing a ${what}`);
    const purged = await purgeRetired(kind, request.organization!.id, request.params.id, request.params.fieldId, parsed(purgeQuery, request.query, 'query').confirm);
    request.auditContext = { ...request.auditContext, metadata: purged };
    return { data: purged };
  });
}
