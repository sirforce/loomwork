import type { FastifyInstance, FastifyError, FastifyRequest, FastifyReply } from 'fastify';
import { ZodError } from 'zod';
import { ApiError } from './api-error.js';
import { HTTP_STATUS, ERROR_CODES } from '../../config/constants.js';
import { getConfig } from '../../config/index.js';
import { wantsMasking } from '../privacy/plugin.js';
import { maskStaleError } from '../privacy/mask.js';

export function setupErrorHandler(fastify: FastifyInstance): void {
  fastify.setErrorHandler(
    async (error: FastifyError | Error, request: FastifyRequest, reply: FastifyReply) => {
      const config = getConfig();

      // Log error
      request.log.error(error);

      // Handle ApiError
      if (error instanceof ApiError) {
        // Who saved the newer version is a person's address: not for the demo visitor (spec 058)
        return reply.status(error.status).send(wantsMasking(request) ? maskStaleError(error.toJSON()) : error.toJSON());
      }

      // Handle Zod validation errors
      if (error instanceof ZodError) {
        const fieldErrors: Record<string, string[]> = {};
        for (const issue of error.issues) {
          const path = issue.path.join('.');
          if (!fieldErrors[path]) {
            fieldErrors[path] = [];
          }
          fieldErrors[path].push(issue.message);
        }

        return reply.status(HTTP_STATUS.UNPROCESSABLE_ENTITY).send({
          status: HTTP_STATUS.UNPROCESSABLE_ENTITY,
          code: ERROR_CODES.VALIDATION_ERROR,
          message: 'Validation failed',
          details: { errors: fieldErrors },
        });
      }

      // Handle Fastify validation errors
      if ('validation' in error && error.validation) {
        const fieldErrors: Record<string, string[]> = {};
        for (const issue of error.validation) {
          const path = issue.instancePath.replace(/^\//, '').replace(/\//g, '.') || 'body';
          if (!fieldErrors[path]) {
            fieldErrors[path] = [];
          }
          fieldErrors[path].push(issue.message ?? 'Invalid value');
        }

        return reply.status(HTTP_STATUS.BAD_REQUEST).send({
          status: HTTP_STATUS.BAD_REQUEST,
          code: ERROR_CODES.VALIDATION_ERROR,
          message: 'Validation failed',
          details: { errors: fieldErrors },
        });
      }

      // Request body over the route's limit: say so plainly
      if ('statusCode' in error && error.statusCode === 413) {
        return reply.status(413).send({
          status: 413,
          code: 'PAYLOAD_TOO_LARGE',
          message: 'The request body is too large for this endpoint.',
        });
      }

      // Handle unknown errors
      const statusCode = 'statusCode' in error ? (error.statusCode ?? HTTP_STATUS.INTERNAL_SERVER_ERROR) : HTTP_STATUS.INTERNAL_SERVER_ERROR;

      return reply.status(statusCode).send({
        status: statusCode,
        code: ERROR_CODES.INTERNAL_ERROR,
        message: config.isProduction ? 'An unexpected error occurred' : error.message,
        ...(config.isDevelopment && { stack: error.stack }),
      });
    }
  );

  // Handle not found routes
  fastify.setNotFoundHandler(async (_request, reply) => {
    return reply.status(HTTP_STATUS.NOT_FOUND).send({
      status: HTTP_STATUS.NOT_FOUND,
      code: ERROR_CODES.NOT_FOUND,
      message: 'Route not found',
    });
  });
}
