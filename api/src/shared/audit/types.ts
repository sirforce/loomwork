/** Audit events of the API (spec 056). */
export type AuditActorType = 'api_key' | 'user' | 'system' | 'mcp' | 'anonymous';
export type AuditOutcome = 'success' | 'denied' | 'failure';

export interface AuditActor {
  actorType: AuditActorType;
  /** API key id (or user id for JWT sessions) */
  actorId?: string;
  /** Key prefix or the person's email */
  actorLabel?: string;
}

export interface AuditEventInput extends AuditActor {
  organizationId?: string | null;
  timestamp?: Date;
  action: string;
  outcome?: AuditOutcome;
  resourceType?: string | null;
  resourceId?: string | null;
  resourceName?: string | null;
  method?: string | null;
  path?: string | null;
  status?: number | null;
  requestId?: string | null;
  ip?: string | null;
  userAgent?: string | null;
  /** Field names, version numbers and counts only: never values, passwords or keys */
  metadata?: Record<string, unknown>;
}

/** What a route handler may add to its request's audit event. */
export interface RequestAuditContext {
  organizationId?: string;
  resourceId?: string;
  resourceName?: string;
  metadata?: Record<string, unknown>;
  /** Set to true to skip the automatic event (the handler recorded its own) */
  skip?: boolean;
}
