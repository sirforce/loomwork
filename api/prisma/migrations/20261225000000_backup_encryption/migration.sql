-- Spec 064: whether a stored backup has encrypted sections, and the hint for its password (never the password)
ALTER TABLE "ContentBackup" ADD COLUMN "encrypted" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "ContentBackup" ADD COLUMN "hint" TEXT;
