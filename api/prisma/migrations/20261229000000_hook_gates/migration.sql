-- Spec 067: HTTP gates. Additive: one new table, nothing existing changes.
CREATE TABLE "HookGate" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "events" TEXT[],
    "url" TEXT NOT NULL,
    "secret" TEXT NOT NULL,
    "timeoutMs" INTEGER NOT NULL DEFAULT 2000,
    "failMode" TEXT NOT NULL DEFAULT 'closed',
    "priority" INTEGER NOT NULL DEFAULT 100,
    "includeAnswers" BOOLEAN NOT NULL DEFAULT false,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "HookGate_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "HookGate_organizationId_name_key" ON "HookGate"("organizationId", "name");
CREATE INDEX "HookGate_organizationId_isActive_idx" ON "HookGate"("organizationId", "isActive");

ALTER TABLE "HookGate" ADD CONSTRAINT "HookGate_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
