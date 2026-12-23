import { singleTypePath } from './shared/http/trailing-slash.js';
import { runWithHookRequest } from './shared/hooks/context.js';
import { BlockList, isIP } from 'node:net';
import { requestSerializer } from './shared/logging/redact.js';
import Fastify, { type FastifyInstance, type FastifyServerOptions } from 'fastify';
import './shared/types/fastify.js'; // Augment Fastify types
import cors from '@fastify/cors';
import helmet from '@fastify/helmet';

const DOCS_CSP = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: https:",
  "font-src 'self' data:",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "frame-ancestors 'self'",
].join('; ');
import jwt from '@fastify/jwt';
import rateLimit from '@fastify/rate-limit';
import { ApiError } from './shared/errors/api-error.js';
import sensible from '@fastify/sensible';
import { getConfig } from './config/index.js';
import { setupErrorHandler } from './shared/errors/index.js';
import { requestContextPlugin } from './shared/middleware/index.js';
import { auditPlugin } from './shared/audit/plugin.js';
import { privacyPlugin } from './shared/privacy/plugin.js';
import { visitorAccessPlugin } from './modules/visitor-access/plugin.js';
import { routeInventoryPlugin } from './shared/http/route-inventory.js';
import { registerModules } from './modules/index.js';
import { monitoringRoutes, metricsPlugin } from './modules/monitoring/index.js';
import swaggerPlugin from './shared/plugins/swagger.js';
import { mcpRoutes } from './modules/mcp/mcp.routes.js';
import { closeRateLimitRedis, rateLimitRedis, rateStoreKind } from './shared/rate-limit/store.js';

const PRIVATE_PEERS = new BlockList();
PRIVATE_PEERS.addSubnet('127.0.0.0', 8, 'ipv4');
PRIVATE_PEERS.addSubnet('10.0.0.0', 8, 'ipv4');
PRIVATE_PEERS.addSubnet('172.16.0.0', 12, 'ipv4');
PRIVATE_PEERS.addSubnet('192.168.0.0', 16, 'ipv4');
PRIVATE_PEERS.addSubnet('100.64.0.0', 10, 'ipv4');
PRIVATE_PEERS.addAddress('::1', 'ipv6');
PRIVATE_PEERS.addSubnet('fc00::', 7, 'ipv6');

/** Loopback, the private ranges and the shared (carrier-grade NAT) range platforms use for their own network. */
function isPrivatePeer(address: string): boolean {
  const ip = address.replace(/^::ffff:(?=\d+\.\d+\.\d+\.\d+$)/i, '');
  const family = isIP(ip);
  return family !== 0 && PRIVATE_PEERS.check(ip, family === 6 ? 'ipv6' : 'ipv4');
}

/**
 * TRUST_PROXY: a hop count ("2"), a comma-separated list of addresses/CIDRs, or "true" (trust every hop). Needed
 * behind a load balancer so rate limits and the audit log see real client IPs.
 *
 * - A hop count is honoured only when the nearest peer is a private address (the platform's gateway). Fastify 5
 *   ignores a bare count, because a client that connects directly could forge `X-Forwarded-For`; checking the peer
 *   closes that. When the nearest proxy reaches the API from a public address, list the proxy addresses instead.
 * - "true" is refused in production: with every hop trusted, a caller chooses its own address.
 */
export function trustProxySetting(
  value: string | undefined,
  nodeEnv: string | undefined = process.env.NODE_ENV
): boolean | string | ((address: string, hop: number) => boolean) | undefined {
  if (!value || value === 'false') return undefined;
  if (value === 'true') {
    if (nodeEnv === 'production') {
      throw new Error('TRUST_PROXY=true is not allowed in production. Set the number of proxies in front of the API (for example 2) or their addresses.');
    }
    return true;
  }
  if (/^\d+$/.test(value)) {
    const hops = parseInt(value, 10);
    if (hops === 0) return undefined;
    return (address, hop) => (hop === 0 ? isPrivatePeer(address) : hop < hops);
  }
  return value;
}

export interface BuildAppOptions {
  logger?: FastifyServerOptions['logger'];
}

export async function buildApp(options: BuildAppOptions = {}): Promise<FastifyInstance> {
  const config = getConfig();

  const baseLogger = options.logger ?? {
    level: config.logging.level,
    ...(config.isDevelopment && {
      transport: {
        target: 'pino-pretty',
        options: {
          colorize: true,
        },
      },
    }),
  };
  // Request URLs can carry ?auth_token=: never write tokens to the logs
  const logger =
    baseLogger && typeof baseLogger === 'object'
      ? { ...baseLogger, serializers: { ...(baseLogger as { serializers?: object }).serializers, req: requestSerializer } }
      : baseLogger;

  const trustProxy = trustProxySetting(process.env.TRUST_PROXY);
  const serverOptions = {
    logger: logger as FastifyServerOptions['logger'],
    ...(trustProxy !== undefined && { trustProxy }),
    requestIdHeader: 'x-request-id',
    requestIdLogLabel: 'requestId',
    rewriteUrl: (request) => singleTypePath(request.url ?? '/'),
  } as FastifyServerOptions;
  const fastify = Fastify(serverOptions);

  // A JSON content type with no body is accepted (the Admin UI's content proxy sends the header on every request,
  // DELETEs included). Fastify 5 refuses it by default. Everything else goes through Fastify's own parser, which
  // rejects malformed JSON and prototype-poisoning keys.
  const parseJson = fastify.getDefaultJsonParser('error', 'error');
  fastify.addContentTypeParser('application/json', { parseAs: 'string' }, (request, body, done) => {
    if (body === '') return done(null, undefined);
    // The default parser reports through `done`; nothing to await
    void parseJson(request, body as string, done);
  });

  // Set up error handling
  setupErrorHandler(fastify);

  // Register request context
  await fastify.register(requestContextPlugin);

  // Every route and its hooks, for the route inventory test (spec 051); registered before any route
  await fastify.register(routeInventoryPlugin);

  // Audit events for mutations, exports and denials (spec 056); registered before any route
  await fastify.register(auditPlugin);

  // Masked responses for the showcase's read-only visitor (spec 058); registered before any route
  await fastify.register(privacyPlugin);
  // Spec 073: responses that depended on a visitor's claims are never cached
  visitorAccessPlugin(fastify);

  // Register plugins
  await registerPlugins(fastify, config);

  // Register routes
  await registerRoutes(fastify);

  return fastify;
}

async function registerPlugins(
  fastify: FastifyInstance,
  config: ReturnType<typeof getConfig>
): Promise<void> {
  // CORS
  await fastify.register(cors, {
    origin: config.cors.origins,
    credentials: true,
  });

  // Spec 067: hooks that run inside a service can ask who is acting on this request
  fastify.addHook('onRequest', (request, _reply, done) => runWithHookRequest(request, done));

  // Security headers
  await fastify.register(helmet, {
    contentSecurityPolicy: config.isProduction,
  });

  // The API reference (Scalar) boots from an inline script and inline styles, which the strict
  // policy above blocks (blank page). Give /docs its own policy; everything else stays strict.
  fastify.addHook('onSend', async (request, reply) => {
    if (request.url === '/docs' || request.url.startsWith('/docs/')) {
      reply.header('content-security-policy', DOCS_CSP);
    }
  });

  // Rate limiting
  // Counted in Redis in production, so replicas share one count; if Redis is down the limiter lets requests
  // through (the per-visitor limits on forms and commerce fall back to memory on their own).
  const sharedLimits = rateStoreKind() === 'redis';
  if (sharedLimits) fastify.addHook('onClose', async () => closeRateLimitRedis());
  await fastify.register(rateLimit, {
    max: config.rateLimit.max,
    timeWindow: config.rateLimit.windowMs,
    ...(sharedLimits && { redis: rateLimitRedis(), nameSpace: 'lw:rl:', skipOnError: true }),
    // Thrown as an ApiError so the error handler answers 429 RATE_LIMITED (not 500)
    errorResponseBuilder: (_request, context) => ApiError.rateLimited(Math.ceil(context.ttl / 1000)),
  });

  // Sensible defaults (httpErrors, etc.)
  await fastify.register(sensible);

  // JWT authentication
  await fastify.register(jwt, {
    secret: config.jwt.secret,
  });

  // OpenAPI documentation with Scalar UI
  await fastify.register(swaggerPlugin);
}

async function registerRoutes(fastify: FastifyInstance): Promise<void> {
  // Register monitoring routes (health checks, metrics)
  await fastify.register(monitoringRoutes);

  // Register metrics plugin for request tracking
  await fastify.register(metricsPlugin);

  // Register API modules (v2 routes)
  await fastify.register(registerModules);

  // MCP server for AI agents at /mcp (spec 054), only when MCP_ENABLED=true
  await fastify.register(mcpRoutes);

  // Root redirect to docs
  fastify.get('/', {
    schema: { hide: true },
  }, async (_request, reply) => {
    return reply.redirect('/docs');
  });
}

export { Fastify };
