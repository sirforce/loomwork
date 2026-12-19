import { AsyncLocalStorage } from 'node:async_hooks';
import type { FastifyRequest } from 'fastify';
import { requestActor, type Actor } from '../actor/index.js';

/**
 * Who is acting, for hooks that run deep inside a service. A request puts itself here once; the actor is worked
 * out when a hook asks, because most requests never reach one.
 */
const store = new AsyncLocalStorage<{ request?: FastifyRequest; actor?: Actor }>();

export function runWithHookRequest(request: FastifyRequest, next: () => void): void {
  store.run({ request }, next);
}

/** For work that has no request: a job, a test */
export function runWithHookActor<T>(actor: Actor, body: () => Promise<T>): Promise<T> {
  return store.run({ actor }, body);
}

export function currentHookActor(): Actor | null {
  const context = store.getStore();
  if (!context) return null;
  if (context.actor) return context.actor;
  if (!context.request) return null;
  try {
    return requestActor(context.request);
  } catch {
    // Named but not verified: the route itself refuses such a request before any write
    return null;
  }
}

/** The request this work belongs to, if any (spec 073 reads a visitor's verified claims from it) */
export function currentHookRequest(): FastifyRequest | null {
  return store.getStore()?.request ?? null;
}
