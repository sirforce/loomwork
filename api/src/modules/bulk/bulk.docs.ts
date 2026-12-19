import { accepts, actor, data, documentRoutes, int, list, nullable, obj, oneOf, page, str, time } from '../../shared/http/route-docs.js';
import { BULK_OPERATIONS, createBulkSchema, listBulkQuery } from './bulk.types.js';

const result = obj({
  content_id: str,
  status: oneOf('pending', 'success', 'failed'),
  'error?': str,
  'item?': { ...str, description: 'duplicate: the copy; export: the item, as an export names it (`page:landing/home`)' },
});
export const bulkShape = obj(
  {
    id: str,
    operation: oneOf(...BULK_OPERATIONS),
    content_type: oneOf('page', 'post', 'collection_item'),
    total_items: int,
    processed_items: int,
    success_count: int,
    failure_count: int,
    status: oneOf('pending', 'in_progress', 'completed', 'partially_completed', 'failed', 'cancelled'),
    progress_percent: int,
    'results?': list(result),
    error_message: nullable(str),
    created_at: time,
    started_at: nullable(time),
    completed_at: nullable(time),
    created_by: actor,
  },
  'One action on many items. `results` (one per item) is left out of lists.'
);

// The schema takes any short name so the handler can answer an unknown one by name; the reference lists them
const createBody = accepts(createBulkSchema) as { properties: Record<string, object> };
createBody.properties.operation = { type: 'string', enum: [...BULK_OPERATIONS] };

documentRoutes({
  'POST /v2/bulk/': { body: createBody, response: { 202: data(bulkShape) } },
  'GET /v2/bulk/': { querystring: accepts(listBulkQuery), response: { 200: page(bulkShape) } },
  'GET /v2/bulk/:bulkId/': { response: { 200: data(bulkShape) } },
  'GET /v2/bulk/:bulkId/download/': {
    response: { 200: { type: 'object', description: 'A Loomwork package (the format of the export routes): `manifest` and the items by kind.', required: ['manifest'], properties: { manifest: { type: 'object', additionalProperties: true } }, additionalProperties: true } },
  },
  'POST /v2/bulk/:bulkId/cancel/': { response: { 200: data(obj({ id: str, status: oneOf('cancelled'), processed_items: int, message: str })) } },
});
