import type { FastifyInstance } from 'fastify';
import fp from 'fastify-plugin';
import swagger from '@fastify/swagger';
import { routeDoc } from '../http/route-docs.js';
import scalarReference from '@scalar/fastify-api-reference';
import { getConfig } from '../../config/index.js';

const API_DESCRIPTION = `
# Introduction

A headless CMS REST API. It provides content management capabilities with support for pages, blog posts, collections, and media files.

## Authentication

All API requests require authentication via API token. You can pass the token in two ways:

### Query Parameter (for GET requests)
\`\`\`
GET /v2/pages/?auth_token=YOUR_TOKEN
\`\`\`

### Authorization Header (recommended)
\`\`\`
Authorization: Bearer YOUR_TOKEN
\`\`\`

## Token Types

| Type | Permissions | Use Case |
|------|-------------|----------|
| Read | Read published content only | Frontend applications |
| Write | Read/write all content including drafts | Admin operations, CI/CD |

## Response Format

All successful responses follow this structure:

\`\`\`json
{
  "data": { ... },
  "meta": {
    "count": 100,
    "previous_page": null,
    "next_page": 2
  }
}
\`\`\`

## Async Operations

Write operations (POST, PATCH, DELETE) return \`202 Accepted\` with a job ID:

\`\`\`json
{
  "job_id": "job_abc123",
  "status": "pending"
}
\`\`\`

Poll \`GET /v2/jobs/{job_id}/\` to check completion status.

## Client Usage

The API is plain REST over HTTPS, so any HTTP client works. Example:

\`\`\`javascript
const res = await fetch('https://your-cms-api.com/v2/pages/landing_page/homepage/?auth_token=YOUR_TOKEN');
const { data } = await res.json();
\`\`\`
`;

const ERROR_CODES_DESCRIPTION = `
## Error Response Format

All errors follow this structure:

\`\`\`json
{
  "error": "error_code",
  "message": "Human readable description",
  "details": { ... },
  "request_id": "req_abc123"
}
\`\`\`

## Error Codes

| Status | Code | Description |
|--------|------|-------------|
| 400 | validation_error | Request validation failed |
| 401 | unauthorized | Invalid or missing API token |
| 403 | forbidden | Token lacks required permissions |
| 404 | not_found | Resource does not exist |
| 409 | conflict | Resource state conflict (e.g., slug already exists) |
| 422 | unprocessable | Valid syntax but cannot process |
| 429 | rate_limited | Too many requests |
| 500 | internal_error | Server error |
`;

const RATE_LIMIT_DESCRIPTION = `
## Rate Limits

| Token Type | Read Limit | Write Limit |
|------------|------------|-------------|
| Read | 1000 req/min | N/A |
| Write | 1000 req/min | 100 req/min |

### Rate Limit Headers

All responses include these headers:

\`\`\`
X-RateLimit-Limit: 1000
X-RateLimit-Remaining: 950
X-RateLimit-Reset: 1705312800
\`\`\`

### Exceeding Limits

When rate limited, you'll receive a 429 response:

\`\`\`json
{
  "error": "rate_limited",
  "message": "Rate limit exceeded. Please try again later.",
  "retry_after": 30
}
\`\`\`
`;

async function swaggerPlugin(fastify: FastifyInstance): Promise<void> {
  const config = getConfig();

  // Register Swagger/OpenAPI
  await fastify.register(swagger, {
    // Routes that check their input in the handler document their shapes apart (shared/http/route-docs.ts)
    transform: ({ schema, url, route }) => {
      const methods = Array.isArray(route.method) ? route.method : [route.method];
      const doc = methods.map((m) => routeDoc(m, url)).find(Boolean);
      if (!doc || !schema) return { schema, url };
      return { schema: { ...schema, ...(doc.body && { body: doc.body }), ...(doc.querystring && { querystring: doc.querystring }), ...(doc.response && { response: doc.response }) }, url };
    },
    openapi: {
      openapi: '3.1.0',
      info: {
        title: 'Loomwork API',
        description: API_DESCRIPTION,
        version: '2.0.0',
        contact: {
          name: 'Loomwork',
          url: 'https://loomwork.link',
        },
        license: {
          name: 'AGPL-3.0-only',
          url: 'https://www.gnu.org/licenses/agpl-3.0.html',
        },
      },
      servers: [
        {
          url: `http://localhost:${config.server.port}`,
          description: 'Development server',
        },
        {
          url: 'https://api.example.com',
          description: 'Production server',
        },
      ],
      tags: [
        { name: 'Health', description: 'Health check and status endpoints' },
        { name: 'Pages', description: 'Page content management - flexible content types with custom schemas' },
        { name: 'Posts', description: 'Blog posts - standard blog functionality with authors, categories, and tags' },
        { name: 'Authors', description: 'Blog post authors' },
        { name: 'Categories', description: 'Blog post categories' },
        { name: 'Tags', description: 'Blog post tags' },
        { name: 'Collections', description: 'Collections - repeatable content items with custom schemas' },
        { name: 'Media', description: 'Media file management - upload, retrieve, and delete files' },
        { name: 'Webhooks', description: 'Webhook management - configure event notifications' },
        { name: 'Feeds', description: 'RSS, Atom, and Sitemap feeds' },
        { name: 'Jobs', description: 'Async job status tracking' },
        { name: 'Forms', description: 'Public forms (spec 052, 053): published definitions, submissions, view and start counters, save and continue' },
        { name: 'Admin Forms', description: 'Form builder (spec 053): forms, versions, templates, the processing pipeline, the inbox, reports and exports (write key)' },
        { name: 'Commerce', description: 'Commerce (spec 057): products from the catalog collections, cart quotes, hosted checkout (Stripe, PayPal, Shopify, Amazon Pay), order status, and the providers\' signed webhooks. Money is integer minor units' },
        { name: 'Admin Commerce', description: 'Commerce settings (write-only provider credentials, connection tests, the catalog template) and orders: list, detail, fulfillment, notes and CSV export (write key)' },
      ],
      components: {
        securitySchemes: {
          bearerAuth: {
            type: 'http',
            scheme: 'bearer',
            description: 'Bearer token in Authorization header (recommended)',
          },
          apiKeyQuery: {
            type: 'apiKey',
            in: 'query',
            name: 'auth_token',
            description: 'API token as query parameter',
          },
        },
        schemas: {
          Error: {
            type: 'object',
            properties: {
              error: { type: 'string', example: 'validation_error' },
              message: { type: 'string', example: 'Invalid request parameters' },
              details: { type: 'object' },
              request_id: { type: 'string', example: 'req_abc123' },
            },
          },
          PaginationMeta: {
            type: 'object',
            properties: {
              count: { type: 'integer', example: 100 },
              previous_page: { type: 'integer', nullable: true, example: null },
              next_page: { type: 'integer', nullable: true, example: 2 },
            },
          },
          JobResponse: {
            type: 'object',
            properties: {
              job_id: { type: 'string', example: 'job_abc123' },
              status: { type: 'string', enum: ['pending', 'processing', 'completed', 'failed'] },
            },
          },
        },
      },
      security: [
        { bearerAuth: [] },
        { apiKeyQuery: [] },
      ],
    },
  });

  // Register Scalar API Reference with enhanced configuration
  await fastify.register(scalarReference, {
    routePrefix: '/docs',
    configuration: {
      theme: 'kepler',
      // Fonts from the package, not a third-party font host (privacy; the /docs CSP allows 'self' only)
      withDefaultFonts: false,
      // No "Ask AI" agent: it calls Scalar's hosted services, which a self-hosted install shouldn't
      agent: { disabled: true },
      darkMode: true,
      layout: 'modern',
      showSidebar: true,
      searchHotKey: 'k',
      metaData: {
        title: 'Loomwork API Documentation',
        description: 'Headless CMS REST API',
      },
      hiddenClients: ['unirest'],
      defaultHttpClient: {
        targetKey: 'js',
        clientKey: 'fetch',
      },
      authentication: {
        preferredSecurityScheme: 'bearerAuth',
      },
    },
  });

  // OpenAPI JSON endpoint
  fastify.get('/openapi.json', {
    schema: { hide: true },
  }, async () => {
    return fastify.swagger();
  });

  // OpenAPI YAML endpoint
  fastify.get('/openapi.yaml', {
    schema: { hide: true },
  }, async (_request, reply) => {
    const spec = fastify.swagger();
    const yaml = jsonToYaml(spec);
    reply.header('Content-Type', 'text/yaml');
    return yaml;
  });

  // Changelog endpoint
  fastify.get('/docs/changelog', {
    schema: { hide: true },
  }, async () => {
    return {
      versions: [
        {
          version: '2.0.0',
          date: '2024-01-15',
          changes: [
            {
              type: 'added',
              description: 'Initial release',
            },
            {
              type: 'added',
              description: 'Support for pages, posts, collections, and media',
            },
            {
              type: 'added',
              description: 'Webhook management endpoints',
            },
            {
              type: 'added',
              description: 'RSS, Atom, and Sitemap feed generation',
            },
          ],
        },
      ],
    };
  });

  // SDK examples endpoint
  fastify.get('/docs/sdk-examples', {
    schema: { hide: true },
  }, async () => {
    return {
      javascript: {
        example: `const BASE = 'https://your-cms-api.com/v2';
const TOKEN = 'your_api_token';
const get = (path, params = {}) =>
  fetch(\`\${BASE}\${path}?\${new URLSearchParams({ ...params, auth_token: TOKEN })}\`)
    .then((res) => res.json());

// Fetch a page
const page = await get('/pages/landing_page/homepage/');

// Fetch blog posts
const posts = await get('/posts/', { page: 1, page_size: 10 });

// Fetch a collection
const team = await get('/content/', { keys: 'team_members' });`,
      },
      python: {
        install: 'pip install requests',
        example: `import requests

BASE = 'https://your-cms-api.com/v2'
TOKEN = 'your_api_token'

def get(path, **params):
    return requests.get(f'{BASE}{path}', params={**params, 'auth_token': TOKEN}).json()

# Fetch a page
page = get('/pages/landing_page/homepage/')

# Fetch blog posts
posts = get('/posts/', page=1, page_size=10)

# Fetch a collection
content = get('/content/', keys='team_members')`,
      },
      ruby: {
        example: `require 'net/http'
require 'json'

BASE = 'https://your-cms-api.com/v2'
TOKEN = 'your_api_token'

def get(path, params = {})
  uri = URI("#{BASE}#{path}")
  uri.query = URI.encode_www_form(params.merge(auth_token: TOKEN))
  JSON.parse(Net::HTTP.get(uri))
end

# Fetch a page
page = get('/pages/landing_page/homepage/')

# Fetch blog posts
posts = get('/posts/', page: 1, page_size: 10)

# Fetch a collection
content = get('/content/', keys: 'team_members')`,
      },
      curl: {
        example: `# Fetch a page
curl "https://your-cms-api.com/v2/pages/landing_page/homepage/?auth_token=YOUR_TOKEN"

# Fetch blog posts
curl "https://your-cms-api.com/v2/posts/?auth_token=YOUR_TOKEN"

# Create content (requires write token)
curl -X POST "https://your-cms-api.com/v2/pages/landing_page/" \\
  -H "Authorization: Bearer YOUR_WRITE_TOKEN" \\
  -H "Content-Type: application/json" \\
  -d '{"slug": "new-page", "fields": {"title": "New Page"}}'`,
      },
    };
  });

  // Error codes documentation endpoint
  fastify.get('/docs/errors', {
    schema: { hide: true },
  }, async () => {
    return {
      description: ERROR_CODES_DESCRIPTION,
      codes: [
        { status: 400, code: 'validation_error', description: 'Request validation failed' },
        { status: 401, code: 'unauthorized', description: 'Invalid or missing API token' },
        { status: 403, code: 'forbidden', description: 'Token lacks required permissions' },
        { status: 404, code: 'not_found', description: 'Resource does not exist' },
        { status: 409, code: 'conflict', description: 'Resource state conflict' },
        { status: 422, code: 'unprocessable', description: 'Valid syntax but cannot process' },
        { status: 429, code: 'rate_limited', description: 'Too many requests' },
        { status: 500, code: 'internal_error', description: 'Server error' },
      ],
    };
  });

  // Rate limits documentation endpoint
  fastify.get('/docs/rate-limits', {
    schema: { hide: true },
  }, async () => {
    return {
      description: RATE_LIMIT_DESCRIPTION,
      limits: [
        { tokenType: 'Read', readLimit: '1000 req/min', writeLimit: 'N/A' },
        { tokenType: 'Write', readLimit: '1000 req/min', writeLimit: '100 req/min' },
      ],
      headers: [
        { name: 'X-RateLimit-Limit', description: 'Maximum requests per window' },
        { name: 'X-RateLimit-Remaining', description: 'Remaining requests in current window' },
        { name: 'X-RateLimit-Reset', description: 'Unix timestamp when window resets' },
      ],
    };
  });
}

// Simple JSON to YAML converter
function jsonToYaml(obj: unknown, indent = 0): string {
  const spaces = '  '.repeat(indent);

  if (obj === null) return 'null';
  if (obj === undefined) return '';
  if (typeof obj === 'boolean') return obj.toString();
  if (typeof obj === 'number') return obj.toString();
  if (typeof obj === 'string') {
    // Check if string needs quoting
    if (
      obj.includes('\n') ||
      obj.includes(':') ||
      obj.includes('#') ||
      obj.startsWith(' ') ||
      obj.endsWith(' ')
    ) {
      // Use literal block scalar for multiline strings
      if (obj.includes('\n')) {
        const lines = obj.split('\n').map((line) => spaces + '  ' + line);
        return '|\n' + lines.join('\n');
      }
      return JSON.stringify(obj);
    }
    return obj;
  }

  if (Array.isArray(obj)) {
    if (obj.length === 0) return '[]';
    return obj
      .map((item) => {
        const value = jsonToYaml(item, indent + 1);
        if (typeof item === 'object' && item !== null) {
          return `${spaces}- ${value.trim().replace(/^\s+/, '')}`;
        }
        return `${spaces}- ${value}`;
      })
      .join('\n');
  }

  if (typeof obj === 'object') {
    const entries = Object.entries(obj as Record<string, unknown>);
    if (entries.length === 0) return '{}';
    return entries
      .map(([key, value]) => {
        const yamlValue = jsonToYaml(value, indent + 1);
        if (typeof value === 'object' && value !== null && !Array.isArray(value)) {
          return `${spaces}${key}:\n${yamlValue}`;
        }
        if (Array.isArray(value) && value.length > 0) {
          return `${spaces}${key}:\n${yamlValue}`;
        }
        return `${spaces}${key}: ${yamlValue}`;
      })
      .join('\n');
  }

  return String(obj);
}

export default fp(swaggerPlugin, {
  name: 'swagger',
});
