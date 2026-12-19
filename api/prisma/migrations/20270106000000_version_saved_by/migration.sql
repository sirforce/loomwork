-- AlterTable
ALTER TABLE "CollectionItemVersion" ADD COLUMN     "savedBy" JSONB;
-- AlterTable
ALTER TABLE "PageVersion" ADD COLUMN     "savedBy" JSONB;
-- AlterTable
ALTER TABLE "PostVersion" ADD COLUMN     "savedBy" JSONB;
