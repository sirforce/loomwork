/**
 * One writer at a time for a response's pipeline state (spec 068).
 *
 * A decision, a reminder, a retry, a rerun and a resubmission all read the state, do something that takes time
 * (emails, webhooks, hooks) and write the state back. Two of them at once would lose one's work, or apply a
 * decision twice. Each takes this lease first and reads the state again once it holds it.
 *
 * The lease is two columns of the row, taken with one conditional UPDATE. It is not a database lock: nothing
 * holds a connection while a pipeline runs, it works across the API and the worker, and a process that dies
 * leaves a lease that runs out by itself.
 */
import { randomUUID } from 'node:crypto';
import { prisma } from '../../shared/database/client.js';
import { ApiError } from '../../shared/errors/api-error.js';


/**
 * The lease lasts ten minutes: longer than any pipeline run should take. A run that dies frees the response
 * after that long.
 */
async function claim(submissionId: string, owner: string): Promise<boolean> {
  // The database's clock, so that two servers agree; no `updatedAt` change, since nothing about the response changed
  const taken = await prisma.$executeRaw`
    UPDATE "FormSubmission"
    SET "pipelineLock" = ${owner}, "pipelineLockUntil" = now() + interval '10 minutes'
    WHERE id = ${submissionId} AND ("pipelineLockUntil" IS NULL OR "pipelineLockUntil" < now())`;
  return taken === 1;
}

async function release(submissionId: string, owner: string): Promise<void> {
  await prisma.$executeRaw`
    UPDATE "FormSubmission" SET "pipelineLock" = NULL, "pipelineLockUntil" = NULL
    WHERE id = ${submissionId} AND "pipelineLock" = ${owner}`.catch(() => {});
}

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Run `body` holding the response's lease, when it is free now. `{ ran: false }` when someone else holds it:
 * for work that can simply come back later (a reminder, the sweep).
 */
export async function tryPipelineLock<T>(submissionId: string, body: () => Promise<T>): Promise<{ ran: true; value: T } | { ran: false }> {
  const owner = randomUUID();
  if (!(await claim(submissionId, owner))) return { ran: false };
  try {
    return { ran: true, value: await body() };
  } finally {
    await release(submissionId, owner);
  }
}

/**
 * Run `body` holding the response's lease, waiting a short while for it. 409 `BUSY` when it stays taken: the
 * caller's request can be sent again.
 */
export async function withPipelineLock<T>(submissionId: string, body: () => Promise<T>, waitMs = 15_000): Promise<T> {
  const until = Date.now() + waitMs;
  for (let delay = 40; ; delay = Math.min(delay * 2, 400)) {
    const attempt = await tryPipelineLock(submissionId, body);
    if (attempt.ran) return attempt.value;
    if (Date.now() + delay > until) {
      throw new ApiError({ status: 409, code: 'BUSY', message: 'This response is being processed. Try again in a moment.' });
    }
    await pause(delay);
  }
}
