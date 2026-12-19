-- Spec 068: one writer at a time for a response's pipeline state (a decision, a reminder, a rerun, a resubmission).
-- A lease in the row, not a database lock: nothing holds a connection while a pipeline runs, and a process that
-- dies leaves a lease that runs out by itself.
ALTER TABLE "FormSubmission" ADD COLUMN IF NOT EXISTS "pipelineLock" TEXT;
ALTER TABLE "FormSubmission" ADD COLUMN IF NOT EXISTS "pipelineLockUntil" TIMESTAMP(3);
