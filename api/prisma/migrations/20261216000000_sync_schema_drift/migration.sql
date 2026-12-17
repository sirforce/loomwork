-- CreateEnum
CREATE TYPE "VersionStatus" AS ENUM ('DRAFT', 'PUBLISHED', 'RESTORED', 'SUPERSEDED');

-- CreateEnum
CREATE TYPE "ContentType" AS ENUM ('PAGE', 'POST', 'COLLECTION_ITEM');

-- CreateEnum
CREATE TYPE "ScheduleType" AS ENUM ('ONE_TIME', 'RECURRING', 'EMBARGO');

-- CreateEnum
CREATE TYPE "ScheduleStatus" AS ENUM ('PENDING', 'ACTIVE', 'INACTIVE', 'COMPLETED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "WorkflowStatus" AS ENUM ('IN_PROGRESS', 'APPROVED', 'REJECTED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "WorkflowAction" AS ENUM ('SUBMIT', 'APPROVE', 'REJECT', 'REQUEST_CHANGES', 'SKIP', 'REASSIGN', 'CANCEL');

-- CreateEnum
CREATE TYPE "PreviewAccessType" AS ENUM ('PUBLIC', 'LOGIN_REQUIRED', 'EMAIL_ALLOWLIST');

-- CreateEnum
CREATE TYPE "PreviewFeedback" AS ENUM ('APPROVED', 'CHANGES_REQUESTED', 'NEUTRAL');

-- CreateEnum
CREATE TYPE "BulkOperationType" AS ENUM ('PUBLISH', 'UNPUBLISH', 'DELETE', 'HARD_DELETE', 'UPDATE_FIELDS', 'ADD_TAGS', 'REMOVE_TAGS', 'ADD_CATEGORIES', 'CHANGE_AUTHOR', 'EXPORT', 'DUPLICATE', 'MOVE_LOCALE', 'WORKFLOW_SUBMIT');

-- CreateEnum
CREATE TYPE "BulkOperationStatus" AS ENUM ('PENDING', 'IN_PROGRESS', 'COMPLETED', 'FAILED', 'CANCELLED', 'PARTIALLY_COMPLETED');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "WebhookEvent" ADD VALUE 'CONTENT_SCHEDULED';
ALTER TYPE "WebhookEvent" ADD VALUE 'CONTENT_SCHEDULE_EXECUTED';
ALTER TYPE "WebhookEvent" ADD VALUE 'CONTENT_SCHEDULE_CANCELLED';
ALTER TYPE "WebhookEvent" ADD VALUE 'WORKFLOW_STARTED';
ALTER TYPE "WebhookEvent" ADD VALUE 'WORKFLOW_STAGE_CHANGED';
ALTER TYPE "WebhookEvent" ADD VALUE 'WORKFLOW_APPROVED';
ALTER TYPE "WebhookEvent" ADD VALUE 'WORKFLOW_REJECTED';
ALTER TYPE "WebhookEvent" ADD VALUE 'WORKFLOW_CANCELLED';

-- DropIndex
DROP INDEX "Media_publicId_idx";

-- DropIndex
DROP INDEX "User_email_organizationId_key";

-- AlterTable
ALTER TABLE "CollectionItem" ADD COLUMN     "numericId" INTEGER NOT NULL;

-- AlterTable
ALTER TABLE "CollectionItemVersion" ADD COLUMN     "changeSummary" TEXT,
ADD COLUMN     "changedFields" TEXT[],
ADD COLUMN     "status" "VersionStatus" NOT NULL DEFAULT 'DRAFT',
ADD COLUMN     "versionNumber" INTEGER NOT NULL DEFAULT 1;

-- AlterTable
ALTER TABLE "Media" DROP COLUMN "publicId",
ADD COLUMN     "storageKey" TEXT NOT NULL;

-- AlterTable
ALTER TABLE "Organization" ADD COLUMN     "collectionItemCounter" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "PageVersion" ADD COLUMN     "changeSummary" TEXT,
ADD COLUMN     "changedFields" TEXT[],
ADD COLUMN     "status" "VersionStatus" NOT NULL DEFAULT 'DRAFT',
ADD COLUMN     "versionNumber" INTEGER NOT NULL DEFAULT 1;

-- AlterTable
ALTER TABLE "PostVersion" ADD COLUMN     "changeSummary" TEXT,
ADD COLUMN     "changedFields" TEXT[],
ADD COLUMN     "featuredImageAlt" TEXT,
ADD COLUMN     "status" "VersionStatus" NOT NULL DEFAULT 'DRAFT',
ADD COLUMN     "versionNumber" INTEGER NOT NULL DEFAULT 1,
ALTER COLUMN "body" SET DEFAULT '';

-- AlterTable
ALTER TABLE "User" DROP COLUMN "passwordHash",
ADD COLUMN     "isActive" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "lastLoginAt" TIMESTAMP(3),
ADD COLUMN     "name" TEXT NOT NULL,
ADD COLUMN     "password" TEXT NOT NULL;

-- CreateTable
CREATE TABLE "ContentSchedule" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "contentType" "ContentType" NOT NULL,
    "contentId" TEXT NOT NULL,
    "scheduleType" "ScheduleType" NOT NULL,
    "publishAt" TIMESTAMP(3),
    "unpublishAt" TIMESTAMP(3),
    "recurringRule" JSONB,
    "windowStart" TEXT,
    "windowEnd" TEXT,
    "timezone" TEXT NOT NULL DEFAULT 'UTC',
    "status" "ScheduleStatus" NOT NULL DEFAULT 'PENDING',
    "lastExecutedAt" TIMESTAMP(3),
    "nextExecutionAt" TIMESTAMP(3),
    "executionCount" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ContentSchedule_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WorkflowDefinition" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "contentTypes" "ContentType"[],
    "isDefault" BOOLEAN NOT NULL DEFAULT false,
    "stages" JSONB NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WorkflowDefinition_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WorkflowInstance" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "contentType" "ContentType" NOT NULL,
    "contentId" TEXT NOT NULL,
    "workflowId" TEXT NOT NULL,
    "currentStageId" TEXT NOT NULL,
    "status" "WorkflowStatus" NOT NULL,
    "assignedToId" TEXT,
    "assignedToRole" "UserRole",
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completedAt" TIMESTAMP(3),

    CONSTRAINT "WorkflowInstance_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WorkflowHistory" (
    "id" TEXT NOT NULL,
    "instanceId" TEXT NOT NULL,
    "fromStageId" TEXT,
    "toStageId" TEXT NOT NULL,
    "action" "WorkflowAction" NOT NULL,
    "actorId" TEXT NOT NULL,
    "comment" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WorkflowHistory_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PreviewLink" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "contentType" "ContentType" NOT NULL,
    "contentId" TEXT NOT NULL,
    "versionNumber" INTEGER,
    "accessType" "PreviewAccessType" NOT NULL,
    "allowedEmails" TEXT[],
    "password" TEXT,
    "token" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3),
    "workflowStageId" TEXT,
    "viewCount" INTEGER NOT NULL DEFAULT 0,
    "lastViewedAt" TIMESTAMP(3),
    "title" TEXT,
    "message" TEXT,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PreviewLink_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PreviewView" (
    "id" TEXT NOT NULL,
    "previewLinkId" TEXT NOT NULL,
    "viewerEmail" TEXT,
    "viewerUserId" TEXT,
    "viewerIp" TEXT,
    "feedback" "PreviewFeedback",
    "feedbackComment" TEXT,
    "viewedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PreviewView_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PreviewVerificationCode" (
    "id" TEXT NOT NULL,
    "previewLinkId" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "usedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PreviewVerificationCode_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BulkOperation" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "operation" "BulkOperationType" NOT NULL,
    "contentType" "ContentType" NOT NULL,
    "contentIds" TEXT[],
    "parameters" JSONB,
    "status" "BulkOperationStatus" NOT NULL DEFAULT 'PENDING',
    "totalItems" INTEGER NOT NULL,
    "processedItems" INTEGER NOT NULL DEFAULT 0,
    "successCount" INTEGER NOT NULL DEFAULT 0,
    "failureCount" INTEGER NOT NULL DEFAULT 0,
    "results" JSONB,
    "errorMessage" TEXT,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "startedAt" TIMESTAMP(3),
    "completedAt" TIMESTAMP(3),

    CONSTRAINT "BulkOperation_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ContentSchedule_organizationId_idx" ON "ContentSchedule"("organizationId");

-- CreateIndex
CREATE INDEX "ContentSchedule_nextExecutionAt_idx" ON "ContentSchedule"("nextExecutionAt");

-- CreateIndex
CREATE INDEX "ContentSchedule_status_idx" ON "ContentSchedule"("status");

-- CreateIndex
CREATE UNIQUE INDEX "ContentSchedule_contentType_contentId_organizationId_key" ON "ContentSchedule"("contentType", "contentId", "organizationId");

-- CreateIndex
CREATE INDEX "WorkflowDefinition_organizationId_isActive_idx" ON "WorkflowDefinition"("organizationId", "isActive");

-- CreateIndex
CREATE UNIQUE INDEX "WorkflowDefinition_organizationId_name_key" ON "WorkflowDefinition"("organizationId", "name");

-- CreateIndex
CREATE INDEX "WorkflowInstance_organizationId_idx" ON "WorkflowInstance"("organizationId");

-- CreateIndex
CREATE INDEX "WorkflowInstance_status_idx" ON "WorkflowInstance"("status");

-- CreateIndex
CREATE INDEX "WorkflowInstance_assignedToId_idx" ON "WorkflowInstance"("assignedToId");

-- CreateIndex
CREATE INDEX "WorkflowInstance_currentStageId_idx" ON "WorkflowInstance"("currentStageId");

-- CreateIndex
CREATE UNIQUE INDEX "WorkflowInstance_contentType_contentId_organizationId_key" ON "WorkflowInstance"("contentType", "contentId", "organizationId");

-- CreateIndex
CREATE INDEX "WorkflowHistory_instanceId_idx" ON "WorkflowHistory"("instanceId");

-- CreateIndex
CREATE INDEX "WorkflowHistory_createdAt_idx" ON "WorkflowHistory"("createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "PreviewLink_token_key" ON "PreviewLink"("token");

-- CreateIndex
CREATE INDEX "PreviewLink_token_idx" ON "PreviewLink"("token");

-- CreateIndex
CREATE INDEX "PreviewLink_organizationId_idx" ON "PreviewLink"("organizationId");

-- CreateIndex
CREATE INDEX "PreviewLink_contentType_contentId_idx" ON "PreviewLink"("contentType", "contentId");

-- CreateIndex
CREATE INDEX "PreviewLink_expiresAt_idx" ON "PreviewLink"("expiresAt");

-- CreateIndex
CREATE INDEX "PreviewView_previewLinkId_idx" ON "PreviewView"("previewLinkId");

-- CreateIndex
CREATE INDEX "PreviewView_viewerEmail_idx" ON "PreviewView"("viewerEmail");

-- CreateIndex
CREATE INDEX "PreviewVerificationCode_previewLinkId_email_idx" ON "PreviewVerificationCode"("previewLinkId", "email");

-- CreateIndex
CREATE INDEX "PreviewVerificationCode_expiresAt_idx" ON "PreviewVerificationCode"("expiresAt");

-- CreateIndex
CREATE INDEX "BulkOperation_organizationId_idx" ON "BulkOperation"("organizationId");

-- CreateIndex
CREATE INDEX "BulkOperation_status_idx" ON "BulkOperation"("status");

-- CreateIndex
CREATE INDEX "BulkOperation_createdAt_idx" ON "BulkOperation"("createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "CollectionItem_organizationId_numericId_key" ON "CollectionItem"("organizationId", "numericId");

-- CreateIndex
CREATE INDEX "CollectionItemVersion_collectionItemId_locale_versionNumber_idx" ON "CollectionItemVersion"("collectionItemId", "locale", "versionNumber");

-- CreateIndex
CREATE UNIQUE INDEX "CollectionItemVersion_collectionItemId_locale_versionNumber_key" ON "CollectionItemVersion"("collectionItemId", "locale", "versionNumber");

-- CreateIndex
CREATE INDEX "Media_storageKey_idx" ON "Media"("storageKey");

-- CreateIndex
CREATE INDEX "PageVersion_pageId_locale_versionNumber_idx" ON "PageVersion"("pageId", "locale", "versionNumber");

-- CreateIndex
CREATE UNIQUE INDEX "PageVersion_pageId_locale_versionNumber_key" ON "PageVersion"("pageId", "locale", "versionNumber");

-- CreateIndex
CREATE INDEX "PostVersion_postId_locale_versionNumber_idx" ON "PostVersion"("postId", "locale", "versionNumber");

-- CreateIndex
CREATE UNIQUE INDEX "PostVersion_postId_locale_versionNumber_key" ON "PostVersion"("postId", "locale", "versionNumber");

-- CreateIndex
CREATE UNIQUE INDEX "User_email_key" ON "User"("email");

-- CreateIndex
CREATE INDEX "User_email_idx" ON "User"("email");

-- AddForeignKey
ALTER TABLE "ContentSchedule" ADD CONSTRAINT "ContentSchedule_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WorkflowDefinition" ADD CONSTRAINT "WorkflowDefinition_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WorkflowInstance" ADD CONSTRAINT "WorkflowInstance_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WorkflowInstance" ADD CONSTRAINT "WorkflowInstance_workflowId_fkey" FOREIGN KEY ("workflowId") REFERENCES "WorkflowDefinition"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WorkflowInstance" ADD CONSTRAINT "WorkflowInstance_assignedToId_fkey" FOREIGN KEY ("assignedToId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WorkflowHistory" ADD CONSTRAINT "WorkflowHistory_instanceId_fkey" FOREIGN KEY ("instanceId") REFERENCES "WorkflowInstance"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WorkflowHistory" ADD CONSTRAINT "WorkflowHistory_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PreviewLink" ADD CONSTRAINT "PreviewLink_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PreviewLink" ADD CONSTRAINT "PreviewLink_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PreviewView" ADD CONSTRAINT "PreviewView_previewLinkId_fkey" FOREIGN KEY ("previewLinkId") REFERENCES "PreviewLink"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PreviewView" ADD CONSTRAINT "PreviewView_viewerUserId_fkey" FOREIGN KEY ("viewerUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BulkOperation" ADD CONSTRAINT "BulkOperation_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BulkOperation" ADD CONSTRAINT "BulkOperation_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

