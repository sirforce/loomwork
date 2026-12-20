-- CreateTable
CREATE TABLE "SyncBaseline" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "peer" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "mine" TEXT NOT NULL,
    "theirs" TEXT NOT NULL,
    "syncedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "SyncBaseline_pkey" PRIMARY KEY ("id")
);
-- CreateIndex
CREATE UNIQUE INDEX "SyncBaseline_organizationId_peer_key_key" ON "SyncBaseline"("organizationId", "peer", "key");
-- AddForeignKey
ALTER TABLE "SyncBaseline" ADD CONSTRAINT "SyncBaseline_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
