-- Spec 073: members-only content. Additive: every existing item is public, as it was.
CREATE TYPE "AccessMode" AS ENUM ('PUBLIC', 'RESTRICTED');

ALTER TABLE "Page" ADD COLUMN "accessMode" "AccessMode" NOT NULL DEFAULT 'PUBLIC', ADD COLUMN "accessTags" TEXT[] DEFAULT ARRAY[]::TEXT[];
ALTER TABLE "Post" ADD COLUMN "accessMode" "AccessMode" NOT NULL DEFAULT 'PUBLIC', ADD COLUMN "accessTags" TEXT[] DEFAULT ARRAY[]::TEXT[];
ALTER TABLE "CollectionItem" ADD COLUMN "accessMode" "AccessMode" NOT NULL DEFAULT 'PUBLIC', ADD COLUMN "accessTags" TEXT[] DEFAULT ARRAY[]::TEXT[];

-- The secrets a site signs visitor claims with, sealed
ALTER TABLE "Organization" ADD COLUMN "visitorAccess" JSONB;
