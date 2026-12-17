import type { FastifyPluginAsync, FastifyRequest, FastifyReply } from 'fastify';
import { getMonitoringService } from './monitoring.service.js';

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
    const health = await monitoringService.getReadiness();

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
      description: 'Exposes Prometheus-format metrics for scraping.',
      response: {
        200: {
          type: 'string',
          description: 'Prometheus text format metrics',
        },
      },
    },
  }, async (_request: FastifyRequest, reply: FastifyReply) => {
    const metrics = await monitoringService.getMetrics();
    reply.header('Content-Type', monitoringService.getMetricsContentType());
    return metrics;
  });
};

/**
 * Fastify plugin for request metrics tracking
 */
export const metricsPlugin: FastifyPluginAsync = async (fastify) => {
  const monitoringService = getMonitoringService();

  // Track active connections
  fastify.addHook('onRequest', async () => {
    monitoringService.incrementActiveConnections();
  });

  fastify.addHook('onResponse', async (request, reply) => {
    monitoringService.decrementActiveConnections();

    // Calculate duration
    const duration = reply.elapsedTime / 1000; // Convert to seconds
    const route = request.routeOptions?.url || request.url;

    // Record metrics
    monitoringService.recordHttpRequest(
      request.method,
      route,
      reply.statusCode,
      duration
    );
  });
};
