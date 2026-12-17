# Module Structure

Each module follows a consistent structure:

```
modules/<name>/
├── <name>.routes.ts      # Route definitions (Fastify plugin)
├── <name>.controller.ts  # Request handlers
├── <name>.service.ts     # Business logic
├── <name>.repository.ts  # Database queries
├── <name>.schema.ts      # Zod validation schemas
├── <name>.types.ts       # TypeScript types
└── <name>.test.ts        # Module tests
```

## Layer Responsibilities

### Routes (`*.routes.ts`)
- Define HTTP endpoints
- Wire up request/response schemas for validation
- Call controller methods
- Export as Fastify plugin

### Controller (`*.controller.ts`)
- Handle HTTP request/response
- Parse and validate input
- Call service methods
- Format responses

### Service (`*.service.ts`)
- Implement business logic
- Coordinate between repositories
- Handle caching, webhooks, etc.
- No direct database access

### Repository (`*.repository.ts`)
- Database CRUD operations
- Query building
- No business logic

### Schema (`*.schema.ts`)
- Zod schemas for validation
- Request/response types
- Derive TypeScript types

### Types (`*.types.ts`)
- TypeScript interfaces/types
- Domain models
- DTOs

## Example Usage

```typescript
// pages.routes.ts
import { FastifyPluginAsync } from 'fastify';
import { PagesController } from './pages.controller.js';
import { listPagesSchema, getPageSchema } from './pages.schema.js';

export const pagesRoutes: FastifyPluginAsync = async (fastify) => {
  const controller = new PagesController(fastify);

  fastify.get('/', { schema: listPagesSchema }, controller.list);
  fastify.get('/:slug', { schema: getPageSchema }, controller.getBySlug);
};
```
