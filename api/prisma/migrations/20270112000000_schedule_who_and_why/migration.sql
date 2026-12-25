-- Spec 083, step 2: a schedule says who made it, and why its run could not be done.
-- Additive: two nullable columns and one more state. Rows that exist keep working as they are.
-- (Deploy the worker with this release: an older worker does not know the state FAILED and would
-- mark a run that cannot be done as CANCELLED, without a reason.)
ALTER TYPE "ScheduleStatus" ADD VALUE IF NOT EXISTS 'FAILED';

ALTER TABLE "ContentSchedule" ADD COLUMN IF NOT EXISTS "createdBy" JSONB;
ALTER TABLE "ContentSchedule" ADD COLUMN IF NOT EXISTS "failure" JSONB;
