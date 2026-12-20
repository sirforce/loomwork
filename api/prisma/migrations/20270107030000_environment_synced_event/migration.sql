-- Spec 078: one webhook event per sync into an environment
ALTER TYPE "WebhookEvent" ADD VALUE 'ENVIRONMENT_SYNCED';
