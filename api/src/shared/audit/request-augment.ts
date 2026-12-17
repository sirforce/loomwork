import type { RequestAuditContext } from './types.js';

declare module 'fastify' {
  interface FastifyRequest {
    /** Spec 056: the API key that authenticated this request */
    apiTokenId?: string;
    apiTokenPrefix?: string;
    /** Spec 056: authenticated with the internal provisioning secret */
    provisioning?: boolean;
    /** Spec 056: what the handler adds to this request's audit event */
    auditContext?: RequestAuditContext;
    /** Spec 056: id of a created resource, read from the response */
    auditResponseInfo?: { id?: string; version?: number };
  }

  interface FastifyInstance {
    /** Spec 056: every route registered, for the coverage test */
    auditRouteTable: Array<{ method: string; url: string }>;
  }
}

export {};
