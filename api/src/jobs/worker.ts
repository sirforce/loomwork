#!/usr/bin/env node
/**
 * Main worker process entry point: starts every worker in ./registry.ts.
 *
 *   npx tsx src/jobs/worker.ts      or      pnpm --filter api dev:worker
 */

import { addToDeadLetter } from './dead-letter/dead-letter.queue.js';
import { getAuditWriter } from '../shared/audit/writer.js';
import { startWorkers, stopWorkers, workerRegistry } from './registry.js';
import { initCodeHooks } from '../shared/hooks/index.js';
import '../modules/hooks/gates.service.js';
import { registerWorkerListeners } from './listeners.js';

console.log('Starting workers...');

// Spec 083: a scheduled publish is a save, and whoever has the item open is told of it
registerWorkerListeners();

// Spec 067: bulk operations, scheduled publishing and form pipelines run here, so the hooks do too.
// A module that is listed and cannot be loaded stops the worker.
const hooks = await initCodeHooks().catch((error: unknown) => {
  console.error(`The worker did not start: ${error instanceof Error ? error.message : 'a hook module could not be loaded'}`);
  process.exit(1);
});
if (hooks.length) console.log(`Hooks loaded: ${hooks.map((h) => `${h.name} (${h.kind})`).join(', ')}`);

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
