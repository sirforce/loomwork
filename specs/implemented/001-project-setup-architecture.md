# 001 - Project Setup and Architecture

## Dependencies
- None (this is the foundation)

## Overview
Set up the foundational Node.js/TypeScript project with Fastify framework, establishing the core architecture patterns for the headless CMS API.

## Technology Stack

### Core
- **Runtime**: Node.js 20+ LTS
- **Language**: TypeScript 5.x with strict mode
- **Framework**: Fastify 4.x (chosen over Express for better performance and native TypeScript support)
- **Database**: PostgreSQL 15+ via Prisma ORM
- **Validation**: Zod for runtime validation and type inference
- **API Documentation**: OpenAPI 3.1 via @fastify/swagger

### Development Tools
- **Package Manager**: pnpm (faster, disk-efficient)
- **Build**: tsup (fast TypeScript bundler)
- **Testing**: Vitest + Supertest
- **Linting**: ESLint + Prettier
- **Git Hooks**: Husky + lint-staged

## Project Structure

```
cms/
├── src/
│   ├── index.ts                 # Application entry point
│   ├── app.ts                   # Fastify app configuration
│   ├── config/
│   │   ├── index.ts             # Configuration loader
│   │   ├── env.ts               # Environment variable validation
│   │   └── constants.ts         # Application constants
│   ├── modules/
│   │   ├── auth/                # Authentication (API keys + JWT)
│   │   ├── organizations/       # Multi-tenancy
│   │   ├── pages/               # Pages content type
│   │   ├── collections/         # Collections content type
│   │   ├── posts/               # Blog posts content type
│   │   ├── media/               # Media management
│   │   ├── webhooks/            # Webhook delivery
│   │   └── feeds/               # RSS, Atom, Sitemap
│   ├── shared/
│   │   ├── database/            # Prisma client and utilities
│   │   ├── middleware/          # Global middleware
│   │   ├── errors/              # Error handling
│   │   ├── utils/               # Shared utilities
│   │   └── types/               # Shared TypeScript types
│   └── jobs/                    # Background job processors
├── prisma/
│   ├── schema.prisma            # Database schema
│   └── migrations/              # Database migrations
├── tests/
│   ├── unit/                    # Unit tests
│   ├── integration/             # Integration tests
│   └── fixtures/                # Test data
├── docs/                        # API documentation source
├── specs/                       # Implementation specs
├── docker/
│   ├── Dockerfile               # Production container
│   └── docker-compose.yml       # Local development
├── .env.example                 # Environment template
├── package.json
├── tsconfig.json
├── vitest.config.ts
└── CLAUDE.md
```

## Module Pattern

Each module follows a consistent structure:

```
modules/pages/
├── pages.routes.ts      # Route definitions
├── pages.controller.ts  # Request handlers
├── pages.service.ts     # Business logic
├── pages.repository.ts  # Database queries
├── pages.schema.ts      # Zod validation schemas
├── pages.types.ts       # TypeScript types
└── pages.test.ts        # Module tests
```

## Core Patterns

### Dependency Injection
Use Fastify's built-in decorator pattern for dependency injection:

```typescript
// Register services as Fastify decorators
fastify.decorate('pagesService', pagesService);

// Access in routes
fastify.get('/pages', async (request, reply) => {
  const pages = await fastify.pagesService.list(request.query);
  return pages;
});
```

### Error Handling
Standardized error responses matching the API spec:

```typescript
interface ApiError {
  status: number;
  code: string;
  message: string;
  details?: Record<string, unknown>;
}
```

### Request/Response Validation
All endpoints use Zod schemas for validation with automatic OpenAPI generation:

```typescript
const listPagesSchema = {
  querystring: z.object({
    page: z.coerce.number().min(1).default(1),
    page_size: z.coerce.number().min(1).max(100).default(10),
    locale: z.string().optional(),
  }),
  response: {
    200: pagesListResponseSchema,
  },
};
```

## Configuration

### Environment Variables
```
# Server
PORT=3000
HOST=0.0.0.0
NODE_ENV=development

# Database
DATABASE_URL=postgresql://user:pass@localhost:5432/cms

# Authentication
JWT_SECRET=your-secret-key
JWT_EXPIRES_IN=7d

# Media (Cloudinary)
CLOUDINARY_CLOUD_NAME=your-cloud
CLOUDINARY_API_KEY=your-key
CLOUDINARY_API_SECRET=your-secret

# Redis (for caching and job queues)
REDIS_URL=redis://localhost:6379
```

## API Versioning

API is versioned via URL path: `/v2/...`

This keeps the API versioned and allows future breaking changes without disrupting existing integrations.

## Deliverables

1. Initialize project with pnpm and TypeScript
2. Configure Fastify with plugins (CORS, Helmet, Rate Limiting)
3. Set up Prisma with PostgreSQL connection
4. Create base module structure
5. Implement health check endpoint
6. Configure OpenAPI documentation
7. Set up Docker Compose for local development
8. Create initial test infrastructure

## Acceptance Criteria

- [ ] `pnpm dev` starts development server with hot reload
- [ ] `pnpm build` produces production bundle
- [ ] `pnpm test` runs test suite
- [ ] `GET /health` returns server status
- [ ] `GET /docs` shows OpenAPI documentation
- [ ] Docker Compose starts API + PostgreSQL + Redis
