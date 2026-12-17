-- Spec 056: per-tenant audit retention (forever = never prune)
ALTER TABLE "Tenant" ADD COLUMN     "auditRetention" TEXT NOT NULL DEFAULT 'forever';
