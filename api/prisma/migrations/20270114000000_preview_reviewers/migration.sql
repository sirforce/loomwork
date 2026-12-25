-- Spec 083, step 3 (after review): who a preview is from and who answered it, and guesses counted per reviewer.
-- Additive: three nullable columns and one new table. Deploy the API with this release (the worker does not use
-- these tables).
ALTER TABLE "PreviewLink" ADD COLUMN IF NOT EXISTS "fromName" TEXT;
ALTER TABLE "PreviewView" ADD COLUMN IF NOT EXISTS "viewerName" TEXT;
ALTER TABLE "PreviewVerificationCode" ADD COLUMN IF NOT EXISTS "visitor" TEXT;

CREATE TABLE IF NOT EXISTS "PreviewGuess" (
    "id" TEXT NOT NULL,
    "previewLinkId" TEXT NOT NULL,
    "visitor" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "failures" INTEGER NOT NULL DEFAULT 0,
    "lockedUntil" TIMESTAMP(3),
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "PreviewGuess_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "PreviewGuess_previewLinkId_visitor_kind_key" ON "PreviewGuess"("previewLinkId", "visitor", "kind");
CREATE INDEX IF NOT EXISTS "PreviewGuess_updatedAt_idx" ON "PreviewGuess"("updatedAt");
DO $$ BEGIN
  ALTER TABLE "PreviewGuess" ADD CONSTRAINT "PreviewGuess_previewLinkId_fkey" FOREIGN KEY ("previewLinkId") REFERENCES "PreviewLink"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
