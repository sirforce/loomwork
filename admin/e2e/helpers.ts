import { expect, type Page } from '@playwright/test';

/** Make sure a tenant and environment are active (the bootstrap creates "Demo"). */
export async function useEnvironment(page: Page, environment: 'Development' | 'Staging' | 'Production' = 'Development') {
  const tenants = await (await page.request.get('/api/session/tenants')).json();
  const list = tenants.tenants ?? tenants.data ?? tenants;
  const demo = list.find((t: { name: string }) => t.name === 'Demo') ?? list[0];
  const envs = demo.environments ?? (await (await page.request.get(`/api/tenants/${demo.id}/environments`)).json()).environments;
  const env = envs.find((e: { name: string }) => e.name === environment);
  const res = await page.request.post('/api/session/switch', { data: { tenantId: demo.id, environmentId: env.id } });
  expect(res.ok()).toBeTruthy();
  return { tenantId: demo.id as string, environmentId: env.id as string };
}

export async function overviewCounts(page: Page) {
  const res = await page.request.get('/api/cms/admin/overview/');
  expect(res.ok()).toBeTruthy();
  return (await res.json()).data.counts;
}
