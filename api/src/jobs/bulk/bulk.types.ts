export interface BulkOperationJobData {
  bulkOperationId: string;
}

export interface BulkOperationJobResult {
  status: string;
  processedItems: number;
  successCount: number;
  failureCount: number;
}
