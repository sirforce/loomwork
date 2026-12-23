-- Spec 079, 4.6: the history of page types, collections and components.
CREATE TABLE "ModelVersion" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "pageTypeId" TEXT,
    "collectionId" TEXT,
    "componentId" TEXT,
    "number" INTEGER NOT NULL,
    "name" TEXT,
    "definition" JSONB NOT NULL,
    "own" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "renames" JSONB NOT NULL DEFAULT '{}',
    "summary" JSONB,
    "source" TEXT NOT NULL,
    "restoredFrom" INTEGER,
    "savedBy" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ModelVersion_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "ModelVersion_organizationId_idx" ON "ModelVersion"("organizationId");
CREATE UNIQUE INDEX "ModelVersion_pageTypeId_number_key" ON "ModelVersion"("pageTypeId", "number");
CREATE UNIQUE INDEX "ModelVersion_collectionId_number_key" ON "ModelVersion"("collectionId", "number");
CREATE UNIQUE INDEX "ModelVersion_componentId_number_key" ON "ModelVersion"("componentId", "number");
ALTER TABLE "ModelVersion" ADD CONSTRAINT "ModelVersion_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ModelVersion" ADD CONSTRAINT "ModelVersion_pageTypeId_fkey" FOREIGN KEY ("pageTypeId") REFERENCES "PageType"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ModelVersion" ADD CONSTRAINT "ModelVersion_collectionId_fkey" FOREIGN KEY ("collectionId") REFERENCES "Collection"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ModelVersion" ADD CONSTRAINT "ModelVersion_componentId_fkey" FOREIGN KEY ("componentId") REFERENCES "Component"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Fill
-- What is there now is version 1. "own": the components of a page type that are not the library's.
INSERT INTO "ModelVersion" ("id", "organizationId", "pageTypeId", "number", "name", "definition", "own", "source")
SELECT gen_random_uuid()::text, t."organizationId", t."id", 1, t."name", t."schema",
    ARRAY(
        SELECT c."key" FROM jsonb_each(CASE WHEN jsonb_typeof(t."schema"->'components') = 'object' THEN t."schema"->'components' ELSE '{}'::jsonb END) c
        LEFT JOIN "Component" l ON l."organizationId" = t."organizationId" AND l."key" = c."key"
        WHERE l."id" IS NULL
            OR l."name" IS DISTINCT FROM c."value"->>'name'
            OR l."description" IS DISTINCT FROM c."value"->>'description'
            OR l."fields" IS DISTINCT FROM (CASE WHEN jsonb_typeof(c."value"->'fields') = 'array' THEN c."value"->'fields' ELSE '[]'::jsonb END)
    ), 'start'
FROM "PageType" t;
INSERT INTO "ModelVersion" ("id", "organizationId", "collectionId", "number", "name", "definition", "source")
SELECT gen_random_uuid()::text, c."organizationId", c."id", 1, c."name", c."schema", 'start' FROM "Collection" c;
INSERT INTO "ModelVersion" ("id", "organizationId", "componentId", "number", "name", "definition", "source")
SELECT gen_random_uuid()::text, c."organizationId", c."id", 1, c."name", jsonb_strip_nulls(jsonb_build_object('description', c."description")) || jsonb_build_object('fields', c."fields"), 'start' FROM "Component" c;
