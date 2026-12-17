# 033 - API Documentation

## Dependencies
- 001-project-setup-architecture
- 003-authentication
- All API specs (004-012)

## Overview

Provide comprehensive, interactive API documentation using OpenAPI 3.1 specification with Scalar as the documentation viewer. Documentation is auto-generated from route definitions and includes examples, authentication guidance, and SDK references.

## Technology Stack

| Component | Technology |
|-----------|------------|
| Specification | OpenAPI 3.1 |
| Documentation UI | Scalar |
| Schema Generation | @fastify/swagger |
| Type Safety | Zod to OpenAPI |

## Documentation Endpoints

```
GET /docs           → Scalar interactive documentation
GET /docs/openapi   → OpenAPI JSON specification
GET /docs/openapi.yaml → OpenAPI YAML specification
```

## Implementation

### Fastify Swagger Setup

```typescript
// src/plugins/swagger.ts

import fastifySwagger from '@fastify/swagger';
import fastifyScalar from '@scalar/fastify-api-reference';
import { FastifyInstance } from 'fastify';

export async function registerSwagger(fastify: FastifyInstance) {
  await fastify.register(fastifySwagger, {
    openapi: {
      openapi: '3.1.0',
      info: {
        title: 'CMS API',
        description: `
# Introduction

A headless CMS REST API.

## Authentication

All API requests require authentication via API token. You can pass the token in two ways:

### Query Parameter
\`\`\`
GET /v2/pages/?auth_token=YOUR_TOKEN
\`\`\`

### Authorization Header
\`\`\`
Authorization: Bearer YOUR_TOKEN
\`\`\`

## Token Types

| Type | Permissions | Use Case |
|------|-------------|----------|
| Read | Read published content | Frontend applications |
| Write | Read/write all content | Admin operations, CI/CD |

## Response Format

All responses follow this structure:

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
        `,
        version: '2.0.0',
        contact: {
          name: 'API Support',
          email: 'api@example.com',
        },
        license: {
          name: 'MIT',
        },
      },
      servers: [
        {
          url: 'http://localhost:3800',
          description: 'Development server',
        },
        {
          url: 'https://api.yourcms.com',
          description: 'Production server',
        },
      ],
      tags: [
        { name: 'Pages', description: 'Page content management' },
        { name: 'Blog Posts', description: 'Blog post management' },
        { name: 'Collections', description: 'Collection item management' },
        { name: 'Media', description: 'Media file management' },
        { name: 'Feeds', description: 'RSS, Atom, and Sitemap feeds' },
        { name: 'Webhooks', description: 'Webhook management' },
        { name: 'Jobs', description: 'Async job status' },
        { name: 'Health', description: 'Health check endpoints' },
      ],
      components: {
        securitySchemes: {
          bearerAuth: {
            type: 'http',
            scheme: 'bearer',
            description: 'API token in Authorization header',
          },
          queryAuth: {
            type: 'apiKey',
            in: 'query',
            name: 'auth_token',
            description: 'API token as query parameter',
          },
        },
      },
      security: [
        { bearerAuth: [] },
        { queryAuth: [] },
      ],
    },
  });

  await fastify.register(fastifyScalar, {
    routePrefix: '/docs',
    configuration: {
      theme: 'kepler',
      darkMode: true,
      hiddenClients: ['unirest'],
      defaultHttpClient: {
        targetKey: 'javascript',
        clientKey: 'fetch',
      },
      customCss: `
        .scalar-app { font-family: 'Inter', system-ui, sans-serif; }
      `,
    },
  });

  // Also expose raw OpenAPI spec
  fastify.get('/docs/openapi', async () => {
    return fastify.swagger();
  });

  fastify.get('/docs/openapi.yaml', async (request, reply) => {
    const yaml = await import('yaml');
    reply.header('Content-Type', 'text/yaml');
    return yaml.stringify(fastify.swagger());
  });
}
```

### Zod Schema to OpenAPI

```typescript
// src/lib/openapi.ts

import { z } from 'zod';
import { extendZodWithOpenApi } from '@asteasolutions/zod-to-openapi';

extendZodWithOpenApi(z);

// Example: Page schema with OpenAPI metadata
export const PageSchema = z.object({
  slug: z.string()
    .openapi({ example: 'homepage', description: 'URL-friendly identifier' }),
  page_type: z.string()
    .openapi({ example: 'landing_page', description: 'Page type key' }),
  status: z.enum(['draft', 'published'])
    .openapi({ description: 'Publication status' }),
  fields: z.record(z.unknown())
    .openapi({ description: 'Dynamic fields based on page type schema' }),
  updated: z.string().datetime()
    .openapi({ example: '2024-01-15T10:30:00Z' }),
  published: z.string().datetime().nullable()
    .openapi({ example: '2024-01-15T12:00:00Z' }),
}).openapi('Page');

export const PageListResponseSchema = z.object({
  data: z.array(PageSchema),
  meta: z.object({
    count: z.number().openapi({ example: 42, description: 'Total items' }),
    previous_page: z.number().nullable().openapi({ example: null }),
    next_page: z.number().nullable().openapi({ example: 2 }),
  }),
}).openapi('PageListResponse');
```

### Route Documentation

```typescript
// src/routes/pages.ts

import { FastifyInstance } from 'fastify';
import { PageListResponseSchema, PageSchema } from '../schemas/page';

export async function pageRoutes(fastify: FastifyInstance) {
  fastify.get('/v2/pages/:pageType/', {
    schema: {
      summary: 'List pages by type',
      description: 'Retrieve all pages of a specific page type. Supports filtering, pagination, and locale selection.',
      tags: ['Pages'],
      params: {
        type: 'object',
        properties: {
          pageType: {
            type: 'string',
            description: 'Page type key (e.g., "landing_page", "case_study")',
            example: 'landing_page',
          },
        },
        required: ['pageType'],
      },
      querystring: {
        type: 'object',
        properties: {
          page: {
            type: 'integer',
            default: 1,
            description: 'Page number for pagination',
          },
          page_size: {
            type: 'integer',
            default: 10,
            maximum: 100,
            description: 'Items per page',
          },
          locale: {
            type: 'string',
            description: 'Locale code (e.g., "en", "es")',
            example: 'en',
          },
          preview: {
            type: 'integer',
            enum: [0, 1],
            default: 0,
            description: 'Include draft content (requires write token)',
          },
          levels: {
            type: 'integer',
            minimum: 1,
            maximum: 5,
            default: 2,
            description: 'Reference expansion depth',
          },
          'fields.hero_title': {
            type: 'string',
            description: 'Filter by field value',
          },
          order: {
            type: 'string',
            description: 'Sort order (e.g., "-updated" for descending)',
            example: '-updated',
          },
        },
      },
      response: {
        200: PageListResponseSchema,
        401: {
          type: 'object',
          properties: {
            error: { type: 'string', example: 'Invalid or missing API token' },
          },
        },
        404: {
          type: 'object',
          properties: {
            error: { type: 'string', example: 'Page type not found' },
          },
        },
      },
    },
  }, async (request, reply) => {
    // Implementation
  });

  fastify.get('/v2/pages/:pageType/:pageSlug/', {
    schema: {
      summary: 'Get single page',
      description: 'Retrieve a specific page by type and slug.',
      tags: ['Pages'],
      params: {
        type: 'object',
        properties: {
          pageType: { type: 'string', example: 'landing_page' },
          pageSlug: { type: 'string', example: 'homepage' },
        },
        required: ['pageType', 'pageSlug'],
      },
      querystring: {
        type: 'object',
        properties: {
          locale: { type: 'string', example: 'en' },
          preview: { type: 'integer', enum: [0, 1], default: 0 },
          levels: { type: 'integer', minimum: 1, maximum: 5, default: 2 },
        },
      },
      response: {
        200: {
          type: 'object',
          properties: {
            data: PageSchema,
          },
        },
        404: {
          type: 'object',
          properties: {
            error: { type: 'string', example: 'Page not found' },
          },
        },
      },
    },
  }, async (request, reply) => {
    // Implementation
  });
}
```

## Documentation Sections

### Getting Started

```markdown
## Quick Start

### 1. Get Your API Token

Navigate to your environment settings in the Admin UI and create a Read token.

### 2. Install the SDK

\`\`\`bash
npm install cms-client
\`\`\`

### 3. Fetch Content

\`\`\`javascript
import { createClient } from 'cms-client';

const client = createClient('your_api_token', false, 10000, 'https://api.yourcms.com');

// Fetch a page
const page = await client.page.retrieve('landing_page', 'homepage');

// Fetch blog posts
const posts = await client.post.list({ page: 1, page_size: 10 });

// Fetch a collection
const team = await client.content.retrieve(['team_members']);
\`\`\`
```

### SDK Examples

```markdown
## SDK Examples

### JavaScript/TypeScript

\`\`\`typescript
import { createClient } from 'cms-client';

const client = createClient(process.env.CMS_API_TOKEN);

// Pages
const homePage = await client.page.retrieve('*', 'homepage');
const landingPages = await client.page.list('landing_page');

// Blog
const posts = await client.post.list({ page: 1, page_size: 10 });
const post = await client.post.retrieve('my-first-post');
const categories = await client.category.list();
const tags = await client.tag.list();
const authors = await client.author.list();

// Collections
const content = await client.content.retrieve(['team_members', 'offices']);

// Search
const results = await client.post.search('keyword');
\`\`\`

### Python

\`\`\`python
from cms_client import CmsClient

client = CmsClient('your_api_token')

# Pages
page = client.pages.get('landing_page', 'homepage')
pages = client.pages.list('landing_page')

# Blog
posts = client.posts.all()
post = client.posts.get('my-first-post')

# Collections
content = client.content_fields.get(['team_members'])
\`\`\`

### Ruby

\`\`\`ruby
require 'cms_client'

CmsClient::api_token = 'your_api_token'

# Pages
page = CmsClient::Page.find('landing_page', 'homepage')

# Blog
posts = CmsClient::Post.all
post = CmsClient::Post.find('my-first-post')

# Collections
content = CmsClient::Content.fetch(['team_members'])
\`\`\`
```

### Error Reference

```markdown
## Error Codes

| Status | Code | Description |
|--------|------|-------------|
| 400 | validation_error | Request validation failed |
| 401 | unauthorized | Invalid or missing API token |
| 403 | forbidden | Token lacks required permissions |
| 404 | not_found | Resource does not exist |
| 409 | conflict | Resource state conflict |
| 422 | unprocessable | Valid syntax but cannot process |
| 429 | rate_limited | Too many requests |
| 500 | internal_error | Server error |

### Error Response Format

\`\`\`json
{
  "error": "validation_error",
  "message": "Invalid page_size: must be between 1 and 100",
  "details": {
    "field": "page_size",
    "value": 500,
    "constraint": "maximum"
  },
  "request_id": "req_abc123"
}
\`\`\`
```

### Rate Limits

```markdown
## Rate Limits

| Token Type | Read Limit | Write Limit |
|------------|------------|-------------|
| Read | 1000 req/min | N/A |
| Write | 1000 req/min | 100 req/min |

### Rate Limit Headers

\`\`\`
X-RateLimit-Limit: 1000
X-RateLimit-Remaining: 950
X-RateLimit-Reset: 1705312800
\`\`\`

### Exceeding Limits

When rate limited, you'll receive:

\`\`\`json
{
  "error": "rate_limited",
  "message": "Rate limit exceeded. Retry after 30 seconds.",
  "retry_after": 30
}
\`\`\`
```

## Scalar Configuration

### Custom Theme

```typescript
const scalarConfig = {
  theme: 'kepler',
  darkMode: true,
  layout: 'modern',
  showSidebar: true,
  searchHotKey: 'k',
  metaData: {
    title: 'CMS API Documentation',
    description: 'Headless CMS REST API',
    ogImage: 'https://example.com/api-docs-og.png',
  },
  favicon: '/favicon.ico',
  logo: '/logo.svg',
  hiddenClients: ['unirest', 'clojure'],
  defaultHttpClient: {
    targetKey: 'javascript',
    clientKey: 'fetch',
  },
  authentication: {
    preferredSecurityScheme: 'bearerAuth',
  },
};
```

### Client Code Generation

Scalar automatically generates code examples for:

- JavaScript (fetch, axios)
- Python (requests, httpx)
- Ruby (net/http, faraday)
- PHP (guzzle, curl)
- Go (net/http)
- cURL
- HTTPie

## Versioning

### Version Header

```
GET /v2/pages/
X-API-Version: 2024-01-15
```

### Deprecation Notices

```json
{
  "data": { ... },
  "meta": {
    "deprecation_warning": {
      "message": "The 'author' field is deprecated. Use 'authors' array instead.",
      "sunset_date": "2025-01-01",
      "migration_guide": "https://docs.example.com/migration/author-to-authors"
    }
  }
}
```

## Developer Portal Features

### API Explorer

- Interactive "Try It" for all endpoints
- Automatic authentication injection
- Request history
- Response visualization

### Code Snippets

- Copy-ready code in multiple languages
- Includes authentication setup
- Error handling examples

### Changelog

```
GET /docs/changelog
```

Displays version history, breaking changes, and migration guides.

## Deliverables

1. Fastify Swagger plugin configuration
2. Scalar documentation endpoint
3. OpenAPI 3.1 specification generation
4. Zod to OpenAPI schema conversion
5. Route documentation annotations
6. SDK examples section
7. Error reference documentation
8. Rate limit documentation
9. Changelog endpoint
10. Custom theming

## Acceptance Criteria

- [ ] /docs serves Scalar documentation UI
- [ ] /docs/openapi returns valid OpenAPI 3.1 JSON
- [ ] All routes have summary and description
- [ ] Request/response schemas documented
- [ ] Authentication methods documented
- [ ] Try-it feature works with API tokens
- [ ] Code examples generated for all endpoints
- [ ] Error codes documented with examples
- [ ] Rate limits documented
- [ ] SDK usage examples included
- [ ] Dark mode supported
- [ ] Mobile-responsive documentation
