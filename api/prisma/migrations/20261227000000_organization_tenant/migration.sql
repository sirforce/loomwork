-- Spec 064 §7.3: which tenant an environment belongs to (the Admin UI's tenant id), so a restore can tell another
-- environment of the same tenant from another tenant's
ALTER TABLE "Organization" ADD COLUMN "tenantExternalId" TEXT;
CREATE INDEX "Organization_tenantExternalId_idx" ON "Organization"("tenantExternalId");
