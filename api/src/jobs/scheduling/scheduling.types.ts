// eslint-disable-next-line @typescript-eslint/no-empty-object-type -- a job with no data, named for the queue's types
export interface ScheduleProcessingJobData {
  // Empty for scheduled processing
}

export interface ScheduleProcessingJobResult {
  processed: number;
  published: number;
  unpublished: number;
  /** Schedules that could not run (their content is gone); they are cancelled and audited */
  failed: number;
}
