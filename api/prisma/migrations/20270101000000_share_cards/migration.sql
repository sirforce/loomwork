-- Spec 070: generated share cards. One new table; nothing existing changes.
CREATE TABLE "ShareCard" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "resourceId" TEXT NOT NULL,
    "locale" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "reason" TEXT,
    "inputHash" TEXT NOT NULL,
    "url" TEXT,
    "storageKey" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ShareCard_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "ShareCard_organizationId_kind_resourceId_locale_key" ON "ShareCard"("organizationId", "kind", "resourceId", "locale");
CREATE INDEX "ShareCard_organizationId_status_idx" ON "ShareCard"("organizationId", "status");

ALTER TABLE "ShareCard" ADD CONSTRAINT "ShareCard_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
