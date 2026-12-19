/**
 * Asking an HTTP gate (spec 067): one signed POST inside the gate's timeout. No retry and no redirects: a gate
 * is in the path of a person's click, and its failure mode decides what a missing answer means.
 */
import { createHmac } from 'node:crypto';
import { outboundRequest, OutboundRequestError } from '../../shared/net/index.js';
import { checkWebhookDestination } from '../../shared/net/webhook-policy.js';
import { MAX_HOOK_RESULT_BYTES } from '../../shared/hooks/results.js';
import { HookTimeoutError, type HookContext, type HookPayload } from '../../shared/hooks/types.js';

export interface GateTarget {
  id: string;
  url: string;
  secret: string;
  timeoutMs: number;
}

/** `sha256=<HMAC-SHA256 of "<timestamp>.<body>">`: the webhook signature, so one verifier serves both */
export function signGateRequest(body: string, timestamp: number, secret: string): string {
  return `sha256=${createHmac('sha256', secret).update(`${timestamp}.${body}`).digest('hex')}`;
}

export function gateRequest(gate: Pick<GateTarget, 'id' | 'secret'>, payload: HookPayload, context: HookContext, now = Date.now()): { body: string; headers: Record<string, string> } {
  const body = JSON.stringify({ contract: context.contract, id: context.id, event: context.event, environment: context.environment, actor: context.actor, payload });
  const timestamp = Math.floor(now / 1000);
  return {
    body,
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      'User-Agent': 'Loomwork-Hook/1',
      'X-Loomwork-Event': context.event,
      'X-Loomwork-Hook': gate.id,
      'X-Loomwork-Delivery': context.id,
      'X-Loomwork-Timestamp': String(timestamp),
      'X-Loomwork-Signature': signGateRequest(body, timestamp, gate.secret),
    },
  };
}

export interface GateAnswer {
  status: number;
  /** The parsed JSON body */
  result: unknown;
}

/** Why a gate gave no usable answer. The text is ours: never the gate's body, never its address's query string. */
export class GateCallError extends Error {
  constructor(message: string, public readonly status?: number) {
    super(message);
    this.name = 'GateCallError';
  }
}

/**
 * Sends the request and returns the parsed JSON of a 2xx answer. Anything else throws: a timeout
 * (`HookTimeoutError`), a refused destination, a redirect, a status that is not 2xx, a body that is too large or
 * is not JSON.
 */
export async function askGate(gate: GateTarget, payload: HookPayload, context: HookContext): Promise<GateAnswer> {
  const { body, headers } = gateRequest(gate, payload, context);
  let response;
  try {
    checkWebhookDestination(gate.url);
    response = await outboundRequest(gate.url, { method: 'POST', headers, body, timeoutMs: gate.timeoutMs, maxResponseBytes: MAX_HOOK_RESULT_BYTES, maxRedirects: 0 });
  } catch (error) {
    if (error instanceof OutboundRequestError) {
      if (error.code === 'TIMEOUT') throw new HookTimeoutError(gate.timeoutMs);
      if (error.code === 'BLOCKED' || error.code === 'INVALID_URL') throw new GateCallError('Its address is not allowed');
      if (error.code === 'TOO_LARGE') throw new GateCallError('Its answer is larger than 64 KB');
    }
    throw new GateCallError('It could not be reached');
  }
  if (response.status >= 300 && response.status < 400) throw new GateCallError(`It answered with a redirect (${response.status}); redirects are not followed`, response.status);
  if (response.status < 200 || response.status >= 300) throw new GateCallError(`It answered ${response.status}`, response.status);
  let result: unknown;
  try {
    result = JSON.parse(response.body.toString('utf8'));
  } catch {
    throw new GateCallError('Its answer is not JSON', response.status);
  }
  return { status: response.status, result };
}
