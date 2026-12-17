#!/usr/bin/env node
/**
 * Main worker process entry point: starts every worker in ./registry.ts.
 *
 *   npx tsx src/jobs/worker.ts      or      pnpm --filter api dev:worker
 */

import { addToDeadLetter } from './dead-letter/dead-letter.queue.js';
import { getAuditWriter } from '../shared/audit/writer.js';
import { startWorkers, stopWorkers, workerRegistry } from './registry.js';

console.log('Starting workers...');

const entries = workerRegistry();
const { workers } = await startWorkers(entries);

console.log('Workers started:');
for (const entry of entries) console.log(`  - ${entry.name}${entry.description ? ` (${entry.description})` : ''}`);

// Jobs that exhausted their retries go to the dead letter queue
for (const { entry, worker } of workers) {
  if (!worker || !entry.deadLetterQueue) continue;
  const name = entry.deadLetterQueue;
  worker.on('failed', async (job, err) => {
    if (job && job.attemptsMade >= (job.opts.attempts || 3)) {
      console.log(`Job ${job.id} exhausted retries, sending to dead letter queue`);
      try {
        const jobData = job.data as unknown as Record<string, unknown>;
        await addToDeadLetter(
          name,
          job.id || 'unknown',
          job.name,
          jobData,
          err.message,
          job.attemptsMade,
          typeof jobData.organizationId === 'string' ? jobData.organizationId : undefined
        );
      } catch (dlqError) {
        console.error('Failed to add job to dead letter queue', dlqError);
      }
    }
  });
}

async function shutdown(): Promise<void> {
  console.log('\nShutting down workers...');
  try {
    await stopWorkers(entries);
    await getAuditWriter().flush(); // Write audit events still buffered
    console.log('Workers shut down successfully');
    process.exit(0);
  } catch (error) {
    console.error('Error shutting down workers:', error);
    process.exit(1);
  }
}

process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
process.stdin.resume();

console.log('Workers are running. Press Ctrl+C to stop.');
