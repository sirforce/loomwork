-- AlterTable
ALTER TABLE "ContentNote" ADD COLUMN     "originKey" TEXT NOT NULL DEFAULT (gen_random_uuid())::text;
-- AlterTable
ALTER TABLE "ContentNoteReply" ADD COLUMN     "originKey" TEXT NOT NULL DEFAULT (gen_random_uuid())::text;
-- CreateIndex
CREATE UNIQUE INDEX "ContentNote_organizationId_originKey_key" ON "ContentNote"("organizationId", "originKey");
-- CreateIndex
CREATE UNIQUE INDEX "ContentNoteReply_noteId_originKey_key" ON "ContentNoteReply"("noteId", "originKey");
