/**
 * Website wrappers around the shared visitor-IP helpers (forms and any visitor-facing API call).
 * Prefer these over reading CF-Connecting-IP or left-most X-Forwarded-For directly.
 */
import {
  fromForwardedFor,
  visitorForwardHeaders as sharedForward,
  visitorIp as sharedVisitorIp,
  type VisitorIpOptions as SharedOptions,
} from './loomwork/visitor-ip';

export interface VisitorIpOptions {
  trustedProxyHops?: number;
  trustCfConnectingIp?: boolean;
  clientAddress?: string | null;
}

function envFromOptions(options: VisitorIpOptions): SharedOptions['env'] {
  const env: NonNullable<SharedOptions['env']> = {
    ...(typeof process !== 'undefined' ? (process.env as SharedOptions['env']) : {}),
  };
  if (options.trustedProxyHops !== undefined) env!.LOOMWORK_TRUSTED_PROXY_HOPS = String(options.trustedProxyHops);
  if (options.trustCfConnectingIp !== undefined) {
    env!.LOOMWORK_TRUST_CF_CONNECTING_IP = options.trustCfConnectingIp ? 'true' : 'false';
  }
  return env;
}

export function fromForwarded(header: string | null | undefined, trustedProxyHops = 1): string | null {
  return fromForwardedFor(header, trustedProxyHops);
}

export function visitorIp(
  get: (name: string) => string | null | undefined,
  options: VisitorIpOptions = {},
): string | null {
  return sharedVisitorIp({ get, clientAddress: options.clientAddress, env: envFromOptions(options) });
}

export function visitorForwardHeaders(
  get: (name: string) => string | null | undefined,
  options: VisitorIpOptions = {},
): Record<string, string> {
  return sharedForward({ get, clientAddress: options.clientAddress, env: envFromOptions(options) });
}
