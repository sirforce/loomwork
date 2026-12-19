import type { HookEvent, HookKind } from './events.js';

/** What every hook is told about where and by whom. Read-only; no keys, no addresses. */
export interface HookContext {
  contract: number;
  event: HookEvent;
  /** Unique per call */
  id: string;
  environment: { id: string | null; slug: string; name: string; tenant_id: string | null };
  actor: { type: 'admin_user' | 'api_key' | 'system' | 'visitor'; id?: string; role?: string };
}

export interface HookPayload {
  target: Record<string, unknown>;
  input?: Record<string, unknown>;
  [key: string]: unknown;
}

export type FailMode = 'closed' | 'open';

/** A hook the runner can call, whether it is a code module's or an HTTP gate */
export interface RunnableHook {
  name: string;
  kind: HookKind;
  source: 'module' | 'gate';
  /** A gate's id, for audit */
  id?: string;
  priority: number;
  timeoutMs: number;
  failMode: FailMode;
  call(payload: HookPayload, context: HookContext): Promise<unknown>;
}

export interface GateResult {
  allow: boolean;
  message?: string;
  patch?: Record<string, unknown>;
}

/** A hook did not answer in time */
export class HookTimeoutError extends Error {
  constructor(public readonly timeoutMs: number) {
    super(`No answer within ${timeoutMs} ms`);
    this.name = 'HookTimeoutError';
  }
}
