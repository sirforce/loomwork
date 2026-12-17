# 037 - Integration Testing

## Dependencies
- All API specs (001-018)
- 028-development-environment
- 033-api-documentation

## Overview

Implement an end-to-end integration test harness that validates API compatibility with a JavaScript client. The harness automatically creates tenants, environments, seeds configurable amounts of test data, and verifies the API behaves as documented.

## Test Architecture

```
┌─────────────────────────────────────────────────────────────────┐
│                    Integration Test Suite                       │
├─────────────────────────────────────────────────────────────────┤
│                                                                 │
│  1. Setup Phase                                                 │
│     ├── Create test tenant                                     │
│     ├── Create dev + staging environments                      │
│     ├── Generate API keys (read + write)                       │
│     └── Initialize the JavaScript API client                   │
│                                                                 │
│  2. Seeding Phase                                               │
│     ├── Create page types                                      │
│     ├── Create pages with all field types                      │
│     ├── Create blog posts with authors/categories/tags         │
│     ├── Create collection definitions                          │
│     ├── Create collection items                                │
│     └── Upload media files                                     │
│                                                                 │
│  3. Verification Phase                                          │
│     ├── Test all GET endpoints via the API client             │
│     ├── Verify response structure matches the spec            │
│     ├── Test pagination                                        │
│     ├── Test filtering                                         │
│     ├── Test reference expansion                               │
│     ├── Test localization                                      │
│     └── Test search                                            │
│                                                                 │
│  4. Write Operation Phase                                       │
│     ├── Create content via API                                 │
│     ├── Update content via API                                 │
│     ├── Delete content via API                                 │
│     └── Verify async job completion                            │
│                                                                 │
│  5. Cleanup Phase                                               │
│     └── Delete test tenant (optional)                          │
│                                                                 │
└─────────────────────────────────────────────────────────────────┘
```

## CLI Interface

```bash
# Run full integration test suite
pnpm test:integration

# Run with specific data volume
pnpm test:integration --volume minimal    # 50 items
pnpm test:integration --volume moderate   # 500 items
pnpm test:integration --volume stress     # 5000+ items
pnpm test:integration --volume custom --pages 100 --posts 1000 --collections 50

# Run specific test phases
pnpm test:integration --only setup,seed
pnpm test:integration --only verify
pnpm test:integration --only write

# Keep test data after run (for debugging)
pnpm test:integration --no-cleanup

# Use existing test tenant
pnpm test:integration --tenant-id tenant_existing123

# Verbose output
pnpm test:integration --verbose

# Generate compatibility report
pnpm test:integration --report json > compatibility-report.json
```

## Configuration

```typescript
// tests/integration/config.ts

export interface IntegrationTestConfig {
  // API endpoints
  apiBaseUrl: string;
  adminBaseUrl: string;

  // Data volume
  volume: 'minimal' | 'moderate' | 'stress' | 'custom';
  customVolume?: {
    pages: number;
    posts: number;
    collectionItems: number;
    mediaFiles: number;
  };

  // Test behavior
  cleanup: boolean;
  verbose: boolean;
  parallelism: number;
  timeout: number;

  // Existing resources
  existingTenantId?: string;
  existingReadToken?: string;
  existingWriteToken?: string;
}

export const defaultConfig: IntegrationTestConfig = {
  apiBaseUrl: process.env.CMS_API_URL || 'http://localhost:3800',
  adminBaseUrl: process.env.ADMIN_URL || 'http://localhost:3801',
  volume: 'moderate',
  cleanup: true,
  verbose: false,
  parallelism: 5,
  timeout: 30000,
};

export const volumePresets = {
  minimal: {
    pages: 10,
    posts: 30,
    collectionItems: 10,
    mediaFiles: 5,
  },
  moderate: {
    pages: 50,
    posts: 400,
    collectionItems: 50,
    mediaFiles: 20,
  },
  stress: {
    pages: 200,
    posts: 4500,
    collectionItems: 300,
    mediaFiles: 100,
  },
};
```

## Test Setup

### Tenant & Environment Setup

```typescript
// tests/integration/setup.ts

import { AdminClient } from './clients/admin-client';

export async function setupTestEnvironment(config: IntegrationTestConfig): Promise<TestContext> {
  const admin = new AdminClient(config.adminBaseUrl);

  // Create or use existing tenant
  let tenant: Tenant;
  if (config.existingTenantId) {
    tenant = await admin.getTenant(config.existingTenantId);
    console.log(`Using existing tenant: ${tenant.name}`);
  } else {
    tenant = await admin.createTenant({
      name: `Integration Test ${Date.now()}`,
      slug: `integration-test-${Date.now()}`,
    });
    console.log(`Created tenant: ${tenant.name}`);
  }

  // Create two environments: dev and staging
  const devEnv = await admin.createEnvironment(tenant.id, {
    name: 'Development',
    slug: 'development',
    type: 'DEVELOPMENT',
  });

  const stagingEnv = await admin.createEnvironment(tenant.id, {
    name: 'Staging',
    slug: 'staging',
    type: 'STAGING',
  });

  // Generate API keys
  const devReadKey = await admin.createApiKey(tenant.id, devEnv.id, {
    name: 'Dev Read Key',
    type: 'READ',
  });

  const devWriteKey = await admin.createApiKey(tenant.id, devEnv.id, {
    name: 'Dev Write Key',
    type: 'WRITE',
  });

  const stagingReadKey = await admin.createApiKey(tenant.id, stagingEnv.id, {
    name: 'Staging Read Key',
    type: 'READ',
  });

  // Initialize API client
  const { createClient } = await import('cms-client');
  const apiClient = createClient(devReadKey.key, false, 10000, config.apiBaseUrl);

  return {
    tenant,
    environments: { dev: devEnv, staging: stagingEnv },
    keys: {
      devRead: devReadKey,
      devWrite: devWriteKey,
      stagingRead: stagingReadKey,
    },
    apiClient,
    admin,
  };
}
```

## Data Seeding

### Seed Data Generator

```typescript
// tests/integration/seeders/index.ts

import { faker } from '@faker-js/faker';

export async function seedTestData(
  context: TestContext,
  config: IntegrationTestConfig
): Promise<SeededData> {
  const volume = config.volume === 'custom'
    ? config.customVolume!
    : volumePresets[config.volume];

  console.log(`Seeding data: ${volume.pages} pages, ${volume.posts} posts, ${volume.collectionItems} collection items`);

  // Create page types
  const pageTypes = await seedPageTypes(context);

  // Create pages
  const pages = await seedPages(context, pageTypes, volume.pages);

  // Create blog authors
  const authors = await seedAuthors(context, 5);

  // Create categories
  const categories = await seedCategories(context, 10);

  // Create tags
  const tags = await seedTags(context, 20);

  // Create blog posts
  const posts = await seedPosts(context, {
    count: volume.posts,
    authors,
    categories,
    tags,
  });

  // Create collection definitions
  const collections = await seedCollectionDefinitions(context);

  // Create collection items
  const collectionItems = await seedCollectionItems(context, collections, volume.collectionItems);

  // Upload media
  const media = await seedMedia(context, volume.mediaFiles);

  return {
    pageTypes,
    pages,
    authors,
    categories,
    tags,
    posts,
    collections,
    collectionItems,
    media,
  };
}
```

### Page Seeder

```typescript
// tests/integration/seeders/pages.ts

export async function seedPageTypes(context: TestContext): Promise<PageType[]> {
  const api = new WriteApiClient(context.keys.devWrite.key, context.apiBaseUrl);

  const pageTypes = [
    {
      name: 'Landing Page',
      key: 'landing_page',
      fields: [
        { key: 'hero_title', type: 'short_text', required: true },
        { key: 'hero_subtitle', type: 'long_text' },
        { key: 'hero_image', type: 'image' },
        { key: 'hero_cta_text', type: 'short_text' },
        { key: 'hero_cta_url', type: 'short_text' },
        { key: 'features', type: 'repeater', fields: [
          { key: 'title', type: 'short_text' },
          { key: 'description', type: 'long_text' },
          { key: 'icon', type: 'short_text' },
        ]},
        { key: 'seo_title', type: 'short_text' },
        { key: 'seo_description', type: 'long_text' },
      ],
    },
    {
      name: 'Case Study',
      key: 'case_study',
      fields: [
        { key: 'client_name', type: 'short_text', required: true },
        { key: 'industry', type: 'dropdown', options: ['Tech', 'Finance', 'Healthcare', 'Retail'] },
        { key: 'challenge', type: 'wysiwyg' },
        { key: 'solution', type: 'wysiwyg' },
        { key: 'results', type: 'wysiwyg' },
        { key: 'testimonial_quote', type: 'long_text' },
        { key: 'testimonial_author', type: 'short_text' },
        { key: 'featured_image', type: 'image' },
        { key: 'related_cases', type: 'reference', reference_type: 'page', page_type: 'case_study', multiple: true },
      ],
    },
    {
      name: 'Standard Page',
      key: 'standard_page',
      fields: [
        { key: 'title', type: 'short_text', required: true },
        { key: 'body', type: 'wysiwyg' },
        { key: 'sidebar_content', type: 'wysiwyg' },
      ],
    },
  ];

  const created: PageType[] = [];
  for (const pt of pageTypes) {
    const result = await api.createPageType(pt);
    created.push(result);
  }

  return created;
}

export async function seedPages(
  context: TestContext,
  pageTypes: PageType[],
  count: number
): Promise<Page[]> {
  const api = new WriteApiClient(context.keys.devWrite.key, context.apiBaseUrl);
  const pages: Page[] = [];

  const distribution = {
    landing_page: Math.floor(count * 0.2),
    case_study: Math.floor(count * 0.5),
    standard_page: Math.floor(count * 0.3),
  };

  for (const [pageType, typeCount] of Object.entries(distribution)) {
    for (let i = 0; i < typeCount; i++) {
      const page = await api.createPage({
        page_type: pageType,
        slug: faker.helpers.slugify(faker.lorem.words(3)).toLowerCase(),
        status: faker.helpers.arrayElement(['draft', 'published', 'published', 'published']),
        fields: generatePageFields(pageType),
      });
      pages.push(page);

      if (context.config.verbose) {
        console.log(`Created page: ${page.slug}`);
      }
    }
  }

  return pages;
}

function generatePageFields(pageType: string): Record<string, any> {
  switch (pageType) {
    case 'landing_page':
      return {
        hero_title: faker.company.catchPhrase(),
        hero_subtitle: faker.lorem.paragraph(),
        hero_image: faker.image.urlLoremFlickr({ category: 'business' }),
        hero_cta_text: faker.helpers.arrayElement(['Get Started', 'Learn More', 'Contact Us']),
        hero_cta_url: '/contact',
        features: Array.from({ length: faker.number.int({ min: 3, max: 6 }) }, () => ({
          title: faker.company.buzzPhrase(),
          description: faker.lorem.sentences(2),
          icon: faker.helpers.arrayElement(['star', 'heart', 'check', 'zap']),
        })),
        seo_title: faker.lorem.words(6),
        seo_description: faker.lorem.sentences(2),
      };

    case 'case_study':
      return {
        client_name: faker.company.name(),
        industry: faker.helpers.arrayElement(['Tech', 'Finance', 'Healthcare', 'Retail']),
        challenge: `<p>${faker.lorem.paragraphs(2)}</p>`,
        solution: `<p>${faker.lorem.paragraphs(3)}</p>`,
        results: `<ul>${Array.from({ length: 3 }, () => `<li>${faker.lorem.sentence()}</li>`).join('')}</ul>`,
        testimonial_quote: faker.lorem.paragraph(),
        testimonial_author: faker.person.fullName(),
        featured_image: faker.image.urlLoremFlickr({ category: 'business' }),
      };

    case 'standard_page':
      return {
        title: faker.lorem.words(4),
        body: `<p>${faker.lorem.paragraphs(5, '</p><p>')}</p>`,
        sidebar_content: `<p>${faker.lorem.paragraph()}</p>`,
      };

    default:
      return {};
  }
}
```

### Blog Post Seeder

```typescript
// tests/integration/seeders/posts.ts

export async function seedPosts(
  context: TestContext,
  options: {
    count: number;
    authors: Author[];
    categories: Category[];
    tags: Tag[];
  }
): Promise<Post[]> {
  const api = new WriteApiClient(context.keys.devWrite.key, context.apiBaseUrl);
  const posts: Post[] = [];

  for (let i = 0; i < options.count; i++) {
    const post = await api.createPost({
      slug: faker.helpers.slugify(faker.lorem.words(5)).toLowerCase(),
      title: faker.lorem.sentence(),
      status: faker.helpers.arrayElement(['draft', 'published', 'published', 'published', 'published']),
      body: generateRichBlogContent(),
      summary: faker.lorem.paragraph(),
      seo_title: faker.lorem.words(6),
      meta_description: faker.lorem.sentences(2),
      featured_image: faker.image.urlLoremFlickr({ category: 'nature' }),
      author: faker.helpers.arrayElement(options.authors).slug,
      categories: faker.helpers.arrayElements(
        options.categories.map(c => c.slug),
        faker.number.int({ min: 1, max: 3 })
      ),
      tags: faker.helpers.arrayElements(
        options.tags.map(t => t.slug),
        faker.number.int({ min: 2, max: 5 })
      ),
      published: faker.helpers.maybe(() =>
        faker.date.past({ years: 2 }).toISOString(),
        { probability: 0.8 }
      ),
    });

    posts.push(post);

    // Progress indicator
    if ((i + 1) % 100 === 0 || i === options.count - 1) {
      console.log(`Seeded ${i + 1}/${options.count} posts`);
    }
  }

  return posts;
}

function generateRichBlogContent(): string {
  const sections = [];

  // Intro paragraph
  sections.push(`<p>${faker.lorem.paragraphs(2)}</p>`);

  // Heading + content
  sections.push(`<h2>${faker.lorem.words(5)}</h2>`);
  sections.push(`<p>${faker.lorem.paragraphs(3)}</p>`);

  // Bullet list
  sections.push(`<ul>`);
  for (let i = 0; i < faker.number.int({ min: 3, max: 6 }); i++) {
    sections.push(`<li>${faker.lorem.sentence()}</li>`);
  }
  sections.push(`</ul>`);

  // Another section
  sections.push(`<h2>${faker.lorem.words(4)}</h2>`);
  sections.push(`<p>${faker.lorem.paragraphs(2)}</p>`);

  // Blockquote
  sections.push(`<blockquote><p>${faker.lorem.paragraph()}</p></blockquote>`);

  // Conclusion
  sections.push(`<h2>Conclusion</h2>`);
  sections.push(`<p>${faker.lorem.paragraphs(2)}</p>`);

  return sections.join('\n');
}
```

## Verification Tests

### API Client Tests

```typescript
// tests/integration/verify/client-compatibility.test.ts

import { describe, it, expect, beforeAll } from 'vitest';

describe('Client Compatibility', () => {
  let context: TestContext;
  let client: CmsClient;

  beforeAll(async () => {
    context = await getTestContext();
    client = context.apiClient;
  });

  describe('Pages API', () => {
    it('retrieves page by type and slug', async () => {
      const response = await client.page.retrieve('landing_page', 'homepage');

      expect(response.data).toBeDefined();
      expect(response.data.slug).toBe('homepage');
      expect(response.data.page_type).toBe('landing_page');
      expect(response.data.fields).toBeDefined();
    });

    it('lists pages by type', async () => {
      const response = await client.page.list('case_study', {
        page: 1,
        page_size: 10,
      });

      expect(response.data).toBeInstanceOf(Array);
      expect(response.meta).toBeDefined();
      expect(response.meta.count).toBeGreaterThan(0);
    });

    it('filters pages by field value', async () => {
      const response = await client.page.list('case_study', {
        'fields.industry': 'Tech',
      });

      expect(response.data.every(p => p.fields.industry === 'Tech')).toBe(true);
    });

    it('expands references to specified level', async () => {
      const response = await client.page.retrieve('case_study', 'test-case', {
        levels: 3,
      });

      // If related_cases references exist, they should be expanded
      if (response.data.fields.related_cases?.length > 0) {
        expect(typeof response.data.fields.related_cases[0]).toBe('object');
        expect(response.data.fields.related_cases[0].slug).toBeDefined();
      }
    });

    it('retrieves draft content with preview flag', async () => {
      // This requires write token
      const writeClient = createClient(context.keys.devWrite.key, false, 10000, context.apiBaseUrl);

      const response = await writeClient.page.list('landing_page', {
        preview: 1,
      });

      const hasDrafts = response.data.some(p => p.status === 'draft');
      expect(hasDrafts).toBe(true);
    });
  });

  describe('Blog Posts API', () => {
    it('lists posts with pagination', async () => {
      const page1 = await client.post.list({ page: 1, page_size: 10 });
      const page2 = await client.post.list({ page: 2, page_size: 10 });

      expect(page1.data).toHaveLength(10);
      expect(page2.data).toHaveLength(10);
      expect(page1.data[0].slug).not.toBe(page2.data[0].slug);
    });

    it('retrieves single post by slug', async () => {
      const response = await client.post.retrieve('test-post-slug');

      expect(response.data).toBeDefined();
      expect(response.data.slug).toBe('test-post-slug');
      expect(response.data.title).toBeDefined();
      expect(response.data.body).toBeDefined();
    });

    it('lists posts by category', async () => {
      const response = await client.post.list({
        category_slug: 'technology',
      });

      expect(response.data.every(p =>
        p.categories.some(c => c.slug === 'technology')
      )).toBe(true);
    });

    it('lists posts by tag', async () => {
      const response = await client.post.list({
        tag_slug: 'featured',
      });

      expect(response.data.every(p =>
        p.tags.some(t => t.slug === 'featured')
      )).toBe(true);
    });

    it('lists posts by author', async () => {
      const response = await client.post.list({
        author_slug: 'john-doe',
      });

      expect(response.data.every(p =>
        p.author.slug === 'john-doe'
      )).toBe(true);
    });

    it('searches posts', async () => {
      const response = await client.post.search('technology', {
        page: 1,
        page_size: 10,
      });

      expect(response.data).toBeInstanceOf(Array);
      expect(response.meta).toBeDefined();
    });
  });

  describe('Collections API', () => {
    it('retrieves collection items', async () => {
      const response = await client.content.retrieve(['team_members']);

      expect(response.data).toBeDefined();
      expect(response.data.team_members).toBeInstanceOf(Array);
    });

    it('retrieves multiple collections', async () => {
      const response = await client.content.retrieve(['team_members', 'offices']);

      expect(response.data.team_members).toBeDefined();
      expect(response.data.offices).toBeDefined();
    });

    it('filters collection items', async () => {
      const response = await client.content.retrieve(['team_members'], {
        'team_members.department': 'Engineering',
      });

      expect(response.data.team_members.every(m =>
        m.department === 'Engineering'
      )).toBe(true);
    });
  });

  describe('Authors API', () => {
    it('lists all authors', async () => {
      const response = await client.author.list();

      expect(response.data).toBeInstanceOf(Array);
      expect(response.data[0]).toHaveProperty('slug');
      expect(response.data[0]).toHaveProperty('first_name');
    });

    it('retrieves single author', async () => {
      const response = await client.author.retrieve('john-doe');

      expect(response.data).toBeDefined();
      expect(response.data.slug).toBe('john-doe');
    });
  });

  describe('Categories API', () => {
    it('lists all categories', async () => {
      const response = await client.category.list();

      expect(response.data).toBeInstanceOf(Array);
      expect(response.data[0]).toHaveProperty('slug');
      expect(response.data[0]).toHaveProperty('name');
    });

    it('retrieves single category', async () => {
      const response = await client.category.retrieve('technology');

      expect(response.data).toBeDefined();
      expect(response.data.slug).toBe('technology');
    });
  });

  describe('Tags API', () => {
    it('lists all tags', async () => {
      const response = await client.tag.list();

      expect(response.data).toBeInstanceOf(Array);
      expect(response.data[0]).toHaveProperty('slug');
      expect(response.data[0]).toHaveProperty('name');
    });
  });

  describe('Feeds API', () => {
    it('returns valid RSS feed', async () => {
      const response = await fetch(`${context.apiBaseUrl}/v2/feeds/rss/?auth_token=${context.keys.devRead.key}`);
      const xml = await response.text();

      expect(response.headers.get('content-type')).toContain('application/rss+xml');
      expect(xml).toContain('<rss');
      expect(xml).toContain('<channel>');
    });

    it('returns valid Atom feed', async () => {
      const response = await fetch(`${context.apiBaseUrl}/v2/feeds/atom/?auth_token=${context.keys.devRead.key}`);
      const xml = await response.text();

      expect(response.headers.get('content-type')).toContain('application/atom+xml');
      expect(xml).toContain('<feed');
    });

    it('returns valid sitemap', async () => {
      const response = await fetch(`${context.apiBaseUrl}/v2/feeds/sitemap/?auth_token=${context.keys.devRead.key}`);
      const xml = await response.text();

      expect(response.headers.get('content-type')).toContain('application/xml');
      expect(xml).toContain('<urlset');
    });
  });
});
```

### Response Structure Tests

```typescript
// tests/integration/verify/response-structure.test.ts

describe('Response Structure Compatibility', () => {
  it('page response matches the expected structure', async () => {
    const response = await client.page.retrieve('landing_page', 'homepage');

    // Verify exact structure
    expect(response).toMatchObject({
      data: {
        slug: expect.any(String),
        name: expect.any(String),
        page_type: expect.any(String),
        published: expect.any(String),
        updated: expect.any(String),
        fields: expect.any(Object),
      },
    });
  });

  it('post list response matches the expected structure', async () => {
    const response = await client.post.list({ page: 1, page_size: 10 });

    expect(response).toMatchObject({
      meta: {
        count: expect.any(Number),
        previous_page: expect.toBeOneOf([null, expect.any(Number)]),
        next_page: expect.toBeOneOf([null, expect.any(Number)]),
      },
      data: expect.any(Array),
    });

    expect(response.data[0]).toMatchObject({
      slug: expect.any(String),
      title: expect.any(String),
      body: expect.any(String),
      summary: expect.any(String),
      status: expect.any(String),
      created: expect.any(String),
      published: expect.any(String),
      updated: expect.any(String),
      author: {
        slug: expect.any(String),
        first_name: expect.any(String),
        last_name: expect.any(String),
      },
      categories: expect.any(Array),
      tags: expect.any(Array),
    });
  });

  it('collection response matches the expected structure', async () => {
    const response = await client.content.retrieve(['team_members']);

    expect(response).toMatchObject({
      data: {
        team_members: expect.any(Array),
      },
    });
  });
});
```

## Compatibility Report

```typescript
// tests/integration/report.ts

interface CompatibilityReport {
  timestamp: string;
  apiVersion: string;
  clientVersion: string;
  testVolume: string;
  duration: number;
  summary: {
    total: number;
    passed: number;
    failed: number;
    skipped: number;
  };
  endpoints: EndpointReport[];
  issues: Issue[];
}

interface EndpointReport {
  endpoint: string;
  method: string;
  compatible: boolean;
  tests: TestResult[];
  notes?: string;
}

export async function generateCompatibilityReport(
  results: TestResults
): Promise<CompatibilityReport> {
  return {
    timestamp: new Date().toISOString(),
    apiVersion: '2.0.0',
    clientVersion: require('cms-client/package.json').version,
    testVolume: config.volume,
    duration: results.duration,
    summary: {
      total: results.tests.length,
      passed: results.tests.filter(t => t.passed).length,
      failed: results.tests.filter(t => !t.passed).length,
      skipped: results.tests.filter(t => t.skipped).length,
    },
    endpoints: groupTestsByEndpoint(results.tests),
    issues: extractIssues(results.tests),
  };
}
```

## Performance Benchmarks

```typescript
// tests/integration/benchmarks.ts

describe('Performance Benchmarks', () => {
  it('page list p95 < 100ms', async () => {
    const times: number[] = [];

    for (let i = 0; i < 100; i++) {
      const start = performance.now();
      await client.page.list('case_study', { page: 1, page_size: 10 });
      times.push(performance.now() - start);
    }

    const p95 = percentile(times, 95);
    expect(p95).toBeLessThan(100);
    console.log(`Page list p95: ${p95.toFixed(2)}ms`);
  });

  it('post search p95 < 200ms', async () => {
    const times: number[] = [];

    for (let i = 0; i < 50; i++) {
      const start = performance.now();
      await client.post.search('technology');
      times.push(performance.now() - start);
    }

    const p95 = percentile(times, 95);
    expect(p95).toBeLessThan(200);
    console.log(`Post search p95: ${p95.toFixed(2)}ms`);
  });
});
```

## Deliverables

1. Integration test CLI
2. Test configuration system
3. Tenant/environment setup automation
4. Data seeding with faker.js
5. API client verification tests
6. Response structure validation
7. Pagination tests
8. Filtering tests
9. Reference expansion tests
10. Write operation tests
11. Performance benchmarks
12. Compatibility report generator
13. Cleanup utilities

## Acceptance Criteria

- [ ] CLI supports configurable data volume
- [ ] Tenant and environments created automatically
- [ ] API keys generated and stored securely
- [ ] The JavaScript API client initializes successfully
- [ ] All page endpoints pass compatibility tests
- [ ] All post endpoints pass compatibility tests
- [ ] All collection endpoints pass compatibility tests
- [ ] Pagination works as documented
- [ ] Filtering works as documented
- [ ] Reference expansion works to level 5
- [ ] Feeds are valid XML
- [ ] Performance meets benchmarks
- [ ] Compatibility report generated
- [ ] Cleanup removes test data (when enabled)
