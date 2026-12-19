/**
 * Every route the app registers, with the hooks that run before its handler (spec 051). The route inventory
 * test reads this to prove each route authenticates or is public on purpose.
 *
 * Routes are kept by reference: plugins registered later (and a plugin's own `onRoute` hook) add hooks to the
 * same options object, so what is read after `ready()` is what actually runs.
 */
import fp from 'fastify-plugin';
import type { FastifyInstance, RouteOptions } from 'fastify';
import { authKind } from './auth-mark.js';

declare module 'fastify' {
  interface FastifyInstance {
    routeInventory: RouteOptions[];
  }
}

const list = <T>(v: T | T[] | undefined | null): T[] => (v == null ? [] : Array.isArray(v) ? v : [v]);

/** How a route authenticates: the kinds of every marked hook that runs before its handler. Empty = open. */
export function routeGuards(route: RouteOptions): string[] {
  return [...list(route.onRequest), ...list(route.preValidation), ...list(route.preHandler)].map(authKind).filter((k): k is string => !!k);
}

export const routeInventoryPlugin = fp(async (fastify: FastifyInstance) => {
  const routes: RouteOptions[] = [];
  fastify.decorate('routeInventory', routes);
  fastify.addHook('onRoute', (route) => {
    routes.push(route);
  });
});

/**
 * Guard every route of a plugin. Use this instead of `addHook('preHandler', …)` in a plugin whose routes all need
 * the same check: the guard lands on each route's own options, where the inventory can see it.
 */
export function guardRoutes(fastify: FastifyInstance, guard: NonNullable<RouteOptions['preHandler']>): void {
  fastify.addHook('onRoute', (route) => {
    route.preHandler = [...list(guard), ...list(route.preHandler)] as NonNullable<RouteOptions['preHandler']>;
  });
}
