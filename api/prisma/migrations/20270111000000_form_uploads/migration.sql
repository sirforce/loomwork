-- Spec 082: a record of every file a form took, so that files nothing uses can be found and removed.
-- Uploads made before this migration have no row: the reconcile finds their objects in storage and either
-- gives them a row (a response or a draft still uses them) or removes them.
-- No foreign key to "Form": a form can be deleted while its files are still in storage, and the rows are what
-- the sweep removes them by.
CREATE TABLE IF NOT EXISTS "FormUpload" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "formId" TEXT NOT NULL,
    "field" TEXT NOT NULL,
    "storageKey" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "size" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FormUpload_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "FormUpload_storageKey_key" ON "FormUpload"("storageKey");
-- What the sweep reads: an environment's uploads, oldest first, and a form's uploads
CREATE INDEX IF NOT EXISTS "FormUpload_organizationId_createdAt_idx" ON "FormUpload"("organizationId", "createdAt");
CREATE INDEX IF NOT EXISTS "FormUpload_organizationId_formId_idx" ON "FormUpload"("organizationId", "formId");

ALTER TABLE "FormUpload" ADD CONSTRAINT "FormUpload_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
