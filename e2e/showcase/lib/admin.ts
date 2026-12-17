/**
 * The Admin UI's API, signed in as the super admin or the demo visitor (credentials from lib/secrets).
 *
 * Note: switching tenant (`/api/session/switch`) updates every session of that user, including one in a
 * browser someone is using. Tests that switch run serially.
 */
import { request as pwRequest, type APIRequestContext } from '@playwright/test';
import { ADMIN_URL } from './sites';
import { ADMIN_EMAIL, VISITOR_EMAIL, adminPassword, visitorPassword } from './secrets';

export async function signIn(who: 'admin' | 'visitor'): Promise<APIRequestContext> {
  const email = who === 'admin' ? ADMIN_EMAIL : VISITOR_EMAIL;
  const password = who === 'admin' ? adminPassword() : visitorPassword();
  if (!password) throw new Error(`no ${who} password (set E2E_${who.toUpperCase()}_PASSWORD or provide .showcase/local-stack.env)`);
  const ctx = await pwRequest.newContext({ baseURL: ADMIN_URL, extraHTTPHeaders: { origin: ADMIN_URL } });
  const res = await ctx.post('/api/auth/sign-in/email', { data: { email, password } });
  if (!res.ok()) throw new Error(`${who} sign-in failed: HTTP ${res.status()}`);
  return ctx;
}

export interface Tenant {
  id: string;
  name: string;
  slug: string;
}

export async function tenants(api: APIRequestContext): Promise<Tenant[]> {
  const r = await api.get('/api/session/tenants');
  const j = await r.json();
  return j.tenants ?? [];
}

export async function useTenant(api: APIRequestContext, slug: string, environment = 'Production') {
  const t = (await tenants(api)).find((x) => x.slug === slug);
  if (!t) throw new Error(`tenant ${slug} not visible to this user`);
  const envs = (await (await api.get(`/api/tenants/${t.id}/environments`)).json()).environments as { id: string; name: string }[];
  const env = envs.find((e) => e.name === environment);
  if (!env) throw new Error(`no ${environment} environment in ${slug}`);
  const r = await api.post('/api/session/switch', { data: { tenantId: t.id, environmentId: env.id } });
  if (!r.ok()) throw new Error(`switch to ${slug}/${environment}: HTTP ${r.status()}`);
  return { tenant: t, environmentId: env.id };
}

export interface FormSummary {
  id: string;
  key: string;
  response_count: number;
}

export async function forms(api: APIRequestContext): Promise<FormSummary[]> {
  const r = await api.get('/api/forms?page_size=100');
  if (!r.ok()) throw new Error(`GET /api/forms: HTTP ${r.status()}`);
  return (await r.json()).data ?? [];
}

/** Total submissions of a form (all statuses; `spam: true` counts only those marked as spam). */
export async function submissionCount(api: APIRequestContext, key: string, opts: { spam?: boolean } = {}): Promise<number> {
  const f = (await forms(api)).find((x) => x.key === key);
  if (!f) throw new Error(`form ${key} not found`);
  const r = await api.get(`/api/forms/${f.id}/submissions?page_size=1${opts.spam ? '&spam=true' : ''}`);
  if (!r.ok()) throw new Error(`GET submissions: HTTP ${r.status()}`);
  const j = await r.json();
  return j.meta?.count ?? j.meta?.total ?? (j.data ?? []).length;
}
