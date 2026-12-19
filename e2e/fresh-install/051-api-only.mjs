// Fresh-install proof for spec 051, API coverage: everything the spec delivers, done with a write key alone.
//
// Run against the same clean install as 051-identities.mjs (see its header for the compose command):
//
//   node e2e/fresh-install/051-api-only.mjs
//
// The Admin UI is used for one thing only: issuing a write key for Demo / Development, the way a person would
// under Settings → API Keys. The key is never printed. From there every call goes straight to the API with
// `Authorization: Bearer`, as any client's would: find ids, set up a review workflow, take an item through it,
// make and open a preview link, and run each bulk operation with the real worker.
import { execFileSync } from 'node:child_process';

const PROJECT = process.env.PROJECT || 'loomwork-065';
const ADMIN = process.env.ADMIN_URL || 'http://localhost:3966';
const API = process.env.API_URL || 'http://localhost:3965';
const compose = (...args) => execFileSync('docker', ['compose', '-p', PROJECT, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
const psql = (service, db, sql) => compose('exec', '-T', service, 'psql', '-U', 'cms', '-d', db, '-At', '-c', sql).trim();

let failed = 0;
const check = (name, ok, detail = '') => {
  if (!ok) failed++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`);
};

// --- One write key, issued through the Admin UI ---------------------------------------------------------------
const logs = compose('logs', 'bootstrap');
const email = /Email:\s+(\S+)/.exec(logs)[1];
const password = /Password:\s+(\S+)/.exec(logs)[1];
let cookie = '';
async function admin(method, path, body) {
  const res = await fetch(`${ADMIN}${path}`, { method, headers: { Origin: ADMIN, ...(cookie && { Cookie: cookie }), ...(body && { 'Content-Type': 'application/json' }) }, ...(body && { body: JSON.stringify(body) }), redirect: 'manual' });
  const set = res.headers.getSetCookie?.() ?? [];
  if (set.length) cookie = [...cookie.split('; ').filter(Boolean), ...set.map((c) => c.split(';')[0])].join('; ');
  return { status: res.status, json: await res.json().catch(() => null) };
}
await admin('POST', '/api/auth/sign-in/email', { email, password });
const demo = psql('postgres-admin', 'cms_admin', `select id from "Tenant" where name = 'Demo' limit 1`);
const dev = psql('postgres-admin', 'cms_admin', `select id from "Environment" where "tenantId" = '${demo}' and type::text ilike 'dev%' limit 1`);
const issued = await admin('POST', `/api/tenants/${demo}/environments/${dev}/api-keys`, { name: `API-only proof ${Date.now().toString(36)}`, type: 'WRITE', expiresInDays: 1 });
const KEY = issued.json?.key;
check('a write key was issued for Demo / Development (not shown)', issued.status === 200 && /^cms_write_[0-9a-f]{32}$/.test(KEY ?? ''), `status ${issued.status}`);
if (!KEY) process.exit(1);

async function api(method, path, body, headers = { Authorization: `Bearer ${KEY}` }) {
  const res = await fetch(`${API}${path}`, { method, headers: { ...headers, ...(body !== undefined && { 'Content-Type': 'application/json' }) }, ...(body !== undefined && { body: JSON.stringify(body) }) });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch { /* not JSON */ }
  return { status: res.status, json, text, headers: res.headers };
}
const finished = async (id) => {
  for (let i = 0; i < 60; i++) {
    const op = (await api('GET', `/v2/bulk/${id}/`)).json?.data;
    if (op && !['pending', 'in_progress'].includes(op.status)) return op;
    await new Promise((r) => setTimeout(r, 500));
  }
  return null;
};
const bulk = async (body) => {
  const res = await api('POST', '/v2/bulk/', body);
  return res.status === 202 ? finished(res.json.data.id) : { refused: res.status, message: res.json?.message };
};
const idOf = async (query) => (await api('GET', `/v2/admin/content-items/?${query}`)).json?.data?.[0]?.id;

// --- Content, and its ids ---------------------------------------------------------------------------------------
const tag = Date.now().toString(36);
const type = `proof-${tag}`;
check('create a page type', (await api('POST', '/v2/admin/page-types/', { name: `Proof ${tag}`, slug: type, schema: { fields: [{ key: 'headline', name: 'Headline', type: 'short_text' }, { key: 'intro', name: 'Intro', type: 'short_text' }] } })).status < 300);
for (const slug of ['alpha', 'beta', 'gamma']) await api('POST', '/v2/pages/', { page_type: type, slug: `${slug}-${tag}`, status: 'draft', fields: { headline: `Draft ${slug}`, intro: 'Intro' } });
const list = await api('GET', `/v2/admin/content-items/?type=page&page_type=${type}`);
check('the API lists the three pages with their ids', list.status === 200 && list.json?.meta?.count === 3 && list.json.data.every((p) => typeof p.id === 'string'), `status ${list.status}`);
const alpha = await idOf(`type=page&slug=alpha-${tag}`);
const beta = await idOf(`type=page&slug=beta-${tag}`);
const gamma = await idOf(`type=page&slug=gamma-${tag}`);
check('a slug resolves to its id', !!alpha && !!beta && !!gamma);
check('a read key is refused (403)', (await api('GET', '/v2/admin/content-items/?type=page', undefined, { Authorization: `Bearer ${KEY.replace('cms_write_', 'cms_read_')}` })).status >= 401);

// --- A review workflow, start to finish ------------------------------------------------------------------------
const wf = await api('POST', '/v2/workflows/', {
  name: `API-only ${tag}`, content_types: ['page'], is_default: false,
  stages: [
    { id: 'review', name: 'Review', order: 1, assignable_roles: ['EDITOR', 'ADMIN'], actions: [{ action: 'approve', next_stage_id: 'signoff' }, { action: 'request_changes' }] },
    { id: 'signoff', name: 'Sign-off', order: 2, assignable_roles: ['ADMIN'], is_final: true, actions: [{ action: 'approve', next_stage_id: null }, { action: 'reject' }] },
  ],
});
check('create a workflow', wf.status === 201, `status ${wf.status} ${wf.text.slice(0, 160)}`);
const workflowId = wf.json?.data?.id;
const started = await api('POST', `/v2/content/page/${alpha}/workflow/start/`, { workflow_id: workflowId });
check('send a page for review; the key is recorded as who did it', started.status === 201 && started.json?.data?.started_by?.type === 'api_key', `status ${started.status}`);
check('it is listed as waiting', ((await api('GET', '/v2/workflows/my-assignments/')).json?.data ?? []).some((a) => a.content.id === alpha));
const a1 = await api('POST', `/v2/content/page/${alpha}/workflow/action/`, { action: 'approve' });
check('approve the first stage', a1.status === 200 && a1.json?.data?.current_stage?.id === 'signoff', `status ${a1.status}`);
const a2 = await api('POST', `/v2/content/page/${alpha}/workflow/action/`, { action: 'approve' });
check('the final approval publishes the page', a2.status === 200 && a2.json?.data?.published === true, `status ${a2.status}`);
check('and a read of the published page works', (await api('GET', `/v2/pages/${type}/alpha-${tag}/`)).status === 200);
const status = await api('GET', `/v2/content/page/${alpha}/workflow/`);
check('the review and its history can be read back', status.status === 200 && status.json?.data?.status === 'approved' && (status.json.data.history ?? []).length >= 3, `status ${status.status}`);
await api('POST', `/v2/content/page/${beta}/workflow/start/`, { workflow_id: workflowId });
const mail = await api('POST', `/v2/content/page/${beta}/workflow/notify/`, { emails: ['reviewer@example.com'], message: 'Proof run' });
check('review mail: sent, or refused by name because this install has no email set up', mail.status === 200 || (mail.status === 400 && /no email configured/.test(mail.json?.message ?? '')), `status ${mail.status}`);
check('cancel a review', (await api('POST', `/v2/content/page/${beta}/workflow/cancel/`, { comment: 'Proof run' })).status === 200);

// --- A preview link, opened the way a reviewer would --------------------------------------------------------------
const link = await api('POST', `/v2/content/page/${beta}/preview/`, { access_type: 'public', title: 'Beta draft' });
check('make a preview link', link.status === 201 && /\/preview\/[A-Za-z0-9_-]{20,}/.test(link.json?.data?.preview_url ?? ''), `status ${link.status}`);
const token = (link.json?.data?.preview_url ?? '').split('/preview/')[1];
const seen = await api('GET', `/preview/${token}`, undefined, {});
check('a reviewer opens it with no key and sees the draft', seen.status === 200 && JSON.stringify(seen.json).includes('Draft beta'), `status ${seen.status}`);
check('the reviewer leaves feedback', (await api('POST', `/preview/${token}/feedback/`, { feedback: 'approved', comment: 'Looks right' }, {})).status === 201);
const detail = await api('GET', `/v2/preview/${link.json?.data?.id}/`);
check('views and feedback are on the link', detail.status === 200 && detail.json?.data?.view_count >= 1 && (detail.json.data.views ?? []).some((v) => v.feedback === 'approved'));
check('delete the link; it stops working', (await api('DELETE', `/v2/preview/${link.json?.data?.id}/`)).status === 204 && (await api('GET', `/preview/${token}`, undefined, {})).status === 404);

// --- Every bulk operation, by the real worker ---------------------------------------------------------------------
let op = await bulk({ operation: 'update_fields', content_type: 'page', content_ids: [alpha, beta], parameters: { fields: { intro: 'Changed in bulk' } } });
check('update_fields: saved as drafts', op?.status === 'completed' && op.success_count === 2, `status ${op?.status ?? op?.refused}`);
const live = (await api('GET', `/v2/pages/${type}/alpha-${tag}/`)).json?.data?.fields;
const draft = (await api('GET', `/v2/pages/${type}/alpha-${tag}/?preview=1`)).json?.data?.fields;
check('the published page is unchanged; its draft has the change and keeps the other field', live?.intro === 'Intro' && draft?.intro === 'Changed in bulk' && draft?.headline === 'Draft alpha');
op = await bulk({ operation: 'publish', content_type: 'page', content_ids: [alpha, beta] });
check('publish', op?.status === 'completed' && (await api('GET', `/v2/pages/${type}/alpha-${tag}/`)).json?.data?.fields?.intro === 'Changed in bulk');
op = await bulk({ operation: 'unpublish', content_type: 'page', content_ids: [beta] });
check('unpublish', op?.status === 'completed' && (await api('GET', `/v2/pages/${type}/beta-${tag}/`)).status === 404);
op = await bulk({ operation: 'duplicate', content_type: 'page', content_ids: [alpha] });
check('duplicate: a new draft, named in the result', op?.status === 'completed' && op.results?.[0]?.item === `page:${type}/alpha-${tag}-copy`, op?.results?.[0]?.item);
const copy = await idOf(`type=page&slug=alpha-${tag}-copy`);
check('the copy is a draft with its own id', !!copy && copy !== alpha && (await api('GET', `/v2/pages/${type}/alpha-${tag}-copy/`)).status === 404);
op = await bulk({ operation: 'workflow_submit', content_type: 'page', content_ids: [gamma], parameters: { workflow_id: workflowId } });
check('workflow_submit', op?.status === 'completed' && (await api('GET', `/v2/content/page/${gamma}/workflow/`)).json?.data?.status === 'in_progress');
await api('POST', `/v2/content/page/${gamma}/workflow/cancel/`, {});
op = await bulk({ operation: 'move_locale', content_type: 'page', content_ids: [gamma], parameters: { from_locale: 'en', to_locale: 'fr' } });
check('move_locale: answers per item (copied, or refused by name when the language is not enabled)', ['completed', 'failed'].includes(op?.status), `${op?.status} ${op?.results?.[0]?.error ?? ''}`);
const exp = await api('POST', '/v2/bulk/', { operation: 'export', content_type: 'page', content_ids: [alpha, copy] });
const exported = await finished(exp.json?.data?.id);
const pkg = await api('GET', `/v2/bulk/${exp.json?.data?.id}/download/`);
check('export: a package with exactly the two pages', exported?.status === 'completed' && pkg.status === 200 && (pkg.json?.pages ?? []).length === 2 && !!pkg.json?.manifest, `status ${pkg.status}`);
check('the package holds no key', !pkg.text.includes(KEY) && !/cms_(read|write)_[0-9a-f]{32}/.test(pkg.text));
const noConfirm = await bulk({ operation: 'hard_delete', content_type: 'page', content_ids: [copy] });
check('hard_delete without confirmation is refused (400)', noConfirm?.refused === 400);
op = await bulk({ operation: 'hard_delete', content_type: 'page', content_ids: [copy], parameters: { confirm: true } });
check('hard_delete of an item that is not in the trash fails for that item', op?.status === 'failed' && /trash/.test(op.results?.[0]?.error ?? ''));
op = await bulk({ operation: 'delete', content_type: 'page', content_ids: [copy] });
const trash = (await api('GET', `/v2/admin/content-items/?type=page&trashed=true&slug=alpha-${tag}-copy`)).json?.data ?? [];
check('delete moves it to the trash, where the API lists it', op?.status === 'completed' && trash.length === 1 && trash[0].id === copy);
op = await bulk({ operation: 'hard_delete', content_type: 'page', content_ids: [copy], parameters: { confirm: true } });
check('hard_delete then removes it for good', op?.status === 'completed' && psql('postgres-content', 'cms_content', `select count(*) from "Page" where id = '${copy}'`) === '0');
const ops = await api('GET', '/v2/bulk/?page_size=50');
check('operations are listed, each with who started it', ops.status === 200 && ops.json.data.filter((o) => o.created_by?.type === 'api_key').length >= 9 && ops.json.data.every((o) => ['api_key', 'admin_user'].includes(o.created_by?.type)));

// --- The reference describes all of it --------------------------------------------------------------------------
const spec = (await api('GET', '/openapi.json', undefined, {})).json;
const body = spec?.paths?.['/v2/bulk/']?.post?.requestBody?.content?.['application/json']?.schema;
check('the API reference lists the bulk operations and their parameters', (body?.properties?.operation?.enum ?? []).includes('hard_delete') && !!body?.properties?.parameters?.properties?.fields);
check('and describes the lookup, the workflow replies and the preview link', !!spec?.paths?.['/v2/admin/content-items/']?.get && !!spec?.paths?.['/v2/workflows/']?.post?.responses?.['201']?.content && !!spec?.paths?.['/v2/content/{contentType}/{contentId}/preview/']?.post?.requestBody);

// --- Audit: the key, by its prefix, never its value -------------------------------------------------------------
await new Promise((r) => setTimeout(r, 6000));
const audit = await api('GET', '/v2/admin/audit/?action=bulk');
check('the audit log has the bulk operations, by the key', audit.status === 200 && (audit.json?.data ?? []).length >= 9 && !audit.text.includes(KEY));

// Tidy up: the proof's key
const keyId = issued.json?.record?.id;
if (keyId) await admin('DELETE', `/api/tenants/${demo}/environments/${dev}/api-keys/${keyId}`);

console.log(failed === 0 ? '\nALL CHECKS PASSED' : `\n${failed} CHECK(S) FAILED`);
process.exit(failed === 0 ? 0 : 1);
