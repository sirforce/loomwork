-- Spec 079 4.2: one component library per environment
CREATE TABLE "Component" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "name" TEXT,
    "description" TEXT,
    "fields" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Component_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "Component_organizationId_key_key" ON "Component"("organizationId", "key");
ALTER TABLE "Component" ADD CONSTRAINT "Component_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Renamed keys, so that a sync can take the same rename to another environment
CREATE TABLE "ContentModelRename" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "originKey" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "renamedFrom" TEXT,
    "renames" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ContentModelRename_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "ContentModelRename_organizationId_originKey_key" ON "ContentModelRename"("organizationId", "originKey");
CREATE INDEX "ContentModelRename_organizationId_kind_key_idx" ON "ContentModelRename"("organizationId", "kind", "key");
ALTER TABLE "ContentModelRename" ADD CONSTRAINT "ContentModelRename_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- The library starts with the definitions the page types have. Where types define one key differently, the
-- definition most of them have is taken (then the one of the first type by slug); the others keep their own.
-- No page type and no content is changed.
INSERT INTO "Component" ("id", "organizationId", "key", "name", "description", "fields")
SELECT DISTINCT ON (d."organizationId", d."key")
    gen_random_uuid()::text, d."organizationId", d."key", d."definition"->>'name', d."definition"->>'description',
    CASE WHEN jsonb_typeof(d."definition"->'fields') = 'array' THEN d."definition"->'fields' ELSE '[]'::jsonb END
FROM (
    SELECT t."organizationId", t."slug", c."key", c."value" AS "definition",
        COUNT(*) OVER (PARTITION BY t."organizationId", c."key", c."value") AS "shared"
    FROM "PageType" t
    CROSS JOIN LATERAL jsonb_each(CASE WHEN jsonb_typeof(t."schema"->'components') = 'object' THEN t."schema"->'components' ELSE '{}'::jsonb END) c
    WHERE jsonb_typeof(c."value") = 'object'
) d
ORDER BY d."organizationId", d."key", d."shared" DESC, d."slug";
