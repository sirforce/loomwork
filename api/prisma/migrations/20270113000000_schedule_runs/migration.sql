-- Spec 083, step 2 (after review): a run claims its schedule for a short while instead of holding a transaction
-- open across the publish, and counts the tries that failed for a passing reason, so that it can give up.
-- Additive: one nullable column and one counter. Deploy the worker and the API together with this release.
ALTER TABLE "ContentSchedule" ADD COLUMN IF NOT EXISTS "claimedAt" TIMESTAMP(3);
ALTER TABLE "ContentSchedule" ADD COLUMN IF NOT EXISTS "attempts" INTEGER NOT NULL DEFAULT 0;
