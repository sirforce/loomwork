/** Holding content against its type without changing anything (spec 079): one item, or the whole environment. */
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { ApiError } from '../../shared/errors/api-error.js';
import { adminAuth } from '../../shared/middleware/admin-auth.js';
import { actorWith, parsed } from '../../shared/actor/route.js';
import { accepts, bool, data, documentRoutes, int, list, nullable, obj, oneOf, str } from '../../shared/http/route-docs.js';
import { contentTypeName, parseContentType, requireContent } from '../content/by-id.js';
import { checkItem, contentReport } from './validate.js';

const name = z.string().trim().min(1).max(255);
const reportQuery = z
  .object({
    status: z.enum(['live', 'draft', 'all']).default('live'),
    page_type: name.optional(),
    collection: name.optional(),
    page: z.coerce.number().int().min(1).max(100_000).default(1),
    page_size: z.coerce.number().int().min(1).max(100).default(25),
  })
  .strict()
  .refine((q) => !(q.page_type && q.collection), 'Name a page type or a collection, not both');
const validateBody = z
  .object({ locale: z.string().regex(/^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$/).optional(), fields: z.record(z.string(), z.unknown()).optional() })
  .strict();

const problem = obj({
  path: { ...str, description: 'Where in the fields: `days[1].stops[0].place`' },
  code: oneOf('unknown_field', 'required', 'not_a_number', 'below_min', 'above_max', 'not_a_choice', 'wrong_shape', 'unknown_component', 'missing_target', 'wrong_target'),
  message: { ...str, description: 'For people. Never holds the value' },
});

documentRoutes({
  'GET /v2/admin/content-model/report/': {
    querystring: accepts(reportQuery),
    response: {
      200: obj({
        data: list(
          obj({
            type: oneOf('page', 'collection_item'), id: str, 'page_type?': str, 'slug?': str, 'collection?': str, 'item?': int, title: str,
            status: oneOf('draft', 'published', 'scheduled'), locale: str, problem_count: int, problems: list(problem),
          })
        ),
        meta: obj({ count: int, previous_page: nullable(int), next_page: nullable(int) }),
        summary: obj({
          checked: { ...int, description: 'Items looked at, counted once per language' },
          refused: { ...int, description: 'Of those, how many do not fit their type' },
          by_problem: { type: 'object', additionalProperties: int, description: 'How often each problem was found' },
        }),
      }),
    },
  },
  'POST /v2/content/:contentType/:contentId/validate/': {
    body: accepts(validateBody),
    response: { 200: data(obj({ valid: bool, locale: str, problems: list(problem) })) },
  },
});

/** Registered under /v2/admin/content-model. */
export function contentReportRoutes(fastify: FastifyInstance): Promise<void> {
  fastify.get('/report/', {
    preHandler: adminAuth(),
    schema: {
      tags: ['Admin'],
      summary: 'Content that does not fit its page type or collection',
      description:
        'Looks at the newest version of every page with a type and every collection item, in each language, and lists those with an empty required field, a number out of its limits, a choice that is not offered, a reference to something that does not exist, or a field the type does not have. `status=live` (the default) covers published and scheduled items. **Nothing is enforced:** such items can be saved and published. Write key; any role.',
      security: [{ bearerAuth: [] }],
    },
  }, async (request) => {
    actorWith(request, 'VIEWER', 'reading content');
    return contentReport(request.organization!.id, parsed(reportQuery, request.query, 'query'));
  });
  return Promise.resolve();
}

/** Registered under /v2/content. */
export function contentValidateRoutes(fastify: FastifyInstance): Promise<void> {
  fastify.post<{ Params: { contentType: string; contentId: string } }>('/:contentType/:contentId/validate/', {
    preHandler: adminAuth(),
    schema: {
      tags: ['Content'],
      summary: 'Check an item against its type without saving',
      description:
        'Checks the newest version of a page or collection item in one language (`locale`; otherwise English, or the only one it has). With `fields`, checks what saving those fields would give; they are not localized. Nothing is saved. Editor role. Posts have a fixed set of fields and are not checked here.',
      security: [{ bearerAuth: [] }],
      params: { type: 'object', required: ['contentType', 'contentId'], properties: { contentType: { type: 'string', enum: ['page', 'post', 'collection_item'] }, contentId: { type: 'string', minLength: 1, maxLength: 64 } } },
    },
  }, async (request) => {
    actorWith(request, 'EDITOR', 'checking content');
    const type = parseContentType(request.params.contentType);
    const kind = contentTypeName(type);
    if (kind === 'post') throw ApiError.badRequest('Posts have a fixed set of fields, and no type to be checked against');
    const body = parsed(validateBody, request.body);
    const item = await requireContent(request.organization!.id, type, request.params.contentId);
    const result = await checkItem(kind, request.organization!.id, item.id, body.locale, body.fields);
    if (!result) throw ApiError.notFound('A version in this language');
    return { data: { valid: result.problems.length === 0, locale: result.locale, problems: result.problems } };
  });
  return Promise.resolve();
}
