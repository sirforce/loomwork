import type { FastifyRequest } from 'fastify';
import fp from 'fastify-plugin';
import type { FastifyInstance } from 'fastify';

export interface RequestContext {
  requestId: string;
  tenantId?: string;
  environmentId?: string;
  userId?: string;
  apiKeyId?: string;
  startTime: number;
}

declare module 'fastify' {
  interface FastifyRequest {
    ctx: RequestContext;
  }
}

export const requestContextPlugin = fp(async (fastify: FastifyInstance) => {
  fastify.decorateRequest('ctx', null as unknown as RequestContext);

  fastify.addHook('onRequest', async (request: FastifyRequest) => {
    request.ctx = {
      requestId: request.id,
      startTime: Date.now(),
    };
  });
});
