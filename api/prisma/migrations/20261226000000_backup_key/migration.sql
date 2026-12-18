-- Spec 064 §8: the public half of the backup password's key pair, for nightly backups. Never the password.
ALTER TABLE "Organization" ADD COLUMN "backupKey" JSONB;
