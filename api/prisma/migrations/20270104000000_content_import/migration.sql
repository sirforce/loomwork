-- Spec 074: importing a site from a blog export file. Additive.
-- CreateEnum
CREATE TYPE "ContentImportStatus" AS ENUM ('READY', 'QUEUED', 'RUNNING', 'COMPLETED', 'CANCELLED', 'FAILED');

-- AlterTable
ALTER TABLE "Media" ADD COLUMN     "importRef" TEXT;

-- AlterTable
ALTER TABLE "Page" ADD COLUMN     "importRef" TEXT;

-- AlterTable
ALTER TABLE "Post" ADD COLUMN     "importRef" TEXT;

-- CreateTable
CREATE TABLE "ContentImport" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "source" TEXT NOT NULL DEFAULT 'blog_export',
    "status" "ContentImportStatus" NOT NULL DEFAULT 'READY',
    "fileName" TEXT,
    "fileBytes" INTEGER NOT NULL DEFAULT 0,
    "sourceHost" TEXT NOT NULL,
    "sourceTitle" TEXT,
    "report" JSONB NOT NULL,
    "options" JSONB,
    "totalItems" INTEGER NOT NULL DEFAULT 0,
    "processedItems" INTEGER NOT NULL DEFAULT 0,
    "createdCount" INTEGER NOT NULL DEFAULT 0,
    "updatedCount" INTEGER NOT NULL DEFAULT 0,
    "skippedCount" INTEGER NOT NULL DEFAULT 0,
    "failedCount" INTEGER NOT NULL DEFAULT 0,
    "redirectCount" INTEGER NOT NULL DEFAULT 0,
    "errorMessage" TEXT,
    "runnerId" TEXT,
    "heartbeatAt" TIMESTAMP(3),
    "createdBy" JSONB NOT NULL,
    "startedBy" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "startedAt" TIMESTAMP(3),
    "completedAt" TIMESTAMP(3),

    CONSTRAINT "ContentImport_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ContentImportItem" (
    "id" TEXT NOT NULL,
    "importId" TEXT NOT NULL,
    "seq" INTEGER NOT NULL,
    "kind" TEXT NOT NULL,
    "sourceId" TEXT NOT NULL,
    "title" TEXT,
    "payload" JSONB,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "action" TEXT,
    "message" TEXT,
    "result" JSONB,

    CONSTRAINT "ContentImportItem_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ContentImport_organizationId_createdAt_idx" ON "ContentImport"("organizationId", "createdAt");

-- CreateIndex
CREATE INDEX "ContentImport_status_idx" ON "ContentImport"("status");

-- CreateIndex
CREATE INDEX "ContentImportItem_importId_seq_idx" ON "ContentImportItem"("importId", "seq");

-- CreateIndex
CREATE INDEX "ContentImportItem_importId_status_idx" ON "ContentImportItem"("importId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "ContentImportItem_importId_kind_sourceId_key" ON "ContentImportItem"("importId", "kind", "sourceId");

-- CreateIndex
CREATE INDEX "Media_organizationId_importRef_idx" ON "Media"("organizationId", "importRef");

-- CreateIndex
CREATE INDEX "Page_organizationId_importRef_idx" ON "Page"("organizationId", "importRef");

-- CreateIndex
CREATE INDEX "Post_organizationId_importRef_idx" ON "Post"("organizationId", "importRef");

-- AddForeignKey
ALTER TABLE "ContentImport" ADD CONSTRAINT "ContentImport_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ContentImportItem" ADD CONSTRAINT "ContentImportItem_importId_fkey" FOREIGN KEY ("importId") REFERENCES "ContentImport"("id") ON DELETE CASCADE ON UPDATE CASCADE;

