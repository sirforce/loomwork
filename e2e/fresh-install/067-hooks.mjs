// Fresh-install proof for spec 067: process hooks, with real code modules and a real HTTP gate.
//
// Run against a clean install of the whole product, with the example code hooks enabled and a stand-in gate on
// the stack's network:
//
//   API_PORT=3965 ADMIN_PORT=3966 CONTENT_DB_PORT=5585 ADMIN_DB_PORT=5586 REDIS_PORT=6485 AZURITE_BLOB_PORT=10165 \
//   OUTBOUND_ALLOWED_HOSTS=api,gate HOOKS_ENABLED=legal-line.mjs,tidy-phone.mjs,log-publish.mjs \
//     docker compose -p loomwork-065 -f docker-compose.yml -f e2e/fresh-install/067-hooks.compose.yml up --build -d
//   node e2e/fresh-install/067-hooks.mjs
//   docker compose -p loomwork-065 -f docker-compose.yml -f e2e/fresh-install/067-hooks.compose.yml down -v
//
// The Admin UI is used to issue two keys (a write key and a read key, never printed) and to check that
// Settings → Hooks loads. Everything else is the API with a key, as any client's would be.
import { execFileSync } from 'node:child_process';

const PROJECT = process.env.PROJECT || 'loomwork-065';
const ADMIN = process.env.ADMIN_URL || 'http://localhost:3966';
const API = process.env.API_URL || 'http://localhost:3965';
const GATE = process.env.GATE_URL || 'http://localhost:3967';
const compose = (...args) => execFileSync('docker', ['compose', '-p', PROJECT, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
const psql = (service, db, sql) => compose('exec', '-T', service, 'psql', '-U', 'cms', '-d', db, '-At', '-c', sql).trim();

let failed = 0;
const check = (name, ok, detail = '') => {
  if (!ok) failed++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`);
};
const pause = (ms) => new Promise((r) => setTimeout(r, ms));

// --- Keys, issued through the Admin UI ---------------------------------------------------------------------------
const logs = compose('logs', 'bootstrap');
const email = /Email:\s+(\S+)/.exec(logs)[1];
const password = /Password:\s+(\S+)/.exec(logs)[1];
let cookie = '';
async function admin(method, path, body, extra = {}) {
  const res = await fetch(`${ADMIN}${path}`, { method, headers: { Origin: ADMIN, ...(cookie && { Cookie: cookie }), ...(body && { 'Content-Type': 'application/json' }), ...extra }, ...(body && { body: JSON.stringify(body) }), redirect: 'manual' });
  const set = res.headers.getSetCookie?.() ?? [];
  if (set.length) cookie = [...cookie.split('; ').filter(Boolean), ...set.map((c) => c.split(';')[0])].join('; ');
  return { status: res.status, json: await res.json().catch(() => null) };
}
await admin('POST', '/api/auth/sign-in/email', { email, password });
const demo = psql('postgres-admin', 'cms_admin', `select id from "Tenant" where name = 'Demo' limit 1`);
const dev = psql('postgres-admin', 'cms_admin', `select id from "Environment" where "tenantId" = '${demo}' and type::text ilike 'dev%' limit 1`);
const issue = async (type) => admin('POST', `/api/tenants/${demo}/environments/${dev}/api-keys`, { name: `Hooks proof ${type} ${Date.now().toString(36)}`, type, expiresInDays: 1 });
const issuedWrite = await issue('WRITE');
const issuedRead = await issue('READ');
const KEY = issuedWrite.json?.key;
const READ = issuedRead.json?.key;
check('a write key and a read key were issued (not shown)', /^cms_write_[0-9a-f]{32}$/.test(KEY ?? '') && /^cms_read_[0-9a-f]{32}$/.test(READ ?? ''));
if (!KEY || !READ) process.exit(1);

async function api(method, path, body, headers = { Authorization: `Bearer ${KEY}` }) {
  const res = await fetch(`${API}${path}`, { method, headers: { ...headers, ...(body !== undefined && { 'Content-Type': 'application/json' }) }, ...(body !== undefined && { body: JSON.stringify(body) }) });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch { /* not JSON */ }
  return { status: res.status, json, text };
}
const gate = async (method, path, body) => (await fetch(`${GATE}${path}`, { method, ...(body && { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }) })).json();
const tag = Date.now().toString(36);

// --- The contract, and the code hooks this installation loaded ---------------------------------------------------
const overview = (await api('GET', '/v2/admin/hooks/')).json?.data;
check('the API states the contract: version 1 and 38 events', overview?.contract === 1 && overview.events.length === 38);
check('the three example code hooks are loaded and listed', JSON.stringify(overview?.code_hooks.map((h) => [h.name, h.kind])) === JSON.stringify([['legal-line', 'gate'], ['tidy-phone', 'transform'], ['log-publish', 'announce']]), JSON.stringify(overview?.code_hooks?.map((h) => h.name)));
check('a read key cannot see hooks (403)', (await api('GET', '/v2/admin/hooks/', undefined, { Authorization: `Bearer ${READ}` })).status === 403);
check('nor can a request with no key (401)', (await api('GET', '/v2/admin/hooks/', undefined, {})).status === 401);

// --- A code gate: no publishing without the legal line -----------------------------------------------------------
const type = `terms-${tag}`;
await api('POST', '/v2/admin/page-types/', { name: `Terms ${tag}`, slug: type, schema: { fields: [{ key: 'headline', name: 'Headline', type: 'short_text' }, { key: 'legal', name: 'Legal line', type: 'short_text' }] } });
const slug = `returns-${tag}`;
check('a draft without the legal line can be saved', (await api('POST', '/v2/pages/', { page_type: type, slug, status: 'draft', fields: { headline: 'Returns', legal: '' } })).status === 202);
const refused = await api('PATCH', `/v2/pages/${type}/${slug}/`, { status: 'published' });
check('publishing it is refused by the code gate: 422 HOOK_REFUSED with its message', refused.status === 422 && refused.json?.code === 'HOOK_REFUSED' && refused.json?.message === 'Add the legal line before publishing this page.' && refused.json?.details?.hook === 'legal-line', `status ${refused.status} ${refused.text.slice(0, 120)}`);
check('and the page is still a draft, not visible to a read key', (await api('GET', `/v2/pages/${type}/${slug}/`, undefined, { Authorization: `Bearer ${READ}` })).status === 404);
const pageId = (await api('GET', `/v2/admin/content-items/?type=page&slug=${slug}`)).json?.data?.[0]?.id;
const bulk = await api('POST', '/v2/bulk/', { operation: 'publish', content_type: 'page', content_ids: [pageId] });
let op = null;
for (let i = 0; i < 40; i++) {
  op = (await api('GET', `/v2/bulk/${bulk.json?.data?.id}/`)).json?.data;
  if (op && !['pending', 'in_progress'].includes(op.status)) break;
  await pause(500);
}
check('a bulk publish by the worker is refused the same way: the item fails with the message', op?.status === 'failed' && op.results?.[0]?.error === 'Add the legal line before publishing this page.', `${op?.status} ${op?.results?.[0]?.error ?? ''}`);
const published = await api('PATCH', `/v2/pages/${type}/${slug}/`, { status: 'published', fields: { legal: 'Returns within 30 days.' } });
check('with the legal line, the same publish goes through', published.status < 300 && (await api('GET', `/v2/pages/${type}/${slug}/`, undefined, { Authorization: `Bearer ${READ}` })).status === 200, `status ${published.status}`);

// --- An HTTP gate: signed, refused, failing closed and open --------------------------------------------------------
const made = await api('POST', '/v2/admin/hooks/gates/', { name: `Deletion desk ${tag}`, events: ['content:page:before_delete'], url: 'http://gate:8080/hook', timeout_ms: 1500 });
const gateId = made.json?.data?.id;
const secret = made.json?.data?.secret;
check('create an HTTP gate; its secret is given once', made.status === 201 && /^lwh_/.test(secret ?? '') && made.json.data.fail_mode === 'closed', `status ${made.status} ${made.text.slice(0, 120)}`);
const read = await api('GET', `/v2/admin/hooks/gates/${gateId}/`);
check('a later read does not have the secret', read.status === 200 && !read.text.includes('secret') && !read.text.includes(secret));
await gate('POST', '/reset');
await gate('POST', '/control', { secret, mode: 'refuse', message: 'Deletions need the records desk.' });
const noDelete = await api('DELETE', `/v2/pages/${type}/${slug}/`);
check('the gate refuses a delete: 422 with its message', noDelete.status === 422 && noDelete.json?.message === 'Deletions need the records desk.', `status ${noDelete.status}`);
const seen = (await gate('GET', '/log')).log;
check('the gate verified the signature of what it was sent', seen.length === 1 && seen[0].verified === true && seen[0].event === 'content:page:before_delete' && seen[0].hook === gateId);
check('it was told the item, its content, the environment and the actor, and no key', seen[0]?.body?.contract === 1 && seen[0].body.payload?.target?.slug === slug && seen[0].body.payload?.current?.fields?.legal === 'Returns within 30 days.' && seen[0].body.environment?.id === dev && seen[0].body.actor?.type === 'api_key' && !JSON.stringify(seen[0].body).includes(KEY));
check('the page is still there', (await api('GET', `/v2/pages/${type}/${slug}/`, undefined, { Authorization: `Bearer ${READ}` })).status === 200);

await gate('POST', '/control', { mode: 'hang' });
const started = Date.now();
const hung = await api('DELETE', `/v2/pages/${type}/${slug}/`);
check('a gate that does not answer in time refuses (fail closed), within its timeout', hung.status === 422 && /did not answer in time/.test(hung.json?.message ?? '') && Date.now() - started < 4000, `status ${hung.status} after ${Date.now() - started} ms`);
await gate('POST', '/control', { mode: 'garbage' });
check('an answer that is not valid refuses too', (await api('DELETE', `/v2/pages/${type}/${slug}/`)).status === 422);
await gate('POST', '/control', { mode: 'allow', secret: 'lwh_the-gate-has-the-wrong-secret' });
check('a gate that rejects the signature (wrong secret on its side) is not an answer: refused', (await api('DELETE', `/v2/pages/${type}/${slug}/`)).status === 422);

const test = await api('POST', `/v2/admin/hooks/gates/${gateId}/test/`, {});
check('Test reports what came back without changing anything', test.status === 200 && test.json?.data?.ok === false && test.json.data.error === 'It answered 401', JSON.stringify(test.json?.data).slice(0, 140));
const rotated = await api('POST', `/v2/admin/hooks/gates/${gateId}/rotate-secret/`);
await gate('POST', '/control', { secret: rotated.json?.data?.secret, mode: 'allow' });
const test2 = await api('POST', `/v2/admin/hooks/gates/${gateId}/test/`, {});
check('after rotating the secret and giving it to the gate, Test is allowed', rotated.json?.data?.secret !== secret && test2.json?.data?.ok === true && test2.json.data.allow === true, JSON.stringify(test2.json?.data).slice(0, 140));

await gate('POST', '/control', { mode: 'error' });
check('fail closed: the gate is down, so the delete is refused', (await api('DELETE', `/v2/pages/${type}/${slug}/`)).status === 422);
check('switch the gate to fail open', (await api('PATCH', `/v2/admin/hooks/gates/${gateId}/`, { fail_mode: 'open' })).json?.data?.fail_mode === 'open');
check('fail open: the gate is still down, and the delete goes through', (await api('DELETE', `/v2/pages/${type}/${slug}/`)).status === 204);

// --- Forms: a transform, a gate on a response, and the pipeline's hook step ----------------------------------------
const stepGate = await api('POST', '/v2/admin/hooks/gates/', { name: `Credit check ${tag}`, url: 'http://gate:8080/hook', timeout_ms: 1500 });
// The stand-in gate knows one secret at a time, so the gate from the part above is switched off and the
// stand-in is given this gate's secret.
await api('PATCH', `/v2/admin/hooks/gates/${gateId}/`, { is_active: false });
await gate('POST', '/control', { secret: stepGate.json?.data?.secret, mode: 'allow', message: 'Good standing', patch: { tier: 'gold' } });
const formKey = `booking-${tag}`;
const form = await api('POST', '/v2/admin/forms/', {
  key: formKey, name: 'Booking',
  definition: { fields: [{ key: 'name', type: 'short_text', label: 'Name', required: true }, { key: 'email', type: 'email', label: 'Email', required: true }, { key: 'phone', type: 'short_text', label: 'Phone' }] },
  settings: { pipeline: { steps: [
    { id: 'credit', name: 'Credit check', type: 'hook', config: { gate: stepGate.json?.data?.id, body: { email: '{email}' }, capture: { tier: 'tier' } } },
    { id: 'route', type: 'branch', config: { paths: [{ name: 'Allowed', when: { field: '$steps.credit.output.allow', op: 'eq', value: true }, goto: 'ok' }], otherwise: 'no' } },
    { id: 'ok', type: 'update', config: { tags_add: ['tier-{steps.credit.output.tier}'] } },
    { id: 'done', type: 'end' },
    { id: 'no', type: 'update', config: { tags_add: ['refused'] } },
  ] } },
});
check('save a form whose pipeline has a hook step and a branch on its answer', form.status === 201, `status ${form.status} ${form.text.slice(0, 200)}`);
const missing = await api('POST', '/v2/admin/forms/', { key: `x-${tag}`, name: 'X', definition: { fields: [] }, settings: { pipeline: { steps: [{ id: 'h', type: 'hook', config: { gate: 'no-such-gate' } }] } } });
check('a hook step that names a gate that does not exist is refused on save (422)', missing.status === 422 && missing.text.includes('there is no HTTP gate'));
await api('POST', `/v2/admin/forms/${form.json?.data?.id}/publish/`);
const submit = async (answers) => {
  const pub = await api('GET', `/v2/forms/${formKey}/`, undefined, { Authorization: `Bearer ${READ}` });
  await pause(4000); // a response sent within three seconds of loading the form is held as likely spam
  return api('POST', `/v2/forms/${formKey}/submissions/`, { answers, started_token: pub.json?.data?.started_token }, { Authorization: `Bearer ${READ}` });
};
await gate('POST', '/reset');
const sent = await submit({ name: 'Ada Lovelace', email: 'ada@example.com', phone: ' (555) 010-0100 ' });
check('a visitor submits a response', sent.status < 300, `status ${sent.status} ${sent.text.slice(0, 160)}`);
let row = '';
for (let i = 0; i < 40; i++) {
  row = psql('postgres-content', 'cms_content', `select answers->>'phone' || '|' || array_to_string(tags, ',') || '|' || coalesce(pipeline->'outputs'->'credit'->>'allow', '') || '|' || coalesce(pipeline->'outputs'->'credit'->>'message', '') || '|' || coalesce(pipeline->>'status', '') from "FormSubmission" where form = '${formKey}' order by "createdAt" desc limit 1`);
  if (row.endsWith('|done')) break;
  await pause(500);
}
check('the code transform tidied the phone number before it was stored', row.split('|')[0] === '5550100100', row);
check('the hook step asked the gate, captured its answer, and the branch followed it', row === '5550100100|tier-gold|true|Good standing|done', row);
const stepSeen = (await gate('GET', '/log')).log;
check('the gate got a signed request for forms:step:before_run with the designed body', stepSeen.length === 1 && stepSeen[0].verified && stepSeen[0].event === 'forms:step:before_run' && stepSeen[0].body?.payload?.input?.email === 'ada@example.com');

const formGate = await api('POST', '/v2/admin/hooks/gates/', { name: `Bookings desk ${tag}`, events: ['forms:submission:before_create'], url: 'http://gate:8080/hook', timeout_ms: 1500 });
await gate('POST', '/control', { secret: formGate.json?.data?.secret, mode: 'refuse', message: 'Bookings are closed this week.' });
await api('PATCH', `/v2/admin/hooks/gates/${stepGate.json?.data?.id}/`, { is_active: false });
await gate('POST', '/reset');
const closed = await submit({ name: 'Grace Hopper', email: 'grace@example.com' });
check('a gate on responses refuses one: the visitor gets its message and nothing is stored', closed.status === 422 && closed.json?.message === 'Bookings are closed this week.' && psql('postgres-content', 'cms_content', `select count(*) from "FormSubmission" where form = '${formKey}'`) === '1', `status ${closed.status}`);
const formSeen = (await gate('GET', '/log')).log;
check('that gate was told which fields were answered, not the answers (personal data is off by default)', formSeen.length === 1 && JSON.stringify(formSeen[0].body?.payload?.input) === JSON.stringify({ fields: ['name', 'email'] }) && !JSON.stringify(formSeen[0].body).includes('grace@example.com'));

// --- The Admin UI, the audit log, and what the database holds ------------------------------------------------------
await admin('POST', '/api/session/switch', { tenantId: demo, environmentId: dev });
const ui = await admin('GET', '/api/cms/admin/hooks/', undefined, { 'X-Loomwork-Environment': dev });
check('Settings → Hooks has its data through the Admin UI: the gates and the code hooks', ui.status === 200 && ui.json?.data?.gates?.length === 3 && ui.json.data.code_hooks.length === 3, `status ${ui.status}`);
await pause(6000); // the audit writer flushes in batches
const audit = await api('GET', '/v2/admin/audit/?action=hooks.gate&limit=100');
const actions = new Set((audit.json?.data ?? []).map((e) => e.action));
check('every kind of gate decision is in the audit log', ['hooks.gate.allowed', 'hooks.gate.refused', 'hooks.gate.failed', 'hooks.gate.created', 'hooks.gate.secret_rotated', 'hooks.gate.tested'].every((a) => actions.has(a)), [...actions].join(' '));
const secrets = [secret, rotated.json?.data?.secret, stepGate.json?.data?.secret, formGate.json?.data?.secret, KEY, READ];
check('with no secret, no key and no answer in it', secrets.every((s) => !audit.text.includes(s)) && !audit.text.includes('ada@example.com') && !audit.text.includes('Returns within 30 days'));
check('the migration is applied on a fresh database', psql('postgres-content', 'cms_content', `select count(*) from "_prisma_migrations" where migration_name like '%hook_gates' and finished_at is not null`) === '1');
const workerLog = compose('logs', 'worker');
const apiLog = compose('logs', 'api');
check('the API and the worker both said which hooks they loaded', /Hooks loaded: legal-line \(gate\), tidy-phone \(transform\), log-publish \(announce\)/.test(apiLog) && /Hooks loaded: legal-line/.test(workerLog));
check('the announce hook ran after the publish (its line is in the API log)', /\[hooks\] content:page:after_publish: returns-/.test(apiLog));
check('no secret or key is in the API or worker logs', secrets.every((s) => !apiLog.includes(s) && !workerLog.includes(s)));

// Tidy up: the proof's gates (one of them refuses every response, which the next proof would run into), then its keys
for (const id of [gateId, stepGate.json?.data?.id, formGate.json?.data?.id]) if (id) await api('DELETE', `/v2/admin/hooks/gates/${id}/`);
check('the proof\'s gates are deleted', ((await api('GET', '/v2/admin/hooks/')).json?.data?.gates ?? []).length === 0);

// Tidy up: the proof's keys
for (const issued of [issuedWrite, issuedRead]) if (issued.json?.record?.id) await admin('DELETE', `/api/tenants/${demo}/environments/${dev}/api-keys/${issued.json.record.id}`);

console.log(failed === 0 ? '\nALL CHECKS PASSED' : `\n${failed} CHECK(S) FAILED`);
process.exit(failed === 0 ? 0 : 1);
