// Fresh-install proof for spec 051: identities for workflow, bulk operations and preview links.
//
// Run against a clean install of the whole product in its own compose project, so nothing else is touched:
//
//   API_PORT=3965 ADMIN_PORT=3966 CONTENT_DB_PORT=5585 ADMIN_DB_PORT=5586 REDIS_PORT=6485 AZURITE_BLOB_PORT=10165 \
//     docker compose -p loomwork-065 up --build -d
//   node e2e/fresh-install/051-identities.mjs
//   docker compose -p loomwork-065 down -v
//
// It signs in to the Admin UI as the bootstrap super admin (the password is read from the bootstrap log and never
// printed), switches to the Demo tenant's Development environment, and uses the three features the way the Admin
// UI does: through its proxy. It then checks the API directly, another environment of the same tenant, the audit
// log and the database. One line per check; the exit code is the number of failures (0 or 1).
//
// PROJECT, ADMIN_URL and API_URL can be set for another project name or other ports.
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

const logs = compose('logs', 'bootstrap');
const email = /Email:\s+(\S+)/.exec(logs)[1];
const password = /Password:\s+(\S+)/.exec(logs)[1];

let cookie = '';
async function admin(method, path, body, extra = {}) {
  const res = await fetch(`${ADMIN}${path}`, {
    method,
    headers: { Origin: ADMIN, ...(cookie && { Cookie: cookie }), ...(body !== undefined && { 'Content-Type': 'application/json' }), ...extra },
    ...(body !== undefined && { body: JSON.stringify(body) }),
    redirect: 'manual',
  });
  const set = res.headers.getSetCookie?.() ?? [];
  if (set.length) cookie = [...cookie.split('; ').filter(Boolean), ...set.map((c) => c.split(';')[0])].join('; ');
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch { /* not JSON */ }
  return { status: res.status, json, text };
}

// --- Sign in and choose the environment -----------------------------------------------------------------------
const signIn = await admin('POST', '/api/auth/sign-in/email', { email, password });
check('sign in to the Admin UI as the bootstrap super admin', signIn.status === 200, `status ${signIn.status}`);
const me = psql('postgres-admin', 'cms_admin', `select id from "User" where email = '${email}'`);

const tenants = (await admin('GET', '/api/session/tenants')).json?.tenants ?? [];
const demo = tenants.find((t) => t.name === 'Demo');
const envs = psql('postgres-admin', 'cms_admin', `select id || '|' || type from "Environment" where "tenantId" = '${demo?.id}' order by "createdAt"`).split('\n').map((l) => l.split('|'));
const dev = envs.find(([, type]) => /dev/i.test(type))?.[0];
const prodEnv = envs.find(([, type]) => /prod/i.test(type))?.[0];
check('the fresh install has the Demo tenant with three environments', !!demo && envs.length === 3);
const sw = await admin('POST', '/api/session/switch', { tenantId: demo.id, environmentId: dev });
check('switch to Demo / Development', sw.status === 200, `status ${sw.status}`);

const E = { 'X-Loomwork-Environment': dev };
const cms = (method, path, body) => admin(method, `/api/cms/${path}`, body, E);

// --- Content to work on -----------------------------------------------------------------------------------------
const pt = await cms('POST', 'admin/page-types/', { name: 'Landing', slug: 'landing', schema: { fields: [{ key: 'headline', name: 'Headline', type: 'short_text' }] } });
check('create a page type', pt.status < 300, `status ${pt.status}`);
for (const slug of ['launch', 'pricing', 'about']) {
  const r = await cms('POST', 'pages/', { page_type: 'landing', slug, status: 'draft', fields: { headline: `Draft of ${slug}` } });
  if (r.status !== 202) check(`create draft page ${slug}`, false, `status ${r.status} ${r.text.slice(0, 120)}`);
}
const org = psql('postgres-content', 'cms_content', `select id from "Organization" where "externalId" = '${dev}'`);
const pages = Object.fromEntries(psql('postgres-content', 'cms_content', `select slug || '|' || id from "Page" where "organizationId" = '${org}'`).split('\n').map((l) => l.split('|')));
check('three draft pages exist in Development', Object.keys(pages).length === 3);
check('a draft is not visible to the read key (proxy read)', (await cms('GET', 'pages/landing/launch/')).status === 404);

// --- Workflow ---------------------------------------------------------------------------------------------------
const wf = await cms('POST', 'workflows/', {
  name: 'Editorial', content_types: ['page'], is_default: true,
  stages: [
    { id: 'editorial', name: 'Editorial review', order: 1, assignable_roles: ['EDITOR', 'ADMIN'], actions: [{ action: 'approve' }, { action: 'request_changes' }] },
    { id: 'final', name: 'Final sign-off', order: 2, assignable_roles: ['OWNER'], auto_assign_role: 'OWNER', actions: [{ action: 'approve' }, { action: 'reject' }], is_final: true },
  ],
});
check('create a review workflow through the proxy', wf.status === 201, `status ${wf.status} ${wf.status !== 201 ? wf.text.slice(0, 200) : ''}`);
check('the workflow is listed', (await cms('GET', 'workflows/')).json?.data?.length === 1);

const start = await cms('POST', `content/page/${pages.launch}/workflow/start/`, {});
check('send a page for review', start.status === 201, `status ${start.status}`);
check('the review records the signed-in person, by Admin UI user id', start.json?.data?.started_by?.type === 'admin_user' && start.json.data.started_by.id === me && start.json.data.started_by.email === email);
check('a second start is refused (409)', (await cms('POST', `content/page/${pages.launch}/workflow/start/`, {})).status === 409);
check('a stale stage is refused (409)', (await cms('POST', `content/page/${pages.launch}/workflow/action/`, { action: 'approve', stage_id: 'final' })).status === 409);
const a1 = await cms('POST', `content/page/${pages.launch}/workflow/action/`, { action: 'approve', stage_id: 'editorial', comment: 'Reads well' });
check('approve the first stage', a1.status === 200 && a1.json?.data?.current_stage?.id === 'final' && a1.json.data.published === false);
check('it waits for the Owner role, and shows in my assignments', (await cms('GET', 'workflows/my-assignments/')).json?.data?.[0]?.assigned_to_role === 'OWNER');
const a2 = await cms('POST', `content/page/${pages.launch}/workflow/action/`, { action: 'approve', stage_id: 'final' });
check('approve the last stage: approved and published', a2.status === 200 && a2.json?.data?.status === 'approved' && a2.json.data.published === true);
const live = await cms('GET', 'pages/landing/launch/');
check('the page is now live for the read key', live.status === 200 && live.json?.data?.fields?.headline === 'Draft of launch');
const hist = (await cms('GET', `content/page/${pages.launch}/workflow/`)).json?.data?.history ?? [];
check('history names who acted at each step', hist.length === 3 && hist.every((h) => h.actor.id === me));

// --- Reassign (the proxy checks the person) -----------------------------------------------------------------
await cms('POST', `content/page/${pages.about}/workflow/start/`, {});
const re = await cms('POST', `content/page/${pages.about}/workflow/reassign/`, { assign_to_user_id: me, assign_to_email: 'forged@example.test' });
check('reassign to a real person: the address comes from the Admin UI, not the browser', re.status === 200 && re.json?.data?.assigned_to?.email === email);
check('reassign to someone who is not a member is refused by the proxy (404)', (await cms('POST', `content/page/${pages.about}/workflow/reassign/`, { assign_to_user_id: 'usr_nobody_here' })).status === 404);
check('cancel the review', (await cms('POST', `content/page/${pages.about}/workflow/cancel/`, { comment: 'Proof run' })).json?.data?.status === 'cancelled');

// --- Bulk operation, run by the real worker ---------------------------------------------------------------------
const bulk = await cms('POST', 'bulk/', { operation: 'publish', content_type: 'page', content_ids: [pages.pricing, pages.about, 'not-a-real-id'] });
check('start a bulk publish (202)', bulk.status === 202 && bulk.json?.data?.created_by?.id === me, `status ${bulk.status}`);
let op = null;
for (let i = 0; i < 40; i++) {
  op = (await cms('GET', `bulk/${bulk.json.data.id}/`)).json?.data;
  if (op && !['pending', 'in_progress'].includes(op.status)) break;
  await new Promise((r) => setTimeout(r, 500));
}
check('the worker processed it: two published, one reported as not found', op?.status === 'partially_completed' && op.success_count === 2 && op.failure_count === 1, `status ${op?.status}`);
check('both pages are live', (await cms('GET', 'pages/landing/pricing/')).status === 200 && (await cms('GET', 'pages/landing/about/')).status === 200);
check('an operation that does not exist is refused (400)', (await cms('POST', 'bulk/', { operation: 'obliterate', content_type: 'page', content_ids: [pages.pricing] })).status === 400);
check('a permanent delete is refused without confirmation (400)', (await cms('POST', 'bulk/', { operation: 'hard_delete', content_type: 'page', content_ids: [pages.pricing] })).status === 400);

// --- Preview link -----------------------------------------------------------------------------------------------
await cms('PATCH', 'pages/landing/pricing/', { status: 'draft', fields: { headline: 'New pricing, not public yet' } });
const link = await cms('POST', `content/page/${pages.pricing}/preview/`, { access_type: 'public', password: 'proof-run-passphrase', title: 'Pricing draft' });
check('make a password-protected preview link', link.status === 201 && link.json?.data?.password_protected === true, `status ${link.status}`);
const url = new URL(link.json.data.preview_url);
// Spec 083: a link opens on the Admin UI's preview page (the same path on the API still answers the data)
check('the link points at this install\'s preview page', url.origin === ADMIN && /^\/preview\/[A-Za-z0-9_-]{43}$/.test(url.pathname) && link.json.data.opens === 'page', `${url.origin} ${link.json.data.opens}`);
const open = (headers = {}) => fetch(`${API}${url.pathname}`, { headers }).then(async (r) => ({ status: r.status, json: await r.json().catch(() => null) }));
const noPw = await open();
check('without the password: 401, and no content', noPw.status === 401 && noPw.json?.details?.needs === 'password' && !JSON.stringify(noPw.json).includes('New pricing'));
const withPw = await open({ 'X-Preview-Password': 'proof-run-passphrase' });
check('with the password: the unpublished draft', withPw.status === 200 && withPw.json?.data?.fields?.headline === 'New pricing, not public yet');
check('the published page still shows the old text to the read key', (await cms('GET', 'pages/landing/pricing/')).json?.data?.fields?.headline === 'Draft of pricing');
const stored = psql('postgres-content', 'cms_content', `select password from "PreviewLink" where id = '${link.json.data.id}'`);
check('the link password is stored hashed', /^\$2[aby]\$/.test(stored));
check('an unknown link is 404', (await fetch(`${API}/preview/${'x'.repeat(43)}`)).status === 404);
check('delete the link: it stops working at once', (await cms('DELETE', `preview/${link.json.data.id}/`)).status === 204 && (await open({ 'X-Preview-Password': 'proof-run-passphrase' })).status === 404);

// --- The same routes, straight at the API -----------------------------------------------------------------------
for (const path of ['/v2/workflows/', '/v2/bulk/', `/v2/content/page/${pages.launch}/workflow/`, `/v2/content/page/${pages.launch}/preview/`]) {
  check(`no credentials on ${path.replace(pages.launch, ':id')}: 401`, (await fetch(`${API}${path}`)).status === 401);
}

// --- Another environment of the same tenant sees none of it -----------------------------------------------------
await admin('POST', '/api/session/switch', { tenantId: demo.id, environmentId: prodEnv });
const P = { 'X-Loomwork-Environment': prodEnv };
check('Production has no workflows', (await admin('GET', '/api/cms/workflows/', undefined, P)).json?.data?.length === 0);
const foreign = await admin('GET', `/api/cms/content/page/${pages.launch}/workflow/`, undefined, P);
const missing = await admin('GET', '/api/cms/content/page/no-such-page-id/workflow/', undefined, P);
check('a Development id answers 404 in Production, the same as a missing id', foreign.status === 404 && foreign.text === missing.text);
check('a request that names the wrong environment is refused', (await admin('POST', '/api/cms/workflows/', { name: 'x' }, E)).status === 409);
await admin('POST', '/api/session/switch', { tenantId: demo.id, environmentId: dev });

// --- Audit, and what the database holds -------------------------------------------------------------------------
await new Promise((r) => setTimeout(r, 6000)); // the audit writer flushes in batches
const audit = (await cms('GET', 'admin/audit/?action=workflow')).json?.data ?? [];
check('the audit log has the workflow actions, under the person\'s name', audit.length >= 5 && audit.every((e) => e.actor_label === email || e.actor?.label === email), `${audit.length} entries`);
const pageCreate = (await cms('GET', 'admin/audit/?action=content.page.created')).json?.data ?? [];
check('page creates are named content.page.created (trailing-slash fix)', pageCreate.length === 3, `${pageCreate.length} entries`);
const cols = psql('postgres-content', 'cms_content', `select string_agg(column_name, ',') from information_schema.columns where table_name in ('WorkflowHistory','BulkOperation','PreviewLink','PreviewView') and column_name in ('actorId','createdById','viewerUserId','viewerIp')`);
check('the old user columns are gone on a fresh database', cols === '');
check('every migration is applied', psql('postgres-content', 'cms_content', `select count(*) from "_prisma_migrations" where migration_name like '%actor_identities' and finished_at is not null`) === '1');

console.log(failed === 0 ? '\nALL CHECKS PASSED' : `\n${failed} CHECK(S) FAILED`);
process.exit(failed === 0 ? 0 : 1);
