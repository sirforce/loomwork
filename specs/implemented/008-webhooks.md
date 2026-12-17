# 008 - Webhooks

## Dependencies
- 001-project-setup-architecture
- 002-database-schema
- 003-authentication
- 004-pages-api
- 005-collections-api
- 006-blog-posts-api

## Overview
Implement webhook delivery system for real-time notifications when content changes. Webhooks enable cache invalidation, CI/CD triggers, third-party integrations, and multi-channel publishing.

## Webhook Events

### Page Events
| Event | Trigger |
|-------|---------|
| `page.published` | Page published or republished |
| `page.draft` | Draft saved |
| `page.unpublished` | Published page unpublished |
| `page.deleted` | Page deleted |
| `page.all` | Any page activity |

### Blog Post Events
| Event | Trigger |
|-------|---------|
| `post.published` | Post published or republished |
| `post.draft` | Draft saved |
| `post.deleted` | Post deleted |
| `post.all` | Any post activity |

### Collection Item Events
| Event | Trigger |
|-------|---------|
| `collection_item.published` | Item published |
| `collection_item.draft` | Draft saved |
| `collection_item.unpublished` | Item unpublished |
| `collection_item.deleted` | Item deleted |
| `collection_item.all` | Any item activity |

### Media Events
| Event | Trigger |
|-------|---------|
| `media.video_uploaded` | Video processing complete |

## API Endpoints (Admin)

```
POST   /v2/admin/webhooks           Create webhook
GET    /v2/admin/webhooks           List webhooks
GET    /v2/admin/webhooks/:id       Get webhook details
PATCH  /v2/admin/webhooks/:id       Update webhook
DELETE /v2/admin/webhooks/:id       Delete webhook
GET    /v2/admin/webhooks/:id/deliveries  Get delivery history
POST   /v2/admin/webhooks/:id/test  Send test webhook
```

## Request/Response Schemas

### Create Webhook

**Request**: `POST /v2/admin/webhooks`

```json
{
  "name": "Production Cache Invalidation",
  "url": "https://example.com/webhooks/cms",
  "events": ["page.published", "page.deleted", "post.all"],
  "secret": "my-webhook-secret"
}
```

**Response**: `201 Created`
```json
{
  "data": {
    "id": "whk_abc123",
    "name": "Production Cache Invalidation",
    "url": "https://example.com/webhooks/cms",
    "events": ["page.published", "page.deleted", "post.all"],
    "is_active": true,
    "created_at": "2024-01-20T10:00:00Z"
  }
}
```

### List Webhooks

**Response**:
```json
{
  "data": [
    {
      "id": "whk_abc123",
      "name": "Production Cache Invalidation",
      "url": "https://example.com/webhooks/cms",
      "events": ["page.published", "page.deleted", "post.all"],
      "is_active": true,
      "last_delivery_at": "2024-01-20T15:30:00Z",
      "created_at": "2024-01-20T10:00:00Z"
    }
  ]
}
```

### Delivery History

**Request**: `GET /v2/admin/webhooks/whk_abc123/deliveries?page=1&page_size=20`

**Response**:
```json
{
  "meta": {
    "count": 150
  },
  "data": [
    {
      "id": "del_xyz789",
      "event": "page.published",
      "status_code": 200,
      "response_time_ms": 145,
      "attempts": 1,
      "delivered_at": "2024-01-20T15:30:00Z",
      "created_at": "2024-01-20T15:30:00Z"
    },
    {
      "id": "del_xyz788",
      "event": "post.published",
      "status_code": 500,
      "response_time_ms": 2500,
      "attempts": 3,
      "error": "Connection timeout",
      "delivered_at": null,
      "created_at": "2024-01-20T14:00:00Z"
    }
  ]
}
```

## Webhook Payload Format

All webhooks are delivered as HTTP POST with JSON body:

### Page Published
```json
{
  "event": "page.published",
  "timestamp": "2024-01-20T15:30:00Z",
  "data": {
    "slug": "about-us",
    "page_type": "landing-pages",
    "status": "published",
    "published_at": "2024-01-20T15:30:00Z",
    "updated_at": "2024-01-20T15:30:00Z",
    "locale": "en",
    "fields": {
      "title": "About Us",
      "hero_image": "https://cdn.example.com/about-hero.jpg"
    }
  }
}
```

### Post Published
```json
{
  "event": "post.published",
  "timestamp": "2024-01-20T15:30:00Z",
  "data": {
    "slug": "new-blog-post",
    "title": "New Blog Post",
    "status": "published",
    "published_at": "2024-01-20T15:30:00Z",
    "author": {
      "slug": "jane-smith",
      "name": "Jane Smith"
    },
    "categories": [
      { "slug": "news", "name": "News" }
    ],
    "tags": [
      { "slug": "announcement", "name": "Announcement" }
    ]
  }
}
```

### Collection Item Published
```json
{
  "event": "collection_item.published",
  "timestamp": "2024-01-20T15:30:00Z",
  "data": {
    "id": 123,
    "collection_key": "team-members",
    "status": "published",
    "published_at": "2024-01-20T15:30:00Z",
    "locale": "en",
    "fields": {
      "name": "Jane Smith",
      "role": "CEO"
    }
  }
}
```

## Webhook Security

### Signature Verification

Webhooks include HMAC-SHA256 signature for verification:

**Headers**:
```
X-CMS-Signature: sha256=a1b2c3d4e5f6...
X-CMS-Timestamp: 1705764600
X-CMS-Event: page.published
```

**Signature Generation**:
```typescript
const payload = JSON.stringify(body);
const timestamp = Math.floor(Date.now() / 1000);
const signedPayload = `${timestamp}.${payload}`;
const signature = crypto
  .createHmac('sha256', webhookSecret)
  .update(signedPayload)
  .digest('hex');
```

**Verification (receiver side)**:
```typescript
function verifyWebhook(req: Request, secret: string): boolean {
  const signature = req.headers['x-cms-signature'];
  const timestamp = req.headers['x-cms-timestamp'];
  const payload = JSON.stringify(req.body);

  const signedPayload = `${timestamp}.${payload}`;
  const expectedSignature = crypto
    .createHmac('sha256', secret)
    .update(signedPayload)
    .digest('hex');

  // Timing-safe comparison
  return crypto.timingSafeEqual(
    Buffer.from(`sha256=${expectedSignature}`),
    Buffer.from(signature)
  );
}
```

### Timestamp Validation
Reject webhooks older than 5 minutes to prevent replay attacks.

## Delivery System

### Queue Architecture
Use BullMQ (Redis-based) for reliable delivery:

```typescript
// src/jobs/webhooks/webhook.queue.ts
import { Queue, Worker } from 'bullmq';

const webhookQueue = new Queue('webhooks', {
  connection: redis,
  defaultJobOptions: {
    attempts: 5,
    backoff: {
      type: 'exponential',
      delay: 1000, // 1s, 2s, 4s, 8s, 16s
    },
    removeOnComplete: 1000,
    removeOnFail: 5000,
  },
});
```

### Delivery Worker
```typescript
// src/jobs/webhooks/webhook.worker.ts

const worker = new Worker('webhooks', async (job) => {
  const { webhookId, event, payload } = job.data;

  const webhook = await prisma.webhook.findUnique({
    where: { id: webhookId },
  });

  if (!webhook || !webhook.isActive) {
    return; // Skip inactive webhooks
  }

  const timestamp = Math.floor(Date.now() / 1000);
  const signature = generateSignature(payload, timestamp, webhook.secret);

  const startTime = Date.now();

  try {
    const response = await fetch(webhook.url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-CMS-Signature': `sha256=${signature}`,
        'X-CMS-Timestamp': timestamp.toString(),
        'X-CMS-Event': event,
        'User-Agent': 'CMS-Webhook/1.0',
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(30000), // 30s timeout
    });

    const responseTime = Date.now() - startTime;

    await prisma.webhookDelivery.create({
      data: {
        webhookId,
        event,
        payload,
        statusCode: response.status,
        attempts: job.attemptsMade + 1,
        deliveredAt: new Date(),
      },
    });

    // Treat 2xx as success
    if (response.status >= 200 && response.status < 300) {
      return;
    }

    // Retry on 5xx errors
    if (response.status >= 500) {
      throw new Error(`Server error: ${response.status}`);
    }

    // Don't retry on 4xx (client error)
  } catch (error) {
    await prisma.webhookDelivery.create({
      data: {
        webhookId,
        event,
        payload,
        attempts: job.attemptsMade + 1,
        response: error.message,
      },
    });

    throw error; // Trigger retry
  }
});
```

### Trigger Webhook

```typescript
// src/modules/webhooks/webhooks.service.ts

export async function triggerWebhooks(
  orgId: string,
  event: WebhookEvent,
  data: unknown
): Promise<void> {
  // Find all webhooks subscribed to this event
  const webhooks = await prisma.webhook.findMany({
    where: {
      organizationId: orgId,
      isActive: true,
      events: {
        hasSome: [event, `${event.split('.')[0]}.all`],
      },
    },
  });

  const payload = {
    event,
    timestamp: new Date().toISOString(),
    data,
  };

  // Queue delivery for each webhook
  for (const webhook of webhooks) {
    await webhookQueue.add('deliver', {
      webhookId: webhook.id,
      event,
      payload,
    });
  }
}
```

## Test Webhook

Send a test payload to verify endpoint:

**Request**: `POST /v2/admin/webhooks/whk_abc123/test`

```json
{
  "event": "page.published"
}
```

Sends a test payload with mock data to the webhook URL.

## Monitoring

### Delivery Metrics
- Success rate per webhook
- Average response time
- Failed deliveries count
- Retry distribution

### Alerting
- Webhook disabled after N consecutive failures
- Email notification on failure threshold

## Deliverables

1. Webhook CRUD routes (admin)
2. Webhook delivery queue (BullMQ)
3. Delivery worker with retry logic
4. Signature generation and verification
5. Webhook trigger integration in content services
6. Delivery history tracking
7. Test webhook endpoint
8. Test suite

## Acceptance Criteria

- [ ] Create webhook with event subscriptions
- [ ] List/update/delete webhooks
- [ ] Webhooks triggered on content changes
- [ ] Signature included in delivery headers
- [ ] Failed deliveries retried with exponential backoff
- [ ] Delivery history tracked
- [ ] 4xx errors not retried
- [ ] 5xx errors retried up to 5 times
- [ ] Test webhook sends mock payload
- [ ] `.all` events receive all category events
- [ ] Inactive webhooks not triggered
- [ ] Webhook disabled after excessive failures
