import { Registry, Counter, Histogram, Gauge, collectDefaultMetrics } from 'prom-client';
import { prisma } from '../../shared/database/client.js';
import { redis, connectRedis } from '../../shared/redis/client.js';
import { API_VERSION } from '../../config/constants.js';
import type {
  HealthCheck,
  HealthCheckResponse,
  HealthStatus,
  LivenessResponse,
} from './monitoring.types.js';

export class MonitoringService {
  private registry: Registry;
  private httpRequestDuration: Histogram<string>;
  private httpRequestsTotal: Counter<string>;
  private httpActiveConnections: Gauge<string>;
  private dbQueryDuration: Histogram<string>;
  private dbQueriesTotal: Counter<string>;
  private redisCommandDuration: Histogram<string>;
  private bullmqJobsProcessed: Counter<string>;
  private bullmqJobDuration: Histogram<string>;
  private bullmqQueueDepth: Gauge<string>;
  private cmsContentOperations: Counter<string>;
  private cmsApiRequests: Counter<string>;
  private cmsWebhookDeliveries: Counter<string>;
  private startTime: number;

  constructor() {
    this.registry = new Registry();
    this.startTime = Date.now();

    // Collect default Node.js metrics
    collectDefaultMetrics({ register: this.registry, prefix: 'cms_' });

    // HTTP metrics
    this.httpRequestDuration = new Histogram({
      name: 'http_request_duration_seconds',
      help: 'HTTP request duration in seconds',
      labelNames: ['method', 'route', 'status_code'],
      buckets: [0.01, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10],
      registers: [this.registry],
    });

    this.httpRequestsTotal = new Counter({
      name: 'http_requests_total',
      help: 'Total number of HTTP requests',
      labelNames: ['method', 'route', 'status_code'],
      registers: [this.registry],
    });

    this.httpActiveConnections = new Gauge({
      name: 'http_active_connections',
      help: 'Number of active HTTP connections',
      registers: [this.registry],
    });

    // Database metrics
    this.dbQueryDuration = new Histogram({
      name: 'db_query_duration_seconds',
      help: 'Database query duration in seconds',
      labelNames: ['operation', 'table'],
      buckets: [0.001, 0.005, 0.01, 0.05, 0.1, 0.5, 1],
      registers: [this.registry],
    });

    this.dbQueriesTotal = new Counter({
      name: 'db_queries_total',
      help: 'Total number of database queries',
      labelNames: ['operation', 'table', 'status'],
      registers: [this.registry],
    });

    // Registered so it is exposed on /metrics; nothing updates it yet.
    new Gauge({
      name: 'db_pool_connections',
      help: 'Database connection pool status',
      labelNames: ['state'],
      registers: [this.registry],
    });

    // Redis metrics
    this.redisCommandDuration = new Histogram({
      name: 'redis_command_duration_seconds',
      help: 'Redis command duration in seconds',
      labelNames: ['command'],
      buckets: [0.001, 0.005, 0.01, 0.05, 0.1, 0.5],
      registers: [this.registry],
    });

    // BullMQ metrics
    this.bullmqJobsProcessed = new Counter({
      name: 'bullmq_jobs_processed_total',
      help: 'Total number of jobs processed',
      labelNames: ['queue', 'status'],
      registers: [this.registry],
    });

    this.bullmqJobDuration = new Histogram({
      name: 'bullmq_job_duration_seconds',
      help: 'Job processing duration in seconds',
      labelNames: ['queue', 'job_name'],
      buckets: [0.1, 0.5, 1, 5, 10, 30, 60],
      registers: [this.registry],
    });

    this.bullmqQueueDepth = new Gauge({
      name: 'bullmq_queue_depth',
      help: 'Number of jobs in queue',
      labelNames: ['queue', 'status'],
      registers: [this.registry],
    });

    // Business metrics
    this.cmsContentOperations = new Counter({
      name: 'cms_content_operations_total',
      help: 'Content operations counter',
      labelNames: ['operation', 'content_type', 'environment'],
      registers: [this.registry],
    });

    this.cmsApiRequests = new Counter({
      name: 'cms_api_requests_total',
      help: 'API requests by tenant and token type',
      labelNames: ['tenant_id', 'token_type', 'endpoint'],
      registers: [this.registry],
    });

    this.cmsWebhookDeliveries = new Counter({
      name: 'cms_webhook_deliveries_total',
      help: 'Webhook deliveries counter',
      labelNames: ['status'],
      registers: [this.registry],
    });
  }

  /**
   * Basic liveness check - fast, no dependencies
   */
  getLiveness(): LivenessResponse {
    return {
      status: 'ok',
      timestamp: new Date().toISOString(),
    };
  }

  /**
   * Detailed readiness check - checks all dependencies
   */
  async getReadiness(): Promise<HealthCheckResponse> {
    const checks = {
      database: await this.checkDatabase(),
      redis: await this.checkRedis(),
    };

    const overallStatus = this.determineOverallStatus(checks);

    return {
      status: overallStatus,
      timestamp: new Date().toISOString(),
      version: API_VERSION,
      uptime_seconds: Math.floor((Date.now() - this.startTime) / 1000),
      checks,
    };
  }

  private async checkDatabase(): Promise<HealthCheck> {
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
        latency_ms: Date.now() - start,
        error: error instanceof Error ? error.message : 'Unknown error',
      };
    }
  }

  private async checkRedis(): Promise<HealthCheck> {
    const start = Date.now();
    try {
      // Ensure Redis is connected
      if (redis.status !== 'ready') {
        await connectRedis();
      }
      const result = await redis.ping();
      if (result !== 'PONG') {
        throw new Error('Unexpected ping response');
      }
      return {
        status: 'healthy',
        latency_ms: Date.now() - start,
      };
    } catch (error) {
      return {
        status: 'unhealthy',
        latency_ms: Date.now() - start,
        error: error instanceof Error ? error.message : 'Unknown error',
      };
    }
  }

  private determineOverallStatus(checks: Record<string, HealthCheck>): HealthStatus {
    const statuses = Object.values(checks).map((c) => c.status);

    if (statuses.every((s) => s === 'healthy')) {
      return 'healthy';
    }

    if (statuses.some((s) => s === 'unhealthy')) {
      // Database unhealthy = overall unhealthy
      if (checks.database?.status === 'unhealthy') {
        return 'unhealthy';
      }
      // Other services can be degraded
      return 'degraded';
    }

    return 'degraded';
  }

  /**
   * Get Prometheus metrics
   */
  async getMetrics(): Promise<string> {
    return this.registry.metrics();
  }

  /**
   * Get content type for metrics endpoint
   */
  getMetricsContentType(): string {
    return this.registry.contentType;
  }

  /**
   * Record HTTP request metrics
   */
  recordHttpRequest(
    method: string,
    route: string,
    statusCode: number,
    durationSeconds: number
  ): void {
    const labels = {
      method,
      route,
      status_code: statusCode.toString(),
    };

    this.httpRequestDuration.observe(labels, durationSeconds);
    this.httpRequestsTotal.inc(labels);
  }

  /**
   * Increment active connections
   */
  incrementActiveConnections(): void {
    this.httpActiveConnections.inc();
  }

  /**
   * Decrement active connections
   */
  decrementActiveConnections(): void {
    this.httpActiveConnections.dec();
  }

  /**
   * Record database query metrics
   */
  recordDbQuery(
    operation: string,
    table: string,
    durationSeconds: number,
    success: boolean
  ): void {
    this.dbQueryDuration.observe({ operation, table }, durationSeconds);
    this.dbQueriesTotal.inc({
      operation,
      table,
      status: success ? 'success' : 'error',
    });
  }

  /**
   * Record Redis command metrics
   */
  recordRedisCommand(command: string, durationSeconds: number): void {
    this.redisCommandDuration.observe({ command }, durationSeconds);
  }

  /**
   * Record job processed
   */
  recordJobProcessed(queue: string, status: 'completed' | 'failed'): void {
    this.bullmqJobsProcessed.inc({ queue, status });
  }

  /**
   * Record job duration
   */
  recordJobDuration(queue: string, jobName: string, durationSeconds: number): void {
    this.bullmqJobDuration.observe({ queue, job_name: jobName }, durationSeconds);
  }

  /**
   * Set queue depth
   */
  setQueueDepth(queue: string, status: string, depth: number): void {
    this.bullmqQueueDepth.set({ queue, status }, depth);
  }

  /**
   * Record content operation
   */
  recordContentOperation(
    operation: string,
    contentType: string,
    environment: string
  ): void {
    this.cmsContentOperations.inc({ operation, content_type: contentType, environment });
  }

  /**
   * Record API request
   */
  recordApiRequest(tenantId: string, tokenType: string, endpoint: string): void {
    this.cmsApiRequests.inc({ tenant_id: tenantId, token_type: tokenType, endpoint });
  }

  /**
   * Record webhook delivery
   */
  recordWebhookDelivery(status: 'success' | 'failed' | 'retrying'): void {
    this.cmsWebhookDeliveries.inc({ status });
  }
}

// Singleton instance
let monitoringService: MonitoringService | null = null;

export function getMonitoringService(): MonitoringService {
  if (!monitoringService) {
    monitoringService = new MonitoringService();
  }
  return monitoringService;
}
