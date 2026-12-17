import type { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';

/**
 * Base controller interface
 */
export interface BaseController {
  fastify: FastifyInstance;
}

/**
 * Route handler function type
 */
export type RouteHandler<TQuery = unknown, TParams = unknown, TBody = unknown> = (
  request: FastifyRequest<{
    Querystring: TQuery;
    Params: TParams;
    Body: TBody;
  }>,
  reply: FastifyReply
) => Promise<unknown>;

/**
 * Service result type for operations that may fail
 */
export type ServiceResult<T> =
  | { success: true; data: T }
  | { success: false; error: string; code?: string | undefined };

/**
 * Helper to create a success result
 */
export function success<T>(data: T): ServiceResult<T> {
  return { success: true, data };
}

/**
 * Helper to create a failure result
 */
export function failure<T>(error: string, code?: string): ServiceResult<T> {
  return { success: false, error, code };
}

/**
 * Base repository interface for common CRUD operations
 */
export interface BaseRepository<T, CreateDTO, UpdateDTO> {
  findById(id: string): Promise<T | null>;
  findMany(options?: { skip?: number; take?: number }): Promise<T[]>;
  count(): Promise<number>;
  create(data: CreateDTO): Promise<T>;
  update(id: string, data: UpdateDTO): Promise<T | null>;
  delete(id: string): Promise<boolean>;
}
