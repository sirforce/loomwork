/**
 * Sign in over HTTP (never through the login form) and hand back a storage state for a fresh recording
 * context. Also remembers the super admin's active tenant/environment, because switching tenant changes every
 * session of that user (including a browser the owner is using): `restoreActive()` puts it back.
 */
import { request } from '@playwright/test';
import { chmodSync, existsSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { ADMIN_URL, WORK_DIR } from './config.mjs';
import { ADMIN_EMAIL, VISITOR_EMAIL, adminPassword, visitorPassword } from './secrets.mjs';

export async function signIn(who = 'admin') {
  const email = who === 'admin' ? ADMIN_EMAIL : VISITOR_EMAIL;
  const password = who === 'admin' ? adminPassword() : visitorPassword();
  if (!password) throw new Error(`no ${who} password: provide .showcase/local-stack.env or E2E_${who.toUpperCase()}_PASSWORD`);
  const api = await request.newContext({ baseURL: ADMIN_URL, extraHTTPHeaders: { origin: ADMIN_URL } });
  const res = await api.post('/api/auth/sign-in/email', { data: { email, password } });
  if (!res.ok()) throw new Error(`${who} sign-in failed: HTTP ${res.status()}`);
  return api;
}

export async function context(api) {
  const r = await api.get('/api/session/context');
  if (!r.ok()) return null;
  const j = await r.json();
  return {
    tenantId: j.tenant?.id ?? null,
    environmentId: j.environment?.id ?? null,
    tenantSlug: j.tenant?.slug,
    environment: j.environment?.name,
  };
}

export async function tenants(api) {
  return (await (await api.get('/api/session/tenants')).json()).tenants ?? [];
}

export async function useTenant(api, slug, environment = 'Production') {
  const t = (await tenants(api)).find((x) => x.slug === slug);
  if (!t) throw new Error(`tenant ${slug} not visible`);
  const envs = (await (await api.get(`/api/tenants/${t.id}/environments`)).json()).environments;
  const env = envs.find((e) => e.name === environment);
  if (!env) throw new Error(`no ${environment} environment in ${slug}`);
  const r = await api.post('/api/session/switch', { data: { tenantId: t.id, environmentId: env.id } });
  if (!r.ok()) throw new Error(`switch to ${slug}/${environment}: HTTP ${r.status()}`);
  return { tenant: t, environmentId: env.id };
}

/**
 * Headers for a write through the Admin proxies: they refuse writes that don't name the environment the caller
 * means (X-Loomwork-Environment), so a switch in another tab or browser can't redirect them.
 */
export const envHeaders = (environmentId) => ({ 'X-Loomwork-Environment': environmentId });

export async function restoreActive(api, saved) {
  if (!saved?.tenantId) return;
  await api.post('/api/session/switch', { data: { tenantId: saved.tenantId, environmentId: saved.environmentId } });
}

/**
 * Sign in once per run and reuse the session for every video (each sign-in is an audit entry).
 * Returns { api, state, saved } where `saved` is the active tenant/environment to restore at the end.
 */
const sessions = new Map();
export async function session(who = 'admin') {
  if (!sessions.has(who)) {
    // The session cookie is kept in .work/ (gitignored, owner-only) between runs: sign-ins are rate limited
    const file = resolve(WORK_DIR, `session-${who}.json`);
    let api = null;
    if (existsSync(file)) {
      const reused = await request.newContext({ baseURL: ADMIN_URL, extraHTTPHeaders: { origin: ADMIN_URL }, storageState: file });
      if ((await reused.get('/api/session/context')).ok()) api = reused;
      else await reused.dispose();
    }
    if (!api) {
      api = await signIn(who);
      mkdirSync(WORK_DIR, { recursive: true });
      await api.storageState({ path: file });
      chmodSync(file, 0o600);
    }
    const saved = await context(api);
    sessions.set(who, { api, saved, state: await api.storageState() });
  }
  return sessions.get(who);
}

export async function endSessions() {
  for (const { api, saved } of sessions.values()) {
    await restoreActive(api, saved).catch(() => {});
    await api.dispose();
  }
  sessions.clear();
}
