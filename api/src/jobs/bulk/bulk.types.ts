export interface BulkOperationJobData {
  bulkOperationId: string;
}

export interface BulkOperationJobResult {
  processedItems: number;
  successCount: number;
  failureCount: number;
}
