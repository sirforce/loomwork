-- AlterTable
ALTER TABLE "CollectionItem" ADD COLUMN     "originKey" TEXT NOT NULL DEFAULT (gen_random_uuid())::text;
-- AlterTable
ALTER TABLE "Media" ADD COLUMN     "originKey" TEXT NOT NULL DEFAULT (gen_random_uuid())::text;
-- AlterTable
ALTER TABLE "Page" ADD COLUMN     "originKey" TEXT NOT NULL DEFAULT (gen_random_uuid())::text;
-- AlterTable
ALTER TABLE "Post" ADD COLUMN     "originKey" TEXT NOT NULL DEFAULT (gen_random_uuid())::text;
-- CreateIndex
CREATE UNIQUE INDEX "CollectionItem_organizationId_originKey_key" ON "CollectionItem"("organizationId", "originKey");
-- CreateIndex
CREATE UNIQUE INDEX "Media_organizationId_originKey_key" ON "Media"("organizationId", "originKey");
-- CreateIndex
CREATE UNIQUE INDEX "Page_organizationId_originKey_key" ON "Page"("organizationId", "originKey");
-- CreateIndex
CREATE UNIQUE INDEX "Post_organizationId_originKey_key" ON "Post"("organizationId", "originKey");
