-- Spec 064: what a stored backup holds, whether it is a safety backup, and when it expires
ALTER TABLE "ContentBackup" ADD COLUMN "kind" TEXT NOT NULL DEFAULT 'manual';
ALTER TABLE "ContentBackup" ADD COLUMN "holds" TEXT[] DEFAULT ARRAY[]::TEXT[];
ALTER TABLE "ContentBackup" ADD COLUMN "expiresAt" TIMESTAMP(3);
ALTER TABLE "ContentBackup" ADD COLUMN "lastVerifiedAt" TIMESTAMP(3);
ALTER TABLE "ContentBackup" ADD COLUMN "lastVerifiedOk" BOOLEAN;
