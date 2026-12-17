/**
 * Dead letter job types and interfaces
 */

/**
 * Dead letter job data - stores failed jobs from any queue
 */
export interface DeadLetterJobData {
  originalQueue: string;
  originalJobId: string;
  originalJobName: string;
  originalData: Record<string, unknown>;
  failedReason: string;
  failedAt: string;
  attemptsMade: number;
  organizationId?: string;
}

/**
 * Dead letter job result
 */
export interface DeadLetterJobResult {
  processed: boolean;
  action: 'logged' | 'notified' | 'retried';
}
