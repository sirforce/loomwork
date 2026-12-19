/**
 * A mark on every function that authenticates a request (spec 051), so the route inventory test can tell which
 * routes are guarded. Workflow, bulk and preview-link routes once reached review with no authentication at all;
 * with this, a route without a marked check has to be put on the public list, with a reason, on purpose.
 */
export const AUTH_MARK = Symbol.for('loomwork.auth');

/** Mark a hook as one that authenticates. `kind` says how: `api-key`, `admin`, `jwt`, `provisioning`, ... */
export function markAuth<T extends (...args: never[]) => unknown>(handler: T, kind: string): T {
  Object.defineProperty(handler, AUTH_MARK, { value: kind, enumerable: false });
  return handler;
}

export function authKind(handler: unknown): string | undefined {
  return typeof handler === 'function' ? ((handler as unknown as Record<symbol, string | undefined>)[AUTH_MARK]) : undefined;
}
