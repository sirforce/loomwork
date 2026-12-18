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
