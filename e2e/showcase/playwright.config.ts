import { defineConfig, devices } from '@playwright/test';
import { resolve } from 'node:path';

/**
 * End-to-end tests for the local showcase (`pnpm showcase:local`). See README.md.
 * Base URLs come from lib/sites.ts (E2E_*_URL overrides). RUN_ID names the results folder.
 */
const RUN_ID = process.env.RUN_ID ?? 'dev';
const results = resolve(import.meta.dirname, 'results', RUN_ID);

export default defineConfig({
  testDir: './tests',
  outputDir: resolve(results, 'artifacts'),
  timeout: 120_000,
  expect: { timeout: 10_000 },
  fullyParallel: true,
  workers: Number(process.env.E2E_WORKERS ?? 6),
  retries: 0,
  reporter: [['list'], ['json', { outputFile: process.env.E2E_JSON ?? resolve(results, 'playwright.json') }]],
  use: {
    ...devices['Desktop Chrome'],
    channel: process.env.E2E_CHANNEL || undefined,
    // No traces or videos: they would record typed passwords. Screenshots only when a test fails.
    trace: 'off',
    video: 'off',
    screenshot: 'only-on-failure',
    actionTimeout: 15_000,
    navigationTimeout: 30_000,
  },
  projects: [
    { name: 'api', testMatch: /api\.spec\.ts/ },
    { name: 'demo-marking', testMatch: /demo-marking\.spec\.ts/ },
    { name: 'forms', testMatch: /forms\.spec\.ts/, fullyParallel: false },
    { name: 'commerce', testMatch: /commerce\.spec\.ts/ },
    { name: 'features', testMatch: /features\.spec\.ts/ },
    { name: 'banners', testMatch: /banners\.spec\.ts/ },
    { name: 'social', testMatch: /social\.spec\.ts/ },
    { name: 'media', testMatch: /media\.spec\.ts/ },
    // Run after `forms` (scripts/run.mjs runs it as a second pass) so the entries show this run's submissions
    { name: 'admin', testMatch: /admin\.spec\.ts/, fullyParallel: false },
    { name: 'a11y', testMatch: /a11y\.spec\.ts/ },
    { name: 'crawl', testMatch: /crawl\.spec\.ts/, timeout: 40 * 60_000 },
  ],
});
