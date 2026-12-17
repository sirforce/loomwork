-- Spec 063: media credit and licence fields (additive, nullable)
ALTER TABLE "Media" ADD COLUMN "credit" TEXT,
ADD COLUMN "creator" TEXT,
ADD COLUMN "creatorUrl" TEXT,
ADD COLUMN "license" TEXT,
ADD COLUMN "licenseUrl" TEXT,
ADD COLUMN "acquireLicensePage" TEXT;
