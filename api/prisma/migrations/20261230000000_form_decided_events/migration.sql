-- Spec 068: two more webhook events. Additive: new enum values only.
ALTER TYPE "WebhookEvent" ADD VALUE IF NOT EXISTS 'FORM_SUBMISSION_DECIDED';
ALTER TYPE "WebhookEvent" ADD VALUE IF NOT EXISTS 'FORM_SUBMISSION_CHANGES_REQUESTED';
