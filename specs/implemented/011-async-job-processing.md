# 011 - Async Job Processing

## Dependencies
- 001-project-setup-architecture
- 002-database-schema

## Overview
Implement background job processing for async operations. Write operations return `202 Accepted` immediately and process in the background. This ensures fast API response times and reliable processing.

## Job Types

| Job | Trigger | Purpose |
|-----|---------|---------|
| `content.create` | POST content | Create page/post/collection item |
| `content.update` | PATCH/PUT content | Update content |
| `content.delete` | DELETE content | Soft delete content |
| `media.process` | External URL in content | Download and upload to Cloudinary |
| `media.upload` | POST media | Process uploaded file |
| `webhook.deliver` | Content change | Send webhook notification |
| `search.index` | Content change | Update search index |

## Technology: BullMQ

Use BullMQ for Redis-based job queues:

- Reliable delivery with at-least-once semantics
- Automatic retries with backoff
- Job prioritization
- Delayed jobs
- Rate limiting
- Monitoring dashboard

### Installation

```bash
pnpm add bullmq ioredis
```

### Configuration

```typescript
// src/config/queue.ts
import { Queue, Worker, QueueEvents } from 'bullmq';
import Redis from 'ioredis';

const connection = new Redis(process.env.REDIS_URL, {
  maxRetriesPerRequest: null, // Required for BullMQ
});

export const defaultJobOptions = {
  attempts: 3,
  backoff: {
    type: 'exponential',
    delay: 1000,
  },
  removeOnComplete: 100,
  removeOnFail: 1000,
};
```

## Queue Structure

```typescript
// src/jobs/queues.ts

export const contentQueue = new Queue('content', {
  connection,
  defaultJobOptions,
});

export const mediaQueue = new Queue('media', {
  connection,
  defaultJobOptions: {
    ...defaultJobOptions,
    attempts: 5, // More retries for external downloads
  },
});

export const webhookQueue = new Queue('webhooks', {
  connection,
  defaultJobOptions: {
    ...defaultJobOptions,
    attempts: 5,
    backoff: {
      type: 'exponential',
      delay: 1000, // 1s, 2s, 4s, 8s, 16s
    },
  },
});

export const searchQueue = new Queue('search', {
  connection,
  defaultJobOptions,
});
```

## Job Definitions

### Content Create Job

```typescript
// src/jobs/content/content.types.ts

interface ContentCreateJob {
  type: 'page' | 'post' | 'collection_item';
  organizationId: string;
  data: {
    slug?: string;
    pageType?: string;
    collectionKey?: string;
    status: 'draft' | 'published';
    fields: Record<string, unknown>;
    locale?: string;
  };
  requestId: string; // For tracing
}
```

### Content Worker

```typescript
// src/jobs/content/content.worker.ts

import { Worker, Job } from 'bullmq';

const contentWorker = new Worker('content', async (job: Job) => {
  const { type, organizationId, data, requestId } = job.data;

  logger.info(`Processing ${type} creation`, { requestId, jobId: job.id });

  try {
    switch (type) {
      case 'page':
        await processPageCreate(organizationId, data);
        break;
      case 'post':
        await processPostCreate(organizationId, data);
        break;
      case 'collection_item':
        await processCollectionCreate(organizationId, data);
        break;
    }
  } catch (error) {
    logger.error(`Failed to process ${type} creation`, {
      requestId,
      error: error.message,
    });
    throw error; // Trigger retry
  }
}, { connection });

async function processPageCreate(
  orgId: string,
  data: PageCreateData
): Promise<void> {
  // 1. Validate against page type schema
  const pageType = await prisma.pageType.findUnique({
    where: { slug_organizationId: { slug: data.pageType, organizationId: orgId } },
  });

  if (!pageType) {
    throw new ValidationError('Page type not found');
  }

  validateFieldsAgainstSchema(data.fields, pageType.schema);

  // 2. Process media fields (queue sub-jobs if needed)
  const processedFields = await processMediaFields(orgId, data.fields, pageType.schema);

  // 3. Create page and version
  const page = await prisma.page.create({
    data: {
      slug: data.slug,
      pageTypeId: pageType.id,
      organizationId: orgId,
      status: data.status === 'published' ? 'PUBLISHED' : 'DRAFT',
      publishedAt: data.status === 'published' ? new Date() : null,
      versions: {
        create: {
          locale: data.locale || 'en',
          title: processedFields.title as string,
          fields: processedFields,
          isDraft: data.status !== 'published',
        },
      },
    },
  });

  // 4. Queue webhook notifications
  if (data.status === 'published') {
    await webhookQueue.add('deliver', {
      organizationId: orgId,
      event: 'page.published',
      data: { slug: page.slug, pageType: data.pageType },
    });
  }

  // 5. Update search index
  await searchQueue.add('index', {
    type: 'page',
    id: page.id,
    action: 'create',
  });

  logger.info('Page created successfully', { pageId: page.id });
}
```

### Media Processing Job

```typescript
// src/jobs/media/media.worker.ts

const mediaWorker = new Worker('media', async (job: Job) => {
  const { url, organizationId, targetField, contentType, contentId } = job.data;

  // Download from external URL
  const response = await fetch(url, {
    signal: AbortSignal.timeout(30000),
  });

  if (!response.ok) {
    throw new Error(`Failed to download: ${response.status}`);
  }

  const buffer = await response.arrayBuffer();

  // Upload to Cloudinary
  const result = await cloudinary.uploader.upload(
    `data:${response.headers.get('content-type')};base64,${Buffer.from(buffer).toString('base64')}`,
    {
      folder: `cms/${organizationId}`,
      resource_type: 'auto',
    }
  );

  // Save media record
  const media = await prisma.media.create({
    data: {
      organizationId,
      filename: extractFilename(url),
      mimeType: result.format,
      size: result.bytes,
      url: result.secure_url,
      publicId: result.public_id,
      width: result.width,
      height: result.height,
    },
  });

  // Update the content field with new URL
  await updateContentField(contentType, contentId, targetField, result.secure_url);

  return { mediaId: media.id, url: result.secure_url };
}, { connection });
```

### Search Indexing Job

```typescript
// src/jobs/search/search.worker.ts

const searchWorker = new Worker('search', async (job: Job) => {
  const { type, id, action } = job.data;

  switch (action) {
    case 'create':
    case 'update':
      await updateSearchIndex(type, id);
      break;
    case 'delete':
      await removeFromSearchIndex(type, id);
      break;
  }
}, { connection });

async function updateSearchIndex(type: string, id: string): Promise<void> {
  // PostgreSQL full-text search is handled by triggers,
  // but we can update additional search metadata here

  if (type === 'post') {
    const post = await prisma.post.findUnique({
      where: { id },
      include: {
        versions: { where: { isDraft: false } },
        categories: { include: { category: true } },
        tags: { include: { tag: true } },
      },
    });

    // Update search vectors if using additional search service
  }
}
```

## API Integration

### Async Response Pattern

```typescript
// src/modules/pages/pages.controller.ts

export async function createPage(
  request: FastifyRequest,
  reply: FastifyReply
): Promise<void> {
  const { body } = request;
  const orgId = request.organization.id;

  // Validate request structure
  const validated = createPageSchema.parse(body);

  // Generate request ID for tracing
  const requestId = request.id;

  // Queue the job
  await contentQueue.add('create', {
    type: 'page',
    organizationId: orgId,
    data: validated,
    requestId,
  });

  // Return 202 Accepted
  reply.status(202).send({
    status: 'accepted',
    message: 'Page creation queued for processing',
    request_id: requestId,
  });
}
```

## Worker Deployment

### Separate Process

```typescript
// src/worker.ts - Run separately from API

import { contentWorker } from './jobs/content/content.worker';
import { mediaWorker } from './jobs/media/media.worker';
import { webhookWorker } from './jobs/webhooks/webhook.worker';
import { searchWorker } from './jobs/search/search.worker';

console.log('Workers started');

// Graceful shutdown
process.on('SIGTERM', async () => {
  await contentWorker.close();
  await mediaWorker.close();
  await webhookWorker.close();
  await searchWorker.close();
  process.exit(0);
});
```

### Package.json Scripts

```json
{
  "scripts": {
    "dev": "tsx watch src/index.ts",
    "dev:worker": "tsx watch src/worker.ts",
    "start": "node dist/index.js",
    "start:worker": "node dist/worker.js"
  }
}
```

### Docker Compose

```yaml
services:
  api:
    build: .
    command: pnpm start
    ports:
      - "3000:3000"
    depends_on:
      - postgres
      - redis

  worker:
    build: .
    command: pnpm start:worker
    depends_on:
      - postgres
      - redis
    deploy:
      replicas: 2  # Scale workers independently

  redis:
    image: redis:7-alpine
    volumes:
      - redis_data:/data

  postgres:
    image: postgres:15-alpine
    volumes:
      - postgres_data:/var/lib/postgresql/data
```

## Monitoring

### BullMQ Dashboard

Use Bull Board for monitoring:

```typescript
// src/plugins/bullboard.ts
import { createBullBoard } from '@bull-board/api';
import { BullMQAdapter } from '@bull-board/api/bullMQAdapter';
import { FastifyAdapter } from '@bull-board/fastify';

const serverAdapter = new FastifyAdapter();

createBullBoard({
  queues: [
    new BullMQAdapter(contentQueue),
    new BullMQAdapter(mediaQueue),
    new BullMQAdapter(webhookQueue),
    new BullMQAdapter(searchQueue),
  ],
  serverAdapter,
});

// Mount at /admin/queues
fastify.register(serverAdapter.registerPlugin(), {
  basePath: '/admin/queues',
  prefix: '/admin/queues',
});
```

### Metrics

Track job metrics:

```typescript
// Job completion rate
// Average processing time
// Queue depth
// Failed job count
// Retry rate
```

## Error Handling

### Retry Strategy

```typescript
// Exponential backoff: 1s, 2s, 4s, 8s, 16s
backoff: {
  type: 'exponential',
  delay: 1000,
}

// Or fixed intervals
backoff: {
  type: 'fixed',
  delay: 5000,
}
```

### Dead Letter Queue

Jobs that fail all retries:

```typescript
contentQueue.on('failed', async (job, err) => {
  if (job.attemptsMade >= job.opts.attempts) {
    // Move to dead letter queue
    await deadLetterQueue.add('failed-content', {
      originalJob: job.data,
      error: err.message,
      failedAt: new Date(),
    });

    // Alert operations team
    await alertService.notify('Job permanently failed', {
      queue: 'content',
      jobId: job.id,
      error: err.message,
    });
  }
});
```

## Deliverables

1. Queue configuration (BullMQ + Redis)
2. Content processing worker
3. Media processing worker
4. Webhook delivery worker
5. Search indexing worker
6. Worker process entry point
7. Bull Board monitoring
8. Docker Compose worker service
9. Dead letter queue handling
10. Test suite for workers

## Acceptance Criteria

- [ ] Write operations return 202 immediately
- [ ] Jobs process within seconds
- [ ] Failed jobs retry with backoff
- [ ] Media URLs downloaded and uploaded
- [ ] Webhooks triggered after processing
- [ ] Search index updated after changes
- [ ] Workers scale independently
- [ ] Queue dashboard accessible
- [ ] Dead letter queue captures failures
- [ ] Graceful shutdown works
