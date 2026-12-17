-- CreateTable
CREATE TABLE "ContentBackup" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "label" TEXT,
    "includesMedia" BOOLEAN NOT NULL DEFAULT false,
    "size" INTEGER NOT NULL,
    "counts" JSONB NOT NULL,
    "data" BYTEA NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ContentBackup_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ContentBackup_organizationId_createdAt_idx" ON "ContentBackup"("organizationId", "createdAt");

-- AddForeignKey
ALTER TABLE "ContentBackup" ADD CONSTRAINT "ContentBackup_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

