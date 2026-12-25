import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../../../src/app.js';
import { documentedRoutes } from '../../../src/shared/http/route-docs.js';
import { problems } from '../../db/conforms.js';

/**
 * Spec 051 follow-up: the workflow, bulk and preview routes check their input in the handler, so the framework
 * knows only "an object". Their shapes are documented apart and must reach the API reference.
 */
const BODYLESS = [
  // Restoring a version of the content model, and seeing what that would do
  ...['page-types/:id', 'collections/:id', 'components/:key'].flatMap((of) => [`POST /v2/admin/${of}/versions/:number/preview/`, `POST /v2/admin/${of}/versions/:number/restore/`]),
  
  'POST /v2/bulk/:bulkId/cancel/',
  // Spec 083: checking whether a preview link opens takes headers, no body
  'POST /preview/:token/unlock/',
  'POST /v2/admin/hooks/gates/:gateId/rotate-secret/',
  'POST /v2/content/:contentType/:contentId/notes/:noteId/resolve/',
  'POST /v2/content/:contentType/:contentId/notes/:noteId/reopen/',
  'POST /v2/admin/visitor-access/secret/',
  // The body is the export file itself, not JSON
  'POST /v2/admin/imports/blog/',
  'POST /v2/admin/imports/:importId/cancel/',
  'POST /v2/admin/docs/:workspace/versions/:label/make-latest/',
  'POST /v2/admin/docs/review-workflow/',
  'DELETE /v2/content/:contentType/:contentId/presence/',
  // Leaving a page type, a collection or a component (spec 079 §6)
  ...['page-types/:id', 'collections/:id', 'components/:key'].map((of) => `DELETE /v2/admin/${of}/presence/`),
];

describe('typed shapes in the API reference', () => {
  let app: FastifyInstance;
  let spec: { paths: Record<string, Record<string, any>> };

  beforeAll(async () => {
    app = await buildApp();
    await app.ready();
    spec = (await app.inject({ method: 'GET', url: '/openapi.json' })).json();
  });
  afterAll(async () => {
    await app.close();
  });

  const operation = (key: string) => {
    const [method, url] = key.split(' ') as [string, string];
    return spec.paths[url.replace(/:([A-Za-z]+)/g, '{$1}')]?.[method.toLowerCase()];
  };
  const body = (key: string) => operation(key).requestBody?.content?.['application/json']?.schema;

  it('documents 135 operations, each of which is a real route', () => {
    expect(documentedRoutes()).toHaveLength(135);
    for (const key of documentedRoutes()) expect(operation(key), key).toBeTruthy();
  });

  it('gives every one a typed reply, and a typed body where it takes one', () => {
    for (const key of documentedRoutes()) {
      const op = operation(key);
      const ok = Object.keys(op.responses).find((code) => code.startsWith('2'));
      expect(ok, `${key} has no success reply`).toBeTruthy();
      if (ok !== '204') {
        const schema = op.responses[ok!].content?.['application/json']?.schema;
        expect(schema?.properties ?? schema?.type, `${key} reply`).toBeTruthy();
      }
      // Cancelling a bulk operation, rotating a gate's secret, and resolving or reopening a note take no body
      if (/^(POST|PATCH|PUT) /.test(key) && !BODYLESS.includes(key)) {
        expect(Object.keys(body(key)?.properties ?? {}).length, `${key} body is not described`).toBeGreaterThan(0);
      }
    }
  });

  it('names the fields a client sends', () => {
    expect(Object.keys(body('POST /v2/bulk/').properties).sort()).toEqual(['content_ids', 'content_type', 'operation', 'parameters']);
    expect(body('POST /v2/bulk/').properties.operation.enum).toContain('update_fields');
    expect(Object.keys(body('POST /v2/bulk/').properties.parameters.properties)).toEqual(expect.arrayContaining(['fields', 'publish', 'from_locale', 'to_locale', 'confirm']));
    expect(body('POST /v2/content/:contentType/:contentId/workflow/action/').required).toEqual(expect.arrayContaining(['action']));
    expect(Object.keys(body('POST /v2/content/:contentType/:contentId/workflow/notify/').properties).sort()).toEqual(['emails', 'message']);
    expect(body('POST /v2/content/:contentType/:contentId/preview/').properties.access_type.enum).toEqual(['public', 'login_required', 'email_allowlist']);
  });

  it('documents query filters as parameters', () => {
    const names = (key: string) => (operation(key).parameters ?? []).filter((p: any) => p.in === 'query').map((p: any) => p.name);
    expect(names('GET /v2/bulk/')).toEqual(expect.arrayContaining(['page', 'page_size', 'status']));
    expect(names('GET /v2/workflows/my-assignments/')).toEqual(expect.arrayContaining(['content_type', 'page', 'page_size']));
  });

  it('changes nothing about how a request is checked: the caller is identified first', async () => {
    const none = await app.inject({ method: 'POST', url: '/v2/bulk/', payload: { nonsense: true } });
    expect(none.statusCode).toBe(401);
  });

  it('has a checker that notices what is wrong', () => {
    const schema = { type: 'object', required: ['a'], properties: { a: { type: 'string', enum: ['x'] }, b: { type: ['integer', 'null'] } }, additionalProperties: false };
    expect(problems(schema, { a: 'x', b: null })).toEqual([]);
    expect(problems(schema, { a: 'y', b: 'no', c: 1 })).toEqual(['$.a: "y" is not one of ["x"]', '$.b: is string, documented as integer or null', '$.c: returned but not documented']);
    expect(problems(schema, {})).toEqual(['$.a: documented as always present, but missing']);
  });
});
