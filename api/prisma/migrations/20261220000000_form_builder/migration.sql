-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "WebhookEvent" ADD VALUE 'FORM_SUBMISSION_CREATED';
ALTER TYPE "WebhookEvent" ADD VALUE 'FORM_SUBMISSION_UPDATED';
ALTER TYPE "WebhookEvent" ADD VALUE 'FORM_SUBMISSION_STATUS_CHANGED';
ALTER TYPE "WebhookEvent" ADD VALUE 'FORM_SUBMISSION_DISPOSITION_SET';
ALTER TYPE "WebhookEvent" ADD VALUE 'FORM_SUBMISSION_ASSIGNED';
ALTER TYPE "WebhookEvent" ADD VALUE 'FORM_SUBMISSION_REVIEW_REQUESTED';
ALTER TYPE "WebhookEvent" ADD VALUE 'FORM_SUBMISSION_APPROVED';
ALTER TYPE "WebhookEvent" ADD VALUE 'FORM_SUBMISSION_REJECTED';
ALTER TYPE "WebhookEvent" ADD VALUE 'FORM_SUBMISSION_NOTE_ADDED';
ALTER TYPE "WebhookEvent" ADD VALUE 'FORM_PIPELINE_STEP_FAILED';
ALTER TYPE "WebhookEvent" ADD VALUE 'FORM_PUBLISHED';
ALTER TYPE "WebhookEvent" ADD VALUE 'FORM_CLOSED';
ALTER TYPE "WebhookEvent" ADD VALUE 'FORM_ALL';

-- AlterTable
ALTER TABLE "FormSubmission" ADD COLUMN     "answers" JSONB NOT NULL DEFAULT '{}',
ADD COLUMN     "assignee" TEXT,
ADD COLUMN     "disposition" TEXT,
ADD COLUMN     "dueAt" TIMESTAMP(3),
ADD COLUMN     "ending" TEXT,
ADD COLUMN     "formId" TEXT,
ADD COLUMN     "hidden" JSONB NOT NULL DEFAULT '{}',
ADD COLUMN     "meta" JSONB NOT NULL DEFAULT '{}',
ADD COLUMN     "partial" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "pipeline" JSONB NOT NULL DEFAULT '{}',
ADD COLUMN     "read" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "score" DOUBLE PRECISION,
ADD COLUMN     "spam" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "spamReason" TEXT,
ADD COLUMN     "starred" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "status" TEXT NOT NULL DEFAULT 'new',
ADD COLUMN     "tags" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN     "version" INTEGER,
ALTER COLUMN "email" DROP NOT NULL,
ALTER COLUMN "message" SET DEFAULT '';

-- AlterTable
ALTER TABLE "Webhook" ADD COLUMN     "includeAnswers" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "Form" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "status" TEXT NOT NULL DEFAULT 'draft',
    "definition" JSONB NOT NULL DEFAULT '{"version":1,"fields":[]}',
    "settings" JSONB NOT NULL DEFAULT '{}',
    "publishedVersion" INTEGER,
    "responseCount" INTEGER NOT NULL DEFAULT 0,
    "lastResponseAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Form_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FormVersion" (
    "id" TEXT NOT NULL,
    "formId" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "definition" JSONB NOT NULL,
    "publishedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FormVersion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FormSubmissionEvent" (
    "id" TEXT NOT NULL,
    "submissionId" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "actor" TEXT NOT NULL,
    "data" JSONB NOT NULL DEFAULT '{}',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FormSubmissionEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FormStat" (
    "id" TEXT NOT NULL,
    "formId" TEXT NOT NULL,
    "day" DATE NOT NULL,
    "views" INTEGER NOT NULL DEFAULT 0,
    "starts" INTEGER NOT NULL DEFAULT 0,
    "submissions" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "FormStat_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FormDraft" (
    "id" TEXT NOT NULL,
    "formId" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "answers" JSONB NOT NULL DEFAULT '{}',
    "hidden" JSONB NOT NULL DEFAULT '{}',
    "step" TEXT,
    "submissionId" TEXT,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FormDraft_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Form_organizationId_key_key" ON "Form"("organizationId", "key");

-- CreateIndex
CREATE UNIQUE INDEX "FormVersion_formId_version_key" ON "FormVersion"("formId", "version");

-- CreateIndex
CREATE INDEX "FormSubmissionEvent_submissionId_createdAt_idx" ON "FormSubmissionEvent"("submissionId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "FormStat_formId_day_key" ON "FormStat"("formId", "day");

-- CreateIndex
CREATE UNIQUE INDEX "FormDraft_tokenHash_key" ON "FormDraft"("tokenHash");

-- CreateIndex
CREATE INDEX "FormDraft_formId_expiresAt_idx" ON "FormDraft"("formId", "expiresAt");

-- CreateIndex
CREATE INDEX "FormSubmission_formId_createdAt_idx" ON "FormSubmission"("formId", "createdAt");

-- AddForeignKey
ALTER TABLE "Form" ADD CONSTRAINT "Form_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FormVersion" ADD CONSTRAINT "FormVersion_formId_fkey" FOREIGN KEY ("formId") REFERENCES "Form"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FormSubmission" ADD CONSTRAINT "FormSubmission_formId_fkey" FOREIGN KEY ("formId") REFERENCES "Form"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FormSubmissionEvent" ADD CONSTRAINT "FormSubmissionEvent_submissionId_fkey" FOREIGN KEY ("submissionId") REFERENCES "FormSubmission"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FormStat" ADD CONSTRAINT "FormStat_formId_fkey" FOREIGN KEY ("formId") REFERENCES "Form"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FormDraft" ADD CONSTRAINT "FormDraft_formId_fkey" FOREIGN KEY ("formId") REFERENCES "Form"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FormDraft" ADD CONSTRAINT "FormDraft_submissionId_fkey" FOREIGN KEY ("submissionId") REFERENCES "FormSubmission"("id") ON DELETE SET NULL ON UPDATE CASCADE;

