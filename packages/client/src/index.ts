export { createClient, LoomworkError, type ClientOptions, type LoomworkClient } from './client.js';
export { headTags, renderHeadTags, safeJsonLd, type HeadTag } from './head.js';
export type * from './types.js';
export { signVisitorClaims, VISITOR_CLAIMS_HEADER, type SignVisitorClaimsOptions } from './visitor.js';
export {
  HOOK_CONTRACT_VERSION,
  HOOK_EVENTS,
  verifyHookSignature,
  type GateResult,
  type HookContext,
  type HookDefinition,
  type HookEvent,
  type HookKind,
  type HookPayload,
  type HookRequestBody,
  type VerifyHookOptions,
} from './hooks.js';
