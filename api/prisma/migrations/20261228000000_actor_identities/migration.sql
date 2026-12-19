-- Spec 051: who did something is recorded as a stored actor ({ type, id, email? }), not as a foreign key to the
-- API's own "User" table. The people who use workflow, bulk operations and preview links sign in to the Admin
-- UI, whose users live in another database.
--
-- The old columns are dropped after their values are copied into the JSON, so nothing is lost: the id (and the
-- email, where the user row still exists) is in the new column. These tables have never been written in any
-- installation (their routes were not registered before this change); the backfill is here for completeness.

-- WorkflowHistory.actorId -> actor
ALTER TABLE "WorkflowHistory" ADD COLUMN "actor" JSONB;
UPDATE "WorkflowHistory" h
   SET "actor" = jsonb_strip_nulls(jsonb_build_object('type', 'admin_user', 'id', h."actorId", 'email', u."email"))
  FROM "User" u WHERE u."id" = h."actorId";
UPDATE "WorkflowHistory" SET "actor" = jsonb_build_object('type', 'system', 'id', COALESCE("actorId", 'unknown')) WHERE "actor" IS NULL;
ALTER TABLE "WorkflowHistory" ALTER COLUMN "actor" SET NOT NULL;
ALTER TABLE "WorkflowHistory" DROP CONSTRAINT IF EXISTS "WorkflowHistory_actorId_fkey";
ALTER TABLE "WorkflowHistory" DROP COLUMN "actorId";

-- WorkflowInstance.assignedToId stays as a plain column (indexed); the person is described in assignedTo
ALTER TABLE "WorkflowInstance" DROP CONSTRAINT IF EXISTS "WorkflowInstance_assignedToId_fkey";
ALTER TABLE "WorkflowInstance" ADD COLUMN "assignedTo" JSONB;
UPDATE "WorkflowInstance" i
   SET "assignedTo" = jsonb_strip_nulls(jsonb_build_object('id', i."assignedToId", 'email', u."email"))
  FROM "User" u WHERE u."id" = i."assignedToId";
UPDATE "WorkflowInstance" SET "assignedTo" = jsonb_build_object('id', "assignedToId") WHERE "assignedToId" IS NOT NULL AND "assignedTo" IS NULL;
ALTER TABLE "WorkflowInstance" ADD COLUMN "startedBy" JSONB NOT NULL DEFAULT '{"type":"system","id":"unknown"}';
ALTER TABLE "WorkflowInstance" ADD COLUMN "stageEnteredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;
UPDATE "WorkflowInstance" SET "stageEnteredAt" = "startedAt";
ALTER TABLE "WorkflowInstance" ADD COLUMN "changesRequested" BOOLEAN NOT NULL DEFAULT false;

-- One workflow in progress per item. The old unique index covered every status, so an item that had been
-- through review once could never be reviewed again.
DROP INDEX IF EXISTS "WorkflowInstance_contentType_contentId_organizationId_key";
CREATE INDEX "WorkflowInstance_organizationId_contentType_contentId_idx" ON "WorkflowInstance"("organizationId", "contentType", "contentId");
CREATE UNIQUE INDEX "WorkflowInstance_one_in_progress" ON "WorkflowInstance"("organizationId", "contentType", "contentId") WHERE "status" = 'IN_PROGRESS';

-- PreviewLink.createdById -> createdBy
ALTER TABLE "PreviewLink" ADD COLUMN "createdBy" JSONB;
UPDATE "PreviewLink" l
   SET "createdBy" = jsonb_strip_nulls(jsonb_build_object('type', 'admin_user', 'id', l."createdById", 'email', u."email"))
  FROM "User" u WHERE u."id" = l."createdById";
UPDATE "PreviewLink" SET "createdBy" = jsonb_build_object('type', 'system', 'id', COALESCE("createdById", 'unknown')) WHERE "createdBy" IS NULL;
ALTER TABLE "PreviewLink" ALTER COLUMN "createdBy" SET NOT NULL;
ALTER TABLE "PreviewLink" DROP CONSTRAINT IF EXISTS "PreviewLink_createdById_fkey";
ALTER TABLE "PreviewLink" DROP COLUMN "createdById";

ALTER TABLE "PreviewLink" ADD COLUMN "locale" TEXT;
ALTER TABLE "PreviewLink" ADD COLUMN "passwordFailures" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "PreviewLink" ADD COLUMN "passwordLockedUntil" TIMESTAMP(3);
-- Passwords were stored as typed. A link that had one stops opening until it is given a new one.
UPDATE "PreviewLink" SET "password" = '!' WHERE "password" IS NOT NULL AND "password" NOT LIKE '$2%';

-- PreviewView.viewerUserId -> viewer. Viewer addresses were collected "for analytics" and never read: dropped.
ALTER TABLE "PreviewView" DROP COLUMN "viewerIp";
ALTER TABLE "PreviewView" ADD COLUMN "viewer" JSONB;
UPDATE "PreviewView" v
   SET "viewer" = jsonb_strip_nulls(jsonb_build_object('type', 'admin_user', 'id', v."viewerUserId", 'email', u."email"))
  FROM "User" u WHERE u."id" = v."viewerUserId";
UPDATE "PreviewView" SET "viewer" = jsonb_build_object('type', 'admin_user', 'id', "viewerUserId") WHERE "viewerUserId" IS NOT NULL AND "viewer" IS NULL;
ALTER TABLE "PreviewView" DROP CONSTRAINT IF EXISTS "PreviewView_viewerUserId_fkey";
ALTER TABLE "PreviewView" DROP COLUMN "viewerUserId";

-- Verification codes were stored as sent. Codes in flight are dropped: they last ten minutes, and a code that
-- was stored in clear should not be honoured.
DELETE FROM "PreviewVerificationCode";
ALTER TABLE "PreviewVerificationCode" DROP COLUMN "code";
ALTER TABLE "PreviewVerificationCode" ADD COLUMN "codeHash" TEXT NOT NULL;
ALTER TABLE "PreviewVerificationCode" ADD COLUMN "attempts" INTEGER NOT NULL DEFAULT 0;

-- BulkOperation.createdById -> createdBy
ALTER TABLE "BulkOperation" ADD COLUMN "createdBy" JSONB;
UPDATE "BulkOperation" b
   SET "createdBy" = jsonb_strip_nulls(jsonb_build_object('type', 'admin_user', 'id', b."createdById", 'email', u."email"))
  FROM "User" u WHERE u."id" = b."createdById";
UPDATE "BulkOperation" SET "createdBy" = jsonb_build_object('type', 'system', 'id', COALESCE("createdById", 'unknown')) WHERE "createdBy" IS NULL;
ALTER TABLE "BulkOperation" ALTER COLUMN "createdBy" SET NOT NULL;
ALTER TABLE "BulkOperation" DROP CONSTRAINT IF EXISTS "BulkOperation_createdById_fkey";
ALTER TABLE "BulkOperation" DROP COLUMN "createdById";

-- Webhooks can subscribe to every workflow event at once, as they can for pages, posts, forms and orders
ALTER TYPE "WebhookEvent" ADD VALUE IF NOT EXISTS 'WORKFLOW_ALL';
