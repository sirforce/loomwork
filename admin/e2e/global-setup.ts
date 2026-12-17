import { chromium, type FullConfig } from '@playwright/test';
import { mkdirSync } from 'node:fs';

/** Sign in once through the real login form and save the session for every test. */
export default async function globalSetup(config: FullConfig) {
  const baseURL = config.projects[0]!.use.baseURL!;
  const email = process.env.E2E_ADMIN_EMAIL ?? 'e2e-admin@loomwork.local';
  const password = process.env.E2E_ADMIN_PASSWORD ?? 'e2e-password-not-secret-123';

  mkdirSync('e2e/.auth', { recursive: true });
  const browser = await chromium.launch();
  const page = await browser.newPage({ baseURL });
  await page.goto('/login');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.waitForURL((url) => !url.pathname.startsWith('/login'), { timeout: 30_000 });
  await page.context().storageState({ path: 'e2e/.auth/admin.json' });
  await browser.close();
}
