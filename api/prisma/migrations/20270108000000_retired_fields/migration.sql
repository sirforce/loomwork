-- Spec 079 4.4: fields taken out of a page type or collection, and the values that content held in them
CREATE TABLE "RetiredField" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "pageTypeId" TEXT,
    "collectionId" TEXT,
    "container" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "definition" JSONB NOT NULL,
    "reason" TEXT NOT NULL,
    "retiredBy" JSONB,
    "retiredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RetiredField_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "RetiredValue" (
    "id" TEXT NOT NULL,
    "retiredFieldId" TEXT NOT NULL,
    "pageVersionId" TEXT,
    "itemVersionId" TEXT,
    "at" TEXT NOT NULL,
    "value" JSONB NOT NULL,

    CONSTRAINT "RetiredValue_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "RetiredField_organizationId_idx" ON "RetiredField"("organizationId");
CREATE INDEX "RetiredField_pageTypeId_idx" ON "RetiredField"("pageTypeId");
CREATE INDEX "RetiredField_collectionId_idx" ON "RetiredField"("collectionId");
CREATE INDEX "RetiredValue_retiredFieldId_idx" ON "RetiredValue"("retiredFieldId");
CREATE INDEX "RetiredValue_pageVersionId_idx" ON "RetiredValue"("pageVersionId");
CREATE INDEX "RetiredValue_itemVersionId_idx" ON "RetiredValue"("itemVersionId");
ALTER TABLE "RetiredField" ADD CONSTRAINT "RetiredField_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "RetiredField" ADD CONSTRAINT "RetiredField_pageTypeId_fkey" FOREIGN KEY ("pageTypeId") REFERENCES "PageType"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "RetiredField" ADD CONSTRAINT "RetiredField_collectionId_fkey" FOREIGN KEY ("collectionId") REFERENCES "Collection"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "RetiredValue" ADD CONSTRAINT "RetiredValue_retiredFieldId_fkey" FOREIGN KEY ("retiredFieldId") REFERENCES "RetiredField"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "RetiredValue" ADD CONSTRAINT "RetiredValue_pageVersionId_fkey" FOREIGN KEY ("pageVersionId") REFERENCES "PageVersion"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "RetiredValue" ADD CONSTRAINT "RetiredValue_itemVersionId_fkey" FOREIGN KEY ("itemVersionId") REFERENCES "CollectionItemVersion"("id") ON DELETE CASCADE ON UPDATE CASCADE;
