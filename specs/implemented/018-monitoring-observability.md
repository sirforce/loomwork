# 018 - Monitoring & Observability

## Dependencies
- 001-project-setup-architecture
- 011-async-job-processing

## Overview

Implement comprehensive monitoring and observability for both the CMS API and Admin UI. This includes health checks, metrics collection, structured logging, distributed tracing, and alerting integration.

## Health Checks

### CMS API Health Endpoints

#### Basic Health Check

```
GET /health
```

Fast check for load balancer probes (no dependencies checked).

**Response:**
```json
{
  "status": "ok",
  "timestamp": "2024-01-15T10:30:00Z"
}
```

#### Detailed Health Check

```
GET /health/ready
```

Checks all dependencies, suitable for readiness probes.

**Response:**
```json
{
  "status": "healthy",
  "timestamp": "2024-01-15T10:30:00Z",
  "version": "1.2.3",
  "uptime_seconds": 86400,
  "checks": {
    "database": {
      "status": "healthy",
      "latency_ms": 5
    },
    "redis": {
      "status": "healthy",
      "latency_ms": 2
    },
    "cloudinary": {
      "status": "healthy",
      "latency_ms": 150
    }
  }
}
```

**Unhealthy Response (503):**
```json
{
  "status": "unhealthy",
  "timestamp": "2024-01-15T10:30:00Z",
  "version": "1.2.3",
  "uptime_seconds": 86400,
  "checks": {
    "database": {
      "status": "unhealthy",
      "error": "Connection timeout",
      "latency_ms": 5000
    },
    "redis": {
      "status": "healthy",
      "latency_ms": 2
    },
    "cloudinary": {
      "status": "healthy",
      "latency_ms": 150
    }
  }
}
```

### Implementation

```typescript
// src/routes/health.ts

import { FastifyInstance } from 'fastify';
import { prisma } from '../lib/db';
import { redis } from '../lib/redis';
import { cloudinary } from '../lib/cloudinary';

export async function healthRoutes(fastify: FastifyInstance) {
  // Basic liveness check
  fastify.get('/health', async () => {
    return {
      status: 'ok',
      timestamp: new Date().toISOString(),
    };
  });

  // Detailed readiness check
  fastify.get('/health/ready', async (request, reply) => {
    const checks: Record<string, HealthCheck> = {};
    let isHealthy = true;

    // Database check
    checks.database = await checkDatabase();
    if (checks.database.status !== 'healthy') isHealthy = false;

    // Redis check
    checks.redis = await checkRedis();
    if (checks.redis.status !== 'healthy') isHealthy = false;

    // Cloudinary check (optional, degraded if unavailable)
    checks.cloudinary = await checkCloudinary();

    const response = {
      status: isHealthy ? 'healthy' : 'unhealthy',
      timestamp: new Date().toISOString(),
      version: process.env.APP_VERSION || '0.0.0',
      uptime_seconds: Math.floor(process.uptime()),
      checks,
    };

    return reply.status(isHealthy ? 200 : 503).send(response);
  });
}

async function checkDatabase(): Promise<HealthCheck> {
  const start = Date.now();
  try {
    await prisma.$queryRaw`SELECT 1`;
    return {
      status: 'healthy',
      latency_ms: Date.now() - start,
    };
  } catch (error) {
    return {
      status: 'unhealthy',
      error: error.message,
      latency_ms: Date.now() - start,
    };
  }
}

async function checkRedis(): Promise<HealthCheck> {
  const start = Date.now();
  try {
    await redis.ping();
    return {
      status: 'healthy',
      latency_ms: Date.now() - start,
    };
  } catch (error) {
    return {
      status: 'unhealthy',
      error: error.message,
      latency_ms: Date.now() - start,
    };
  }
}

async function checkCloudinary(): Promise<HealthCheck> {
  const start = Date.now();
  try {
    await cloudinary.api.ping();
    return {
      status: 'healthy',
      latency_ms: Date.now() - start,
    };
  } catch (error) {
    return {
      status: 'degraded',
      error: error.message,
      latency_ms: Date.now() - start,
    };
  }
}
```

## Metrics

### Prometheus Metrics Endpoint

```
GET /metrics
```

Exposes Prometheus-format metrics for scraping.

### Core Metrics

#### HTTP Metrics

```typescript
// Request duration histogram
http_request_duration_seconds{method, route, status_code}

// Request counter
http_requests_total{method, route, status_code}

// Active connections gauge
http_active_connections
```

#### Database Metrics

```typescript
// Query duration histogram
db_query_duration_seconds{operation, table}

// Connection pool gauge
db_pool_connections{state}  // state: active, idle, waiting

// Query counter
db_queries_total{operation, table, status}
```

#### Redis Metrics

```typescript
// Command duration histogram
redis_command_duration_seconds{command}

// Connection gauge
redis_connections{state}
```

#### Job Queue Metrics

```typescript
// Jobs processed counter
bullmq_jobs_processed_total{queue, status}  // status: completed, failed

// Job duration histogram
bullmq_job_duration_seconds{queue, job_name}

// Queue depth gauge
bullmq_queue_depth{queue, status}  // status: waiting, active, delayed

// Worker count gauge
bullmq_workers_active{queue}
```

#### Business Metrics

```typescript
// Content operations counter
cms_content_operations_total{operation, content_type, environment}

// API token usage counter
cms_api_requests_total{tenant_id, token_type, endpoint}

// Webhook delivery counter
cms_webhook_deliveries_total{status}  // status: success, failed, retrying
```

### Implementation

```typescript
// src/lib/metrics.ts

import { Registry, Counter, Histogram, Gauge } from 'prom-client';

export const registry = new Registry();

// HTTP metrics
export const httpRequestDuration = new Histogram({
  name: 'http_request_duration_seconds',
  help: 'HTTP request duration in seconds',
  labelNames: ['method', 'route', 'status_code'],
  buckets: [0.01, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10],
  registers: [registry],
});

export const httpRequestsTotal = new Counter({
  name: 'http_requests_total',
  help: 'Total number of HTTP requests',
  labelNames: ['method', 'route', 'status_code'],
  registers: [registry],
});

// Database metrics
export const dbQueryDuration = new Histogram({
  name: 'db_query_duration_seconds',
  help: 'Database query duration in seconds',
  labelNames: ['operation', 'table'],
  buckets: [0.001, 0.005, 0.01, 0.05, 0.1, 0.5, 1],
  registers: [registry],
});

export const dbPoolConnections = new Gauge({
  name: 'db_pool_connections',
  help: 'Database connection pool status',
  labelNames: ['state'],
  registers: [registry],
});

// Job queue metrics
export const jobsProcessed = new Counter({
  name: 'bullmq_jobs_processed_total',
  help: 'Total number of jobs processed',
  labelNames: ['queue', 'status'],
  registers: [registry],
});

export const queueDepth = new Gauge({
  name: 'bullmq_queue_depth',
  help: 'Number of jobs in queue',
  labelNames: ['queue', 'status'],
  registers: [registry],
});

// Business metrics
export const contentOperations = new Counter({
  name: 'cms_content_operations_total',
  help: 'Content operations counter',
  labelNames: ['operation', 'content_type', 'environment'],
  registers: [registry],
});

export const apiRequests = new Counter({
  name: 'cms_api_requests_total',
  help: 'API requests by tenant and token type',
  labelNames: ['tenant_id', 'token_type', 'endpoint'],
  registers: [registry],
});
```

### Fastify Metrics Plugin

```typescript
// src/plugins/metrics.ts

import { FastifyPluginAsync } from 'fastify';
import { httpRequestDuration, httpRequestsTotal, registry } from '../lib/metrics';

export const metricsPlugin: FastifyPluginAsync = async (fastify) => {
  // Request timing hook
  fastify.addHook('onRequest', async (request) => {
    request.startTime = process.hrtime.bigint();
  });

  fastify.addHook('onResponse', async (request, reply) => {
    const duration = Number(process.hrtime.bigint() - request.startTime) / 1e9;
    const route = request.routeOptions?.url || 'unknown';

    httpRequestDuration
      .labels(request.method, route, reply.statusCode.toString())
      .observe(duration);

    httpRequestsTotal
      .labels(request.method, route, reply.statusCode.toString())
      .inc();
  });

  // Metrics endpoint
  fastify.get('/metrics', async (request, reply) => {
    reply.header('Content-Type', registry.contentType);
    return registry.metrics();
  });
};
```

## Structured Logging

### Log Format

All logs are JSON-formatted for easy parsing:

```json
{
  "level": "info",
  "timestamp": "2024-01-15T10:30:00.123Z",
  "message": "Request completed",
  "request_id": "req_abc123",
  "method": "GET",
  "path": "/v2/pages/",
  "status_code": 200,
  "duration_ms": 45,
  "tenant_id": "tenant_xyz",
  "environment_id": "env_prod",
  "user_agent": "cms-client-js/1.0.0"
}
```

### Log Levels

| Level | Usage |
|-------|-------|
| error | Exceptions, failed operations |
| warn | Deprecated usage, recoverable errors |
| info | Request completion, significant events |
| debug | Detailed debugging information |
| trace | Very detailed debugging (development only) |

### Implementation

```typescript
// src/lib/logger.ts

import pino from 'pino';

export const logger = pino({
  level: process.env.LOG_LEVEL || 'info',
  formatters: {
    level: (label) => ({ level: label }),
  },
  timestamp: pino.stdTimeFunctions.isoTime,
  redact: {
    paths: ['req.headers.authorization', 'password', 'api_key', 'token'],
    censor: '[REDACTED]',
  },
});

// Request logger with context
export function createRequestLogger(requestId: string) {
  return logger.child({ request_id: requestId });
}
```

### Request Logging

```typescript
// src/plugins/request-logger.ts

import { FastifyPluginAsync } from 'fastify';
import { createRequestLogger } from '../lib/logger';
import { nanoid } from 'nanoid';

export const requestLoggerPlugin: FastifyPluginAsync = async (fastify) => {
  fastify.addHook('onRequest', async (request) => {
    request.id = request.headers['x-request-id'] || nanoid();
    request.log = createRequestLogger(request.id);

    request.log.info({
      message: 'Request started',
      method: request.method,
      path: request.url,
      user_agent: request.headers['user-agent'],
    });
  });

  fastify.addHook('onResponse', async (request, reply) => {
    const duration = reply.elapsedTime;

    request.log.info({
      message: 'Request completed',
      method: request.method,
      path: request.url,
      status_code: reply.statusCode,
      duration_ms: Math.round(duration),
      tenant_id: request.tenant?.id,
      environment_id: request.environment?.id,
    });
  });

  fastify.addHook('onError', async (request, reply, error) => {
    request.log.error({
      message: 'Request failed',
      error: error.message,
      stack: error.stack,
      method: request.method,
      path: request.url,
    });
  });
};
```

## Distributed Tracing

### OpenTelemetry Integration

```typescript
// src/lib/tracing.ts

import { NodeSDK } from '@opentelemetry/sdk-node';
import { getNodeAutoInstrumentations } from '@opentelemetry/auto-instrumentations-node';
import { OTLPTraceExporter } from '@opentelemetry/exporter-trace-otlp-http';
import { Resource } from '@opentelemetry/resources';
import { SEMRESATTRS_SERVICE_NAME } from '@opentelemetry/semantic-conventions';

export function initTracing() {
  const sdk = new NodeSDK({
    resource: new Resource({
      [SEMRESATTRS_SERVICE_NAME]: 'cms-api',
    }),
    traceExporter: new OTLPTraceExporter({
      url: process.env.OTEL_EXPORTER_OTLP_ENDPOINT || 'http://localhost:4318/v1/traces',
    }),
    instrumentations: [
      getNodeAutoInstrumentations({
        '@opentelemetry/instrumentation-fs': { enabled: false },
      }),
    ],
  });

  sdk.start();

  process.on('SIGTERM', () => {
    sdk.shutdown().then(() => process.exit(0));
  });
}
```

### Custom Spans

```typescript
// src/lib/tracing.ts

import { trace, SpanStatusCode } from '@opentelemetry/api';

const tracer = trace.getTracer('cms-api');

export async function withSpan<T>(
  name: string,
  fn: () => Promise<T>,
  attributes?: Record<string, string | number | boolean>
): Promise<T> {
  return tracer.startActiveSpan(name, async (span) => {
    try {
      if (attributes) {
        span.setAttributes(attributes);
      }
      const result = await fn();
      span.setStatus({ code: SpanStatusCode.OK });
      return result;
    } catch (error) {
      span.setStatus({
        code: SpanStatusCode.ERROR,
        message: error.message,
      });
      span.recordException(error);
      throw error;
    } finally {
      span.end();
    }
  });
}

// Usage
const page = await withSpan('getPage', () => prisma.page.findUnique({ where: { id } }), {
  'page.id': id,
  'page.type': pageType,
});
```

## Error Tracking

### Sentry Integration

```typescript
// src/lib/sentry.ts

import * as Sentry from '@sentry/node';

export function initSentry() {
  if (!process.env.SENTRY_DSN) return;

  Sentry.init({
    dsn: process.env.SENTRY_DSN,
    environment: process.env.NODE_ENV,
    release: process.env.APP_VERSION,
    tracesSampleRate: 0.1,
    integrations: [
      Sentry.prismaIntegration(),
    ],
  });
}

export function captureException(error: Error, context?: Record<string, any>) {
  Sentry.captureException(error, {
    extra: context,
  });
}

export function setUser(user: { id: string; email?: string }) {
  Sentry.setUser(user);
}

export function setTenant(tenant: { id: string; name: string }) {
  Sentry.setTag('tenant_id', tenant.id);
  Sentry.setTag('tenant_name', tenant.name);
}
```

### Error Handling Middleware

```typescript
// src/plugins/error-handler.ts

import { FastifyPluginAsync } from 'fastify';
import { captureException } from '../lib/sentry';
import { logger } from '../lib/logger';

export const errorHandlerPlugin: FastifyPluginAsync = async (fastify) => {
  fastify.setErrorHandler(async (error, request, reply) => {
    // Log error
    request.log.error({
      message: 'Unhandled error',
      error: error.message,
      stack: error.stack,
      code: error.code,
    });

    // Report to Sentry
    captureException(error, {
      request_id: request.id,
      method: request.method,
      path: request.url,
      tenant_id: request.tenant?.id,
    });

    // Determine status code
    const statusCode = error.statusCode || 500;

    // Don't expose internal errors
    const message = statusCode >= 500
      ? 'Internal server error'
      : error.message;

    return reply.status(statusCode).send({
      error: message,
      request_id: request.id,
    });
  });
};
```

## Alerting

### Alert Rules (Prometheus/Grafana)

```yaml
# alerts/cms-api.yaml

groups:
  - name: cms-api
    rules:
      # High error rate
      - alert: HighErrorRate
        expr: |
          sum(rate(http_requests_total{status_code=~"5.."}[5m]))
          / sum(rate(http_requests_total[5m])) > 0.05
        for: 5m
        labels:
          severity: critical
        annotations:
          summary: High error rate detected
          description: Error rate is {{ $value | humanizePercentage }}

      # Slow response time
      - alert: SlowResponseTime
        expr: |
          histogram_quantile(0.95, rate(http_request_duration_seconds_bucket[5m])) > 2
        for: 10m
        labels:
          severity: warning
        annotations:
          summary: Slow response times
          description: P95 response time is {{ $value | humanizeDuration }}

      # Database connection issues
      - alert: DatabaseUnhealthy
        expr: |
          up{job="cms-api"} == 1 and
          cms_health_check_status{check="database"} == 0
        for: 2m
        labels:
          severity: critical
        annotations:
          summary: Database health check failing

      # Queue backlog
      - alert: QueueBacklog
        expr: bullmq_queue_depth{status="waiting"} > 1000
        for: 15m
        labels:
          severity: warning
        annotations:
          summary: Job queue backlog
          description: Queue {{ $labels.queue }} has {{ $value }} waiting jobs

      # Job failures
      - alert: HighJobFailureRate
        expr: |
          sum(rate(bullmq_jobs_processed_total{status="failed"}[15m]))
          / sum(rate(bullmq_jobs_processed_total[15m])) > 0.1
        for: 15m
        labels:
          severity: warning
        annotations:
          summary: High job failure rate
          description: Job failure rate is {{ $value | humanizePercentage }}
```

### Health Check Dashboard

```
┌─────────────────────────────────────────────────────────────────┐
│ CMS Platform Health                          Last updated: now │
├─────────────────────────────────────────────────────────────────┤
│                                                                 │
│ Services                                                        │
│ ───────────────────────────────────────────────────────────────│
│ CMS API           ● Healthy    │ Admin UI        ● Healthy     │
│ PostgreSQL        ● Healthy    │ Redis           ● Healthy     │
│ Cloudinary        ● Healthy    │ Workers         ● Healthy     │
│                                                                 │
│ Metrics (last 1h)                                               │
│ ───────────────────────────────────────────────────────────────│
│                                                                 │
│ Request Rate          Error Rate           P95 Latency          │
│ ┌──────────────┐     ┌──────────────┐     ┌──────────────┐     │
│ │    /\  /\    │     │              │     │      __      │     │
│ │   /  \/  \   │     │ ___          │     │   __/  \     │     │
│ │__/        \__│     │/   \_________│     │__/      \____│     │
│ └──────────────┘     └──────────────┘     └──────────────┘     │
│ 150 req/s            0.1%                  45ms                 │
│                                                                 │
│ Job Queues                                                      │
│ ───────────────────────────────────────────────────────────────│
│ content-write    ████░░░░░░  42 waiting   │ 12 active          │
│ media-process    ██░░░░░░░░  8 waiting    │ 3 active           │
│ webhooks         ░░░░░░░░░░  0 waiting    │ 0 active           │
│                                                                 │
│ Recent Alerts                                                   │
│ ───────────────────────────────────────────────────────────────│
│ ⚠ 10:15 - Slow response time (resolved 10:22)                  │
│ ✓ No active alerts                                              │
└─────────────────────────────────────────────────────────────────┘
```

## Admin UI Monitoring

### Next.js Health Route

```typescript
// src/app/api/health/route.ts

import { NextResponse } from 'next/server';
import { prisma } from '@/lib/db';

export async function GET() {
  const checks: Record<string, any> = {};
  let isHealthy = true;

  // Database check
  try {
    const start = Date.now();
    await prisma.$queryRaw`SELECT 1`;
    checks.database = {
      status: 'healthy',
      latency_ms: Date.now() - start,
    };
  } catch (error) {
    checks.database = {
      status: 'unhealthy',
      error: error.message,
    };
    isHealthy = false;
  }

  // CMS API check
  try {
    const start = Date.now();
    const response = await fetch(`${process.env.CMS_API_URL}/health`);
    checks.cms_api = {
      status: response.ok ? 'healthy' : 'unhealthy',
      latency_ms: Date.now() - start,
    };
    if (!response.ok) isHealthy = false;
  } catch (error) {
    checks.cms_api = {
      status: 'unhealthy',
      error: error.message,
    };
    isHealthy = false;
  }

  return NextResponse.json(
    {
      status: isHealthy ? 'healthy' : 'unhealthy',
      timestamp: new Date().toISOString(),
      checks,
    },
    { status: isHealthy ? 200 : 503 }
  );
}
```

## Environment Variables

```bash
# Monitoring
LOG_LEVEL=info                              # debug, info, warn, error
OTEL_EXPORTER_OTLP_ENDPOINT=http://otel-collector:4318
SENTRY_DSN=https://xxx@sentry.io/xxx

# Metrics
METRICS_ENABLED=true
METRICS_PATH=/metrics

# Health checks
HEALTH_CHECK_TIMEOUT_MS=5000
```

## Deliverables

1. Health check endpoints (liveness + readiness)
2. Prometheus metrics endpoint
3. HTTP request metrics
4. Database metrics
5. Job queue metrics
6. Business metrics
7. Structured JSON logging
8. Request ID tracking
9. OpenTelemetry tracing integration
10. Sentry error tracking
11. Alert rule definitions
12. Admin UI health endpoint
13. Test suite

## Acceptance Criteria

- [ ] `/health` returns 200 within 10ms
- [ ] `/health/ready` checks all dependencies
- [ ] `/metrics` returns Prometheus format
- [ ] All requests have unique request IDs
- [ ] Request logs include duration and status
- [ ] Errors are reported to Sentry with context
- [ ] Traces propagate across services
- [ ] Alert rules trigger appropriately
- [ ] Dashboard shows real-time metrics
- [ ] Sensitive data is redacted from logs
- [ ] Workers report job metrics
- [ ] Queue depth is monitored
