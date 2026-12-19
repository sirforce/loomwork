import { prisma } from './client.js';
import type { PrismaClient, Prisma } from '@prisma/client';

type TransactionClient = Omit<
  PrismaClient,
  '$connect' | '$disconnect' | '$on' | '$transaction' | '$use' | '$extends'
>;

type TransactionOptions = {
  maxRetries?: number;
  isolationLevel?: Prisma.TransactionIsolationLevel;
};

/**
 * Execute operations in a transaction with automatic retry on conflict
 */
export async function withTransaction<T>(
  operation: (tx: TransactionClient) => Promise<T>,
  options?: TransactionOptions
): Promise<T> {
  const { maxRetries = 3, isolationLevel } = options ?? {};

  let lastError: Error | undefined;

  for (let attempt = 0; attempt < maxRetries; attempt++) {
    try {
      const txOptions = isolationLevel ? { isolationLevel } : undefined;
      return await prisma.$transaction(operation, txOptions);
    } catch (error) {
      lastError = error as Error;

      // Check if it's a retryable error (e.g., serialization failure)
      if (isRetryableError(error)) {
        // Exponential backoff
        await sleep(Math.pow(2, attempt) * 100);
        continue;
      }

      throw error;
    }
  }

  // The original failure, whatever it was
  // eslint-disable-next-line @typescript-eslint/only-throw-error
  throw lastError;
}

/**
 * Check if an error is retryable (e.g., deadlock, serialization failure)
 */
function isRetryableError(error: unknown): boolean {
  if (error instanceof Error) {
    const message = error.message.toLowerCase();
    return (
      message.includes('deadlock') ||
      message.includes('could not serialize') ||
      message.includes('lock timeout')
    );
  }
  return false;
}

/**
 * Sleep for a given number of milliseconds
 */
function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Execute a batch of operations in a single transaction
 */
export async function batchOperation<T, R>(
  items: T[],
  operation: (tx: TransactionClient, item: T) => Promise<R>,
  options?: {
    batchSize?: number;
  }
): Promise<R[]> {
  const { batchSize = 100 } = options ?? {};
  const results: R[] = [];

  // Process in batches
  for (let i = 0; i < items.length; i += batchSize) {
    const batch = items.slice(i, i + batchSize);

    const batchResults = await withTransaction(async (tx) => {
      return Promise.all(batch.map((item) => operation(tx, item)));
    });

    results.push(...batchResults);
  }

  return results;
}
