-- Spec 071: review notes on content. Two new tables and three webhook event values; nothing existing changes.
ALTER TYPE "WebhookEvent" ADD VALUE IF NOT EXISTS 'NOTE_CREATED';
ALTER TYPE "WebhookEvent" ADD VALUE IF NOT EXISTS 'NOTE_RESOLVED';
ALTER TYPE "WebhookEvent" ADD VALUE IF NOT EXISTS 'NOTE_ALL';

CREATE TABLE "ContentNote" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "contentType" "ContentType" NOT NULL,
    "contentId" TEXT NOT NULL,
    "locale" TEXT,
    "versionNumber" INTEGER,
    "anchorField" TEXT,
    "anchorBlock" TEXT,
    "type" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'open',
    "mentions" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "author" JSONB NOT NULL,
    "resolvedBy" JSONB,
    "resolvedAt" TIMESTAMP(3),
    "editedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ContentNote_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "ContentNoteReply" (
    "id" TEXT NOT NULL,
    "noteId" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "mentions" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "author" JSONB NOT NULL,
    "editedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ContentNoteReply_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "ContentNote_organizationId_contentType_contentId_createdAt_idx" ON "ContentNote"("organizationId", "contentType", "contentId", "createdAt");
CREATE INDEX "ContentNote_organizationId_contentType_status_idx" ON "ContentNote"("organizationId", "contentType", "status");
CREATE INDEX "ContentNoteReply_noteId_createdAt_idx" ON "ContentNoteReply"("noteId", "createdAt");

ALTER TABLE "ContentNote" ADD CONSTRAINT "ContentNote_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ContentNoteReply" ADD CONSTRAINT "ContentNoteReply_noteId_fkey" FOREIGN KEY ("noteId") REFERENCES "ContentNote"("id") ON DELETE CASCADE ON UPDATE CASCADE;
