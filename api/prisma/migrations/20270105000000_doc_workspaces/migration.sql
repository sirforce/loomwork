-- Spec 075: versioned documentation workspaces. Additive.
-- CreateEnum
CREATE TYPE "DocVersionStatus" AS ENUM ('DRAFT', 'PUBLISHED', 'ARCHIVED');

-- AlterTable
ALTER TABLE "Page" ADD COLUMN     "docOrder" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "docParentId" TEXT,
ADD COLUMN     "docSlug" TEXT,
ADD COLUMN     "docVersionId" TEXT;

-- CreateTable
CREATE TABLE "DocWorkspace" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "maintainers" JSONB NOT NULL DEFAULT '[]',
    "locales" JSONB,
    "urlPattern" TEXT NOT NULL DEFAULT '/docs/{workspace}/{version}/{path}',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DocWorkspace_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DocVersion" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "status" "DocVersionStatus" NOT NULL DEFAULT 'DRAFT',
    "isLatest" BOOLEAN NOT NULL DEFAULT false,
    "indexable" BOOLEAN NOT NULL DEFAULT false,
    "publishedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DocVersion_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "DocWorkspace_organizationId_key_key" ON "DocWorkspace"("organizationId", "key");

-- CreateIndex
CREATE UNIQUE INDEX "DocVersion_workspaceId_label_key" ON "DocVersion"("workspaceId", "label");

-- CreateIndex
CREATE UNIQUE INDEX "Page_docVersionId_docSlug_key" ON "Page"("docVersionId", "docSlug");

-- AddForeignKey
ALTER TABLE "Page" ADD CONSTRAINT "Page_docVersionId_fkey" FOREIGN KEY ("docVersionId") REFERENCES "DocVersion"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DocWorkspace" ADD CONSTRAINT "DocWorkspace_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DocVersion" ADD CONSTRAINT "DocVersion_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "DocWorkspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Exactly one latest version per workspace: a second mark is refused by the database, whoever races
CREATE UNIQUE INDEX "DocVersion_one_latest_per_workspace" ON "DocVersion"("workspaceId") WHERE "isLatest";
