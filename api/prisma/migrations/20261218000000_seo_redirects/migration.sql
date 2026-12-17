-- AlterTable
ALTER TABLE "PageVersion" ADD COLUMN     "seo" JSONB;

-- AlterTable
ALTER TABLE "CollectionItemVersion" ADD COLUMN     "seo" JSONB;

-- AlterTable
ALTER TABLE "PostVersion" ADD COLUMN     "seo" JSONB;

-- CreateTable
CREATE TABLE "Redirect" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "from" TEXT NOT NULL,
    "to" TEXT NOT NULL,
    "status" INTEGER NOT NULL DEFAULT 301,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "hits" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Redirect_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Redirect_organizationId_isActive_idx" ON "Redirect"("organizationId", "isActive");

-- CreateIndex
CREATE UNIQUE INDEX "Redirect_organizationId_from_key" ON "Redirect"("organizationId", "from");

-- AddForeignKey
ALTER TABLE "Redirect" ADD CONSTRAINT "Redirect_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

