import fp from 'fastify-plugin';
import type { FastifyPluginAsync, FastifyRequest, FastifyReply } from 'fastify';
import { getConfig } from '../../config/index.js';
import { getMonitoringService } from './monitoring.service.js';
import { routePattern } from '../../shared/http/route-pattern.js';

/** Never return raw database or Redis error text to the public. */
function publicCheckError(error: string | undefined): string | undefined {
  if (!error) return undefined;
  return 'dependency check failed';
}

function publicizeHealth<T extends { checks?: { database?: { error?: string }; redis?: { error?: string } } }>(health: T): T {
  if (!health.checks) return health;
  const database = health.checks.database
    ? { ...health.checks.database, ...(health.checks.database.error && { error: publicCheckError(health.checks.database.error) }) }
    : health.checks.database;
  const redis = health.checks.redis
    ? { ...health.checks.redis, ...(health.checks.redis.error && { error: publicCheckError(health.checks.redis.error) }) }
    : health.checks.redis;
  return { ...health, checks: { ...health.checks, database, redis } };
}

export const monitoringRoutes: FastifyPluginAsync = async (fastify) => {
  const monitoringService = getMonitoringService();

  // Basic liveness check - fast, no dependencies
  fastify.get('/health', {
    schema: {
      tags: ['Health'],
      summary: 'Liveness check',
      description: 'Fast health check for load balancer probes. Does not check dependencies.',
      response: {
        200: {
          type: 'object',
          properties: {
            status: { type: 'string', enum: ['ok'] },
            timestamp: { type: 'string', format: 'date-time' },
          },
          required: ['status', 'timestamp'],
        },
      },
    },
  }, async () => {
    return monitoringService.getLiveness();
  });

  // Detailed readiness check - checks all dependencies
  fastify.get('/health/ready', {
    schema: {
      tags: ['Health'],
      summary: 'Readiness check',
      description: 'Detailed health check that verifies all dependencies. Suitable for readiness probes.',
      response: {
        200: {
          type: 'object',
          properties: {
            status: { type: 'string', enum: ['healthy', 'degraded'] },
            timestamp: { type: 'string', format: 'date-time' },
            version: { type: 'string' },
            uptime_seconds: { type: 'number' },
            checks: {
              type: 'object',
              properties: {
                database: {
                  type: 'object',
                  properties: {
                    status: { type: 'string', enum: ['healthy', 'unhealthy', 'degraded'] },
                    latency_ms: { type: 'number' },
                    error: { type: 'string' },
                  },
                  required: ['status', 'latency_ms'],
                },
                redis: {
                  type: 'object',
                  properties: {
                    status: { type: 'string', enum: ['healthy', 'unhealthy', 'degraded'] },
                    latency_ms: { type: 'number' },
                    error: { type: 'string' },
                  },
                  required: ['status', 'latency_ms'],
                },
              },
              required: ['database', 'redis'],
            },
          },
          required: ['status', 'timestamp', 'version', 'uptime_seconds', 'checks'],
        },
        503: {
          type: 'object',
          properties: {
            status: { type: 'string', enum: ['unhealthy'] },
            timestamp: { type: 'string', format: 'date-time' },
            version: { type: 'string' },
            uptime_seconds: { type: 'number' },
            checks: {
              type: 'object',
              properties: {
                database: {
                  type: 'object',
                  properties: {
                    status: { type: 'string', enum: ['healthy', 'unhealthy', 'degraded'] },
                    latency_ms: { type: 'number' },
                    error: { type: 'string' },
                  },
                  required: ['status', 'latency_ms'],
                },
                redis: {
                  type: 'object',
                  properties: {
                    status: { type: 'string', enum: ['healthy', 'unhealthy', 'degraded'] },
                    latency_ms: { type: 'number' },
                    error: { type: 'string' },
                  },
                  required: ['status', 'latency_ms'],
                },
              },
              required: ['database', 'redis'],
            },
          },
          required: ['status', 'timestamp', 'version', 'uptime_seconds', 'checks'],
        },
      },
    },
  }, async (_request: FastifyRequest, reply: FastifyReply) => {
    const health = publicizeHealth(await monitoringService.getReadiness());

    if (health.status === 'unhealthy') {
      return reply.status(503).send(health);
    }

    return health;
  });

  // Prometheus metrics endpoint
  fastify.get('/metrics', {
    schema: {
      tags: ['Health'],
      summary: 'Prometheus metrics',
      description:
        'Prometheus text format. When METRICS_TOKEN is set, requires Authorization: Bearer <token>. ' +
        'In production with no token, returns 404.',
      response: {
        200: {
          type: 'string',
          description: 'Prometheus text format metrics',
        },
      },
    },
  }, async (request: FastifyRequest, reply: FastifyReply) => {
    const config = getConfig();
    const token = config.metricsToken;

    if (!token) {
      if (config.isProduction) {
        return reply.status(404).send({ status: 404, code: 'NOT_FOUND', message: 'Not found' });
      }
      // Development / test: leave /metrics open so local scrapers keep working
    } else {
      const header = request.headers.authorization ?? '';
      const supplied = header.startsWith('Bearer ') ? header.slice(7) : '';
      if (!supplied || supplied !== token) {
        return reply.status(401).send({ status: 401, code: 'UNAUTHORIZED', message: 'Metrics token required' });
      }
    }

    const metrics = await monitoringService.getMetrics();
    reply.header('Content-Type', monitoringService.getMetricsContentType());
    return metrics;
  });
};

/**
 * Fastify plugin for request metrics tracking.
 * Wrapped with fastify-plugin so the hooks apply to every route, not only this encapsulation.
 */
export const metricsPlugin: FastifyPluginAsync = fp(async (fastify) => {
  const monitoringService = getMonitoringService();

  fastify.addHook('onRequest', async () => {
    monitoringService.incrementActiveConnections();
  });

  fastify.addHook('onResponse', async (request, reply) => {
    monitoringService.decrementActiveConnections();

    const duration = reply.elapsedTime / 1000; // Convert to seconds
    // Route pattern only: never the raw URL (query strings can contain auth_token).
    // Unmatched routes share one fixed label so cardinality stays bounded.
    const route = routePattern(request) || 'unmatched';

    monitoringService.recordHttpRequest(
      request.method,
      route,
      reply.statusCode,
      duration
    );
  });
});
