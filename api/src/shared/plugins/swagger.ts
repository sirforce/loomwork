import type { FastifyInstance } from 'fastify';
import fp from 'fastify-plugin';
import swagger from '@fastify/swagger';
import { routeDoc } from '../http/route-docs.js';
import scalarReference from '@scalar/fastify-api-reference';
import { getConfig } from '../../config/index.js';

const ERRORS: Array<{ status: number; code: string; description: string }> = [
  { status: 400, code: 'VALIDATION_ERROR', description: 'The request is not shaped as the route asks. `details.errors` lists what is wrong by path' },
  { status: 401, code: 'INVALID_TOKEN', description: 'No API key, or one that is not valid' },
  { status: 403, code: 'INSUFFICIENT_PERMISSIONS', description: 'The key or the person may not do this' },
  { status: 404, code: 'NOT_FOUND', description: 'Nothing is there' },
  { status: 409, code: 'ALREADY_EXISTS', description: 'A slug or key is in use' },
  { status: 409, code: 'CONFLICT', description: 'The state of what is changed does not allow it. Features have codes of their own here, such as `STALE_DRAFT` and `STALE_MODEL` when someone saved a newer version' },
  { status: 422, code: 'VALIDATION_ERROR', description: 'Well shaped, but refers to something that does not exist or cannot be combined' },
  { status: 422, code: 'CONTENT_INVALID', description: 'Content that does not fit its page type or collection. `details.problems` lists each problem by path, never a value' },
  { status: 429, code: 'RATE_LIMITED', description: 'Too many requests. `details.retryAfter` is in seconds' },
  { status: 500, code: 'INTERNAL_ERROR', description: 'Something went wrong on the server' },
];

const ERROR_CODES_DESCRIPTION = `
## Errors

Every error has this shape. \`code\` is stable and meant for programs; \`message\` is for people.

\`\`\`json
{
  "status": 422,
  "code": "VALIDATION_ERROR",
  "message": "Validation failed",
  "details": { "errors": { "schema.fields[2].colour": ["Unknown property"] } }
}
\`\`\`

| Status | Code | When |
|--------|------|------|
${ERRORS.map((e) => `| ${e.status} | \`${e.code}\` | ${e.description} |`).join('\n')}
`;

const rateLimitDescription = (max: number, windowMs: number) => `
## Rate limits

${max} requests per ${windowMs === 60_000 ? 'minute' : `${Math.round(windowMs / 1000)} seconds`} for each client, for reads and writes alike (\`RATE_LIMIT_MAX\`, \`RATE_LIMIT_WINDOW_MS\`). Form submissions and checkout have tighter limits of their own for each visitor.

Responses carry \`X-RateLimit-Limit\`, \`X-RateLimit-Remaining\` and \`X-RateLimit-Reset\` (seconds until the count starts again). Over the limit the answer is \`429\` with a \`Retry-After\` header:

\`\`\`json
{ "status": 429, "code": "RATE_LIMITED", "message": "Rate limit exceeded. Try again in 30 seconds.", "details": { "retryAfter": 30 } }
\`\`\`
`;

const apiDescription = (max: number, windowMs: number) => `
# Introduction

The REST API of Loomwork, a headless CMS: pages, blog posts, collections, media and forms for sites to read, and the routes that manage them. Paths start with \`/v2/\` and end with a slash. The [developer guide](https://www.loomwork.link/docs/) explains the ideas behind them.

## Authentication

Every request needs an API key of one environment.

| Key | Looks like | May | Send it |
|-----|-----------|-----|---------|
| Read | \`cms_read_\` + 32 hex | Read published content | \`Authorization: Bearer\`, or \`?auth_token=\` |
| Write | \`cms_write_\` + 32 hex | Read drafts (\`preview=1\`), write content, use \`/v2/admin/*\` | \`Authorization: Bearer\` only |

Write keys are refused in the query string, where they would end up in logs: send a write key in the header. Never put one in a browser.

\`\`\`
GET /v2/pages/landing-page/home/?auth_token=YOUR_READ_KEY
Authorization: Bearer YOUR_WRITE_KEY
\`\`\`

## Answers

\`\`\`json
{
  "data": { },
  "meta": { "count": 100, "previous_page": null, "next_page": 2 }
}
\`\`\`

Lists carry \`meta\`. \`levels\` (1 to 5) sets how deep references are expanded.

## Writes

Writes of content answer \`202 Accepted\`. The change is made before the answer is sent: there is nothing to poll. What follows from it (webhooks, share images, search) happens in the background.

Content that does not fit its page type or collection is refused with \`422 CONTENT_INVALID\`.
${ERROR_CODES_DESCRIPTION}${rateLimitDescription(max, windowMs)}
## Example

\`\`\`javascript
const res = await fetch('https://your-cms-api.com/v2/pages/landing-page/home/?auth_token=YOUR_READ_KEY');
const { data } = await res.json();
\`\`\`
`;

const ERROR_SHAPE = {
  type: 'object',
  required: ['status', 'code', 'message'],
  properties: {
    status: { type: 'integer', example: 422 },
    code: { type: 'string', example: 'VALIDATION_ERROR', description: 'Stable, for programs' },
    message: { type: 'string', example: 'Validation failed', description: 'For people' },
    details: { type: 'object', additionalProperties: true, description: 'What is wrong, by path. Never a value of content' },
  },
};
const ERROR_RESPONSE = { description: 'An error: `status`, `code`, `message` and sometimes `details`. The codes are listed under Errors in the introduction', ...ERROR_SHAPE };

const TAGS: Array<{ name: string; description: string }> = [
  { name: 'Health', description: 'Whether the API is up' },
  { name: 'Pages', description: 'Pages: content shaped by a page type' },
  { name: 'Posts', description: 'Blog posts, with authors, categories and tags' },
  { name: 'Authors', description: 'Authors of blog posts' },
  { name: 'Categories', description: 'Categories of blog posts' },
  { name: 'Tags', description: 'Tags of blog posts' },
  { name: 'Collections', description: 'Collection items: lists of things with a schema of their own, such as team members or locations' },
  { name: 'Content', description: 'Checking content against its page type or collection' },
  { name: 'Media', description: 'Files: upload, read, delete' },
  { name: 'Feeds', description: 'RSS, Atom and sitemaps' },
  { name: 'SEO', description: 'Robots, sitemaps, llms.txt and share images for sites' },
  { name: 'Docs', description: 'Versioned documentation workspaces' },
  { name: 'Forms', description: 'Public forms: published definitions, submissions, view and start counters, save and continue' },
  { name: 'Commerce', description: 'Commerce: products from the catalog collections, cart quotes, hosted checkout (Stripe, PayPal, Shopify, Amazon Pay), order status, and the providers\' signed webhooks. Money is integer minor units' },
  { name: 'Versions', description: 'Versions of a page, post or collection item: list, compare, restore' },
  { name: 'Workflow', description: 'Approval pipelines' },
  { name: 'Scheduling', description: 'Publishing and unpublishing at a set time' },
  { name: 'Review notes', description: 'Notes that reviewers leave on drafts' },
  { name: 'Presence', description: 'Who is editing an item now, and edit locks' },
  { name: 'Preview links', description: 'Links that show a draft to someone without an account' },
  { name: 'Bulk operations', description: 'One change to many items' },
  { name: 'Admin Page Types', description: 'Page types: their fields, changes with a preview, retired fields, versions and usage (write key; read keys may read the definitions)' },
  { name: 'Admin Collections', description: 'Collections: the same for collection schemas' },
  { name: 'Admin Components', description: 'The component library that page types share' },
  { name: 'Admin', description: 'The content report, and other routes for the whole environment' },
  { name: 'Admin Authors', description: 'Managing authors' },
  { name: 'Admin Locales', description: 'The languages of an environment' },
  { name: 'Admin SEO', description: 'SEO settings, the audit and share cards' },
  { name: 'Admin Redirects', description: 'Redirects for sites' },
  { name: 'Admin Forms', description: 'Form builder: forms, versions, templates, the processing pipeline, the inbox, reports and exports (write key)' },
  { name: 'Admin Commerce', description: 'Commerce settings (write-only provider credentials, connection tests, the catalog template) and orders: list, detail, fulfillment, notes and CSV export (write key)' },
  { name: 'Admin Transfer', description: 'Packages and backups: export, import, restore' },
  { name: 'Copy and sync', description: 'Comparing two environments and copying content and the content model between them' },
  { name: 'Admin Webhooks', description: 'Webhooks: where events are sent' },
  { name: 'Hooks', description: 'Process hooks that run when content is saved' },
  { name: 'Admin Audit', description: 'The audit log' },
  { name: 'Admin Users', description: 'People and their roles' },
  { name: 'Admin Tokens', description: 'API keys' },
  { name: 'Admin Organization', description: 'The environment itself: name, branding, settings' },
  { name: 'Admin Auth', description: 'Signing requests for the Admin UI' },
];

async function swaggerPlugin(fastify: FastifyInstance): Promise<void> {
  const config = getConfig();

  // Register Swagger/OpenAPI
  await fastify.register(swagger, {
    // Routes that check their input in the handler document their shapes apart (shared/http/route-docs.ts)
    transform: ({ schema, url, route }) => {
      const methods = Array.isArray(route.method) ? route.method : [route.method];
      const doc = methods.map((m) => routeDoc(m, url)).find(Boolean);
      if (!schema || schema.hide) return { schema, url };
      const typed = doc ? { ...schema, ...(doc.body && { body: doc.body }), ...(doc.querystring && { querystring: doc.querystring }), ...(doc.response && { response: doc.response }) } : schema;
      // Every route answers its errors in one shape; which codes, the route's description says
      const response = { ...(typed.response as Record<string, unknown> | undefined) };
      if (!Object.keys(response).some((status) => /^4/.test(status))) response['4XX'] = ERROR_RESPONSE;
      return { schema: { ...typed, response }, url };
    },
    openapi: {
      openapi: '3.1.0',
      info: {
        title: 'Loomwork API',
        description: apiDescription(config.rateLimit.max, config.rateLimit.windowMs),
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
      servers: [{ url: '/', description: 'This server' }],
      tags: TAGS,
      components: {
        securitySchemes: {
          bearerAuth: {
            type: 'http',
            scheme: 'bearer',
            description: 'An API key in the Authorization header. Write keys must be sent this way',
          },
          apiKeyQuery: {
            type: 'apiKey',
            in: 'query',
            name: 'auth_token',
            description: 'A read key as a query parameter. Write keys are refused here',
          },
        },
        schemas: {
          Error: ERROR_SHAPE as never,
          PaginationMeta: {
            type: 'object',
            properties: {
              count: { type: 'integer', example: 100 },
              previous_page: { type: 'integer', nullable: true, example: null },
              next_page: { type: 'integer', nullable: true, example: 2 },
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

  // SDK examples endpoint
  fastify.get('/docs/sdk-examples', {
    schema: { hide: true },
  }, async () => {
    return {
      javascript: {
        example: `const BASE = 'https://your-cms-api.com/v2';
const TOKEN = 'your_read_key';
const get = (path, params = {}) =>
  fetch(\`\${BASE}\${path}?\${new URLSearchParams({ ...params, auth_token: TOKEN })}\`)
    .then((res) => res.json());

// Fetch a page
const page = await get('/pages/landing-page/home/');

// Fetch blog posts
const posts = await get('/posts/', { page: 1, page_size: 10 });

// Fetch a collection
const team = await get('/content/', { keys: 'team-members' });`,
      },
      python: {
        install: 'pip install requests',
        example: `import requests

BASE = 'https://your-cms-api.com/v2'
TOKEN = 'your_read_key'

def get(path, **params):
    return requests.get(f'{BASE}{path}', params={**params, 'auth_token': TOKEN}).json()

# Fetch a page
page = get('/pages/landing-page/home/')

# Fetch blog posts
posts = get('/posts/', page=1, page_size=10)

# Fetch a collection
content = get('/content/', keys='team-members')`,
      },
      ruby: {
        example: `require 'net/http'
require 'json'

BASE = 'https://your-cms-api.com/v2'
TOKEN = 'your_read_key'

def get(path, params = {})
  uri = URI("#{BASE}#{path}")
  uri.query = URI.encode_www_form(params.merge(auth_token: TOKEN))
  JSON.parse(Net::HTTP.get(uri))
end

# Fetch a page
page = get('/pages/landing-page/home/')

# Fetch blog posts
posts = get('/posts/', page: 1, page_size: 10)

# Fetch a collection
content = get('/content/', keys: 'team-members')`,
      },
      curl: {
        example: `# Fetch a page
curl "https://your-cms-api.com/v2/pages/landing-page/home/?auth_token=YOUR_TOKEN"

# Fetch blog posts
curl "https://your-cms-api.com/v2/posts/?auth_token=YOUR_TOKEN"

# Create a page as a draft (a write key, in the header only)
curl -X POST "https://your-cms-api.com/v2/pages/" \\
  -H "Authorization: Bearer YOUR_WRITE_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{"page_type": "landing-page", "slug": "new-page", "status": "draft", "fields": {"title": "New page"}}'`,
      },
    };
  });

  // Error codes documentation endpoint
  fastify.get('/docs/errors', {
    schema: { hide: true },
  }, async () => {
    return {
      description: ERROR_CODES_DESCRIPTION,
      codes: ERRORS,
    };
  });

  // Rate limits documentation endpoint
  fastify.get('/docs/rate-limits', {
    schema: { hide: true },
  }, async () => {
    return {
      description: rateLimitDescription(config.rateLimit.max, config.rateLimit.windowMs),
      limits: [{ applies_to: 'Every client, reads and writes alike', max: config.rateLimit.max, window_ms: config.rateLimit.windowMs }],
      headers: [
        { name: 'X-RateLimit-Limit', description: 'Requests allowed in a window' },
        { name: 'X-RateLimit-Remaining', description: 'Requests left in this window' },
        { name: 'X-RateLimit-Reset', description: 'Seconds until the count starts again' },
        { name: 'Retry-After', description: 'On a 429: seconds to wait' },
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
