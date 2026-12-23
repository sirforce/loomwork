import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import Fastify, { FastifyInstance } from 'fastify';
import swaggerPlugin from '../../../src/shared/plugins/swagger.js';

describe('Swagger Plugin', () => {
  let fastify: FastifyInstance;

  beforeAll(async () => {
    fastify = Fastify({ logger: false });
    await fastify.register(swaggerPlugin);
    await fastify.ready();
  });

  afterAll(async () => {
    await fastify.close();
  });

  describe('OpenAPI Specification', () => {
    it('registers swagger and generates OpenAPI spec', async () => {
      const spec = fastify.swagger();

      expect(spec).toBeDefined();
      expect(spec.openapi).toBe('3.1.0');
      expect(spec.info.title).toBe('Loomwork API');
      expect(spec.info.version).toBe('2.0.0');
    });

    it('includes API description with authentication info', async () => {
      const spec = fastify.swagger();

      expect(spec.info.description).toContain('Authentication');
      expect(spec.info.description).toContain('auth_token');
      expect(spec.info.description).toContain('Bearer');
    });

    it('includes required tags', async () => {
      const spec = fastify.swagger();
      const tagNames = spec.tags?.map((t) => t.name) || [];

      expect(tagNames).toContain('Health');
      expect(tagNames).toContain('Pages');
      expect(tagNames).toContain('Posts');
      expect(tagNames).toContain('Collections');
      expect(tagNames).toContain('Media');
      expect(tagNames).toContain('Feeds');
      // Nothing that has no routes, and every group that routes use is described
      expect(tagNames).not.toContain('Jobs');
      for (const used of ['Admin Page Types', 'Admin Collections', 'Admin Components', 'Admin Webhooks', 'Copy and sync', 'Versions', 'Workflow', 'Content']) expect(tagNames).toContain(used);
      expect(tagNames).toContain('Forms');
      expect(tagNames).toContain('Admin Forms');
    });

    it('includes security schemes', async () => {
      const spec = fastify.swagger();
      const schemes = spec.components?.securitySchemes || {};

      expect(schemes).toHaveProperty('bearerAuth');
      expect(schemes).toHaveProperty('apiKeyQuery');
      expect((schemes as Record<string, { type: string }>).bearerAuth.type).toBe('http');
      expect((schemes as Record<string, { type: string }>).apiKeyQuery.type).toBe('apiKey');
    });

    it('includes common schemas', async () => {
      const spec = fastify.swagger();
      const schemas = spec.components?.schemas || {};

      expect(schemas).toHaveProperty('Error');
      expect(schemas).toHaveProperty('PaginationMeta');
      expect(schemas).not.toHaveProperty('JobResponse');
      // Errors as the server answers them (shared/errors/api-error.ts)
      expect(Object.keys((schemas as Record<string, { properties: object }>).Error!.properties)).toEqual(['status', 'code', 'message', 'details']);
    });

    it('describes errors, writes and limits as they are', async () => {
      const text = fastify.swagger().info.description!;
      expect(text).toContain('"code": "VALIDATION_ERROR"');
      for (const code of ['INVALID_TOKEN', 'INSUFFICIENT_PERMISSIONS', 'NOT_FOUND', 'ALREADY_EXISTS', 'CONTENT_INVALID', 'STALE_MODEL', 'RATE_LIMITED']) expect(text).toContain(code);
      expect(text).not.toMatch(/job_id|request_id|\/v2\/jobs|landing_page|100 req\/min/);
      expect(text).toContain('202 Accepted');
      // Write keys are refused in the query string
      expect(text).toMatch(/write keys?[^.]*header/i);
    });

    it('includes server configurations', async () => {
      const spec = fastify.swagger();

      expect(spec.servers).toBeDefined();
      // The server that serves the reference is the one its examples call: never localhost on a live site
      expect(spec.servers).toEqual([{ url: '/', description: 'This server' }]);
    });

    it('has no external SDK documentation link', async () => {
      const spec = fastify.swagger();

      expect(spec.externalDocs).toBeUndefined();
    });
  });

  describe('Documentation Endpoints', () => {
    it('GET /docs redirects to /docs/', async () => {
      const response = await fastify.inject({
        method: 'GET',
        url: '/docs',
      });

      // Scalar redirects /docs to /docs/
      expect(response.statusCode).toBe(301);
      expect(response.headers.location).toBe('/docs/');
    });

    it('GET /docs/ returns Scalar API Reference page', async () => {
      const response = await fastify.inject({
        method: 'GET',
        url: '/docs/',
      });

      expect(response.statusCode).toBe(200);
      expect(response.headers['content-type']).toContain('text/html');
    });

    it('GET /openapi.json returns OpenAPI JSON', async () => {
      const response = await fastify.inject({
        method: 'GET',
        url: '/openapi.json',
      });

      expect(response.statusCode).toBe(200);
      expect(response.headers['content-type']).toContain('application/json');

      const spec = JSON.parse(response.payload);
      expect(spec.openapi).toBe('3.1.0');
      expect(spec.info.title).toBe('Loomwork API');
    });

    it('GET /openapi.yaml returns OpenAPI YAML', async () => {
      const response = await fastify.inject({
        method: 'GET',
        url: '/openapi.yaml',
      });

      expect(response.statusCode).toBe(200);
      expect(response.headers['content-type']).toContain('text/yaml');
      expect(response.payload).toContain('openapi: 3.1.0');
      expect(response.payload).toContain('title: Loomwork API');
    });

    it('has no changelog of its own: the repository\'s CHANGELOG.md is the one', async () => {
      expect((await fastify.inject({ method: 'GET', url: '/docs/changelog' })).statusCode).toBe(404);
    });

    it('GET /docs/sdk-examples returns SDK code examples', async () => {
      const response = await fastify.inject({
        method: 'GET',
        url: '/docs/sdk-examples',
      });

      expect(response.statusCode).toBe(200);
      const examples = JSON.parse(response.payload);

      // Examples call the REST API directly, without a vendor SDK
      expect(examples.javascript).toBeDefined();
      expect(examples.javascript.example).toContain('fetch(');
      expect(examples.javascript.example).toContain("get('/pages/landing-page/home/')");
      // Slugs and keys have hyphens, never underscores, and pages are created at /v2/pages/
      expect(JSON.stringify(examples)).not.toMatch(/landing_page|team_members/);
      expect(examples.curl.example).toContain('-X POST "https://your-cms-api.com/v2/pages/"');

      expect(examples.python).toBeDefined();
      expect(examples.python.install).toContain('pip install requests');

      expect(examples.ruby).toBeDefined();
      expect(examples.ruby.example).toContain('Net::HTTP');

      expect(examples.curl).toBeDefined();
      expect(examples.curl.example).toContain('curl');
    });

    it('GET /docs/errors returns error code documentation', async () => {
      const response = await fastify.inject({
        method: 'GET',
        url: '/docs/errors',
      });

      expect(response.statusCode).toBe(200);
      const errors = JSON.parse(response.payload);

      expect(errors.description).toBeDefined();
      expect(errors.codes).toBeInstanceOf(Array);

      const errorCodes = errors.codes.map((e: { code: string }) => e.code);
      for (const code of ['VALIDATION_ERROR', 'INVALID_TOKEN', 'INSUFFICIENT_PERMISSIONS', 'NOT_FOUND', 'CONTENT_INVALID', 'RATE_LIMITED', 'INTERNAL_ERROR']) expect(errorCodes).toContain(code);
    });

    it('GET /docs/rate-limits returns rate limit documentation', async () => {
      const response = await fastify.inject({
        method: 'GET',
        url: '/docs/rate-limits',
      });

      expect(response.statusCode).toBe(200);
      const rateLimits = JSON.parse(response.payload);

      expect(rateLimits.description).toBeDefined();
      expect(rateLimits.limits).toBeInstanceOf(Array);
      expect(rateLimits.headers).toBeInstanceOf(Array);

      const headerNames = rateLimits.headers.map((h: { name: string }) => h.name);
      expect(headerNames).toContain('X-RateLimit-Limit');
      expect(headerNames).toContain('X-RateLimit-Remaining');
      expect(headerNames).toContain('X-RateLimit-Reset');
      expect(headerNames).toContain('Retry-After');
      expect(JSON.stringify(rateLimits)).not.toContain('100 req/min');
    });
  });

  describe('YAML Conversion', () => {
    it('converts complex nested objects to valid YAML', async () => {
      const response = await fastify.inject({
        method: 'GET',
        url: '/openapi.yaml',
      });

      const yaml = response.payload;

      // Should have proper YAML structure
      expect(yaml).toContain('info:');
      expect(yaml).toContain('paths:');
      expect(yaml).toContain('components:');

      // Should not have JSON syntax
      expect(yaml).not.toContain('{"');
      expect(yaml).not.toContain('"}');
    });

    it('handles multiline strings in YAML', async () => {
      const response = await fastify.inject({
        method: 'GET',
        url: '/openapi.yaml',
      });

      const yaml = response.payload;

      // The description contains multiline content - should use block scalar
      expect(yaml).toContain('description:');
    });
  });

  describe('Scalar Configuration', () => {
    it('includes Scalar with configured theme', async () => {
      const response = await fastify.inject({
        method: 'GET',
        url: '/docs/',
      });

      // Scalar page should be rendered with HTML
      expect(response.statusCode).toBe(200);
      expect(response.headers['content-type']).toContain('text/html');
      // The HTML should contain Scalar scripts
      expect(response.payload).toContain('scalar');
    });
  });
});

describe('OpenAPI Spec Content', () => {
  let fastify: FastifyInstance;
  let spec: Record<string, unknown>;

  beforeAll(async () => {
    fastify = Fastify({ logger: false });
    await fastify.register(swaggerPlugin);
    await fastify.ready();
    spec = fastify.swagger() as Record<string, unknown>;
  });

  afterAll(async () => {
    await fastify.close();
  });

  it('has contact information', () => {
    const info = spec.info as Record<string, unknown>;
    expect(info.contact).toBeDefined();
    expect((info.contact as Record<string, unknown>).url).toBe('https://loomwork.link');
  });

  it('has license information', () => {
    const info = spec.info as Record<string, unknown>;
    expect(info.license).toBeDefined();
    const license = info.license as Record<string, unknown>;
    expect(license.name).toBe('AGPL-3.0-only');
    expect(license.url).toBe('https://www.gnu.org/licenses/agpl-3.0.html');
  });


  it('has default security requirements', () => {
    const security = spec.security as Array<Record<string, unknown>>;
    expect(security).toBeDefined();
    expect(security.length).toBeGreaterThan(0);
  });
});
