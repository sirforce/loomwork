import { z } from 'zod';
import { HOOK_EVENTS, hookStage, isHookEvent, type HookEvent } from '../../shared/hooks/events.js';
import { DEFAULT_HOOK_TIMEOUT_MS, MAX_HOOK_TIMEOUT_MS } from '../../shared/hooks/module-host.js';

/** Events a gate can be set on: every `before_` event except the one a pipeline step calls by name */
export const GATE_EVENTS: readonly HookEvent[] = HOOK_EVENTS.filter((e) => hookStage(e) === 'before' && e !== 'forms:step:before_run');

const name = z.string().trim().min(1).max(100).regex(/^[^\u0000-\u001f\u007f]+$/, 'must not contain control characters');
const events = z
  .array(z.string().max(100))
  .min(1)
  .max(GATE_EVENTS.length)
  .superRefine((list, ctx) => {
    for (const event of list) {
      if (!isHookEvent(event)) ctx.addIssue({ code: 'custom', message: `"${event.slice(0, 60)}" is not an event` });
      else if (!GATE_EVENTS.includes(event)) ctx.addIssue({ code: 'custom', message: `${event} does not take a gate` });
    }
  })
  .transform((list) => [...new Set(list)] as HookEvent[]);
const url = z.string().trim().min(1).max(2048);
const timeout = z.number().int().min(100).max(MAX_HOOK_TIMEOUT_MS);
const priority = z.number().int().min(-100_000).max(100_000);

export const createGateSchema = z
  .object({
    name,
    /** Optional: a gate that only a form pipeline's `hook` step calls needs none */
    events: events.optional(),
    url,
    timeout_ms: timeout.default(DEFAULT_HOOK_TIMEOUT_MS),
    fail_mode: z.enum(['closed', 'open']).default('closed'),
    priority: priority.default(100),
    include_answers: z.boolean().default(false),
    is_active: z.boolean().default(true),
  })
  .strict();

export const updateGateSchema = z
  .object({
    name: name.optional(),
    events: z.union([events, z.array(z.string()).length(0)]).optional(),
    url: url.optional(),
    timeout_ms: timeout.optional(),
    fail_mode: z.enum(['closed', 'open']).optional(),
    priority: priority.optional(),
    include_answers: z.boolean().optional(),
    is_active: z.boolean().optional(),
  })
  .strict()
  .refine((v) => Object.keys(v).length > 0, 'Nothing to change');

export const testGateSchema = z.object({ event: z.string().max(100).optional() }).strict();

export interface GateResponse {
  id: string;
  name: string;
  events: string[];
  url: string;
  timeout_ms: number;
  fail_mode: 'closed' | 'open';
  priority: number;
  include_answers: boolean;
  is_active: boolean;
  created_at: string;
  updated_at: string;
  /** Only in the reply to a create or a rotate */
  secret?: string;
}
