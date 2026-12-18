import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../../src/app.js';

/**
 * The Admin UI's content proxy sends `Content-Type: application/json` on every request, DELETEs without a body
 * included. Fastify 5 refuses an empty JSON body by default (400 before any handler runs); the API accepts it.
 */
describe('JSON requests without a body', () => {
  let app: FastifyInstance;

  beforeAll(async () => {
    app = await buildApp({ logger: false });
    await app.ready();
  });

  afterAll(async () => {
    await app.close();
  });

  const json = { 'content-type': 'application/json' };

  it('lets a DELETE with a JSON content type and no body reach the route (401 without a key, not 400)', async () => {
    const res = await app.inject({ method: 'DELETE', url: '/v2/pages/*/home/', headers: json });
    expect(res.statusCode).toBe(401);
  });

  it('does the same with a charset on the content type', async () => {
    const res = await app.inject({ method: 'DELETE', url: '/v2/pages/*/home/', headers: { 'content-type': 'application/json; charset=utf-8' } });
    expect(res.statusCode).toBe(401);
  });

  it('still refuses malformed JSON', async () => {
    const res = await app.inject({ method: 'POST', url: '/v2/pages/', headers: json, payload: '{bad json' });
    expect(res.statusCode).toBe(400);
  });

  it('still refuses prototype-poisoning keys', async () => {
    const res = await app.inject({ method: 'POST', url: '/v2/pages/', headers: json, payload: '{"__proto__":{"x":1},"slug":"a"}' });
    expect(res.statusCode).toBe(400);
  });

  it('still parses a normal JSON body (validation runs on it)', async () => {
    const res = await app.inject({ method: 'POST', url: '/v2/pages/', headers: json, payload: '{}' });
    expect(res.statusCode).toBe(400);
    expect(res.json().code).toBe('VALIDATION_ERROR');
  });
});
