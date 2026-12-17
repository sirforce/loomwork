export interface ScheduleProcessingJobData {
  // Empty for scheduled processing
}

export interface ScheduleProcessingJobResult {
  processed: number;
  published: number;
  unpublished: number;
}
