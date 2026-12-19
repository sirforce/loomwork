// Fresh-install proof for spec 071: review notes on content, by API key alone.
//
//   (compose command: see 051-identities.mjs; the stack includes the mail catcher)
//   node e2e/fresh-install/071-review-notes.mjs
//
// The Admin UI is used for two things a person would do there: issuing keys for Demo / Development and
// Production, and inviting a colleague (who makes an account), so that there is a member to mention. Everything
// about notes goes straight to the API with a key. One line per check; never prints a key or a password.
import { execFileSync } from 'node:child_process';

const PROJECT = process.env.PROJECT || 'loomwork-065';
const ADMIN = process.env.ADMIN_URL || 'http://localhost:3966';
const API = process.env.API_URL || 'http://localhost:3965';
const MAIL = process.env.MAIL_URL || 'http://localhost:3968';
const compose = (...args) => execFileSync('docker', ['compose', '-p', PROJECT, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 64 * 1024 * 1024 });
const psql = (service, db, sql) => compose('exec', '-T', service, 'psql', '-U', 'cms', '-d', db, '-At', '-c', sql).trim();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let failed = 0;
const check = (name, ok, detail = '') => {
  if (!ok) failed++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`);
};

// --- The Admin UI: keys, and a colleague ------------------------------------------------------------------------
const logs = compose('logs', 'bootstrap');
const email = /Email:\s+(\S+)/.exec(logs)[1];
const password = /Password:\s+(\S+)/.exec(logs)[1];
function browser() {
  let cookie = '';
  return async (method, path, body) => {
    const url = path.startsWith('http') ? path : `${ADMIN}${path}`;
    const res = await fetch(url, { method, headers: { Origin: ADMIN, ...(cookie && { Cookie: cookie }), ...(body && { 'Content-Type': 'application/json' }) }, ...(body && { body: JSON.stringify(body) }), redirect: 'manual' });
    const set = res.headers.getSetCookie?.() ?? [];
    if (set.length) cookie = [...cookie.split('; ').filter(Boolean), ...set.map((c) => c.split(';')[0])].join('; ');
    return { status: res.status, location: res.headers.get('location'), json: await res.json().catch(() => null) };
  };
}
const admin = browser();
await admin('POST', '/api/auth/sign-in/email', { email, password });
const demo = psql('postgres-admin', 'cms_admin', `select id from "Tenant" where name = 'Demo' limit 1`);
const env = (kind) => psql('postgres-admin', 'cms_admin', `select id from "Environment" where "tenantId" = '${demo}' and type::text ilike '${kind}%' limit 1`);
const dev = env('dev');
const prodEnv = env('prod');
const issue = async (environment, type) => (await admin('POST', `/api/tenants/${demo}/environments/${environment}/api-keys`, { name: `Notes proof ${type} ${Date.now().toString(36)}`, type, expiresInDays: 1 })).json?.key;
const KEY = await issue(dev, 'WRITE');
const READ = await issue(dev, 'READ');
const PROD = await issue(prodEnv, 'WRITE');
check('keys were issued for Development (write, read) and Production (write); none is shown', [KEY, PROD].every((k) => /^cms_write_[0-9a-f]{32}$/.test(k ?? '')) && /^cms_read_/.test(READ ?? ''));
if (!KEY || !READ || !PROD) process.exit(1);

const inbox = async () => (await (await fetch(`${MAIL}/messages`)).json()).messages;
const mailTo = async (to, subject) => {
  for (let i = 0; i < 60; i++) {
    const found = (await inbox()).filter((m) => [m.to].flat().includes(to) && m.subject.includes(subject)).pop();
    if (found) return found;
    await sleep(500);
  }
  return null;
};
const linkIn = (mail, part) => new RegExp(`https?://\\S*${part}\\S*`).exec(mail?.text ?? '')?.[0]?.replace(/[)>.]+$/, '') ?? null;

const tag = Date.now().toString(36);
const colleague = `colleague-${tag}@example.com`;
await fetch(`${MAIL}/messages`, { method: 'DELETE' });
const invited = await admin('POST', `/api/tenants/${demo}/invites`, { email: colleague, role: 'VIEWER' });
const inviteLink = linkIn(await mailTo(colleague, 'invited'), '/invite/');
const them = browser();
await them('POST', '/api/auth/sign-up/email', { email: colleague, password: `proof-${tag}-not-a-real-password`, name: 'Casey Colleague' });
const verify = linkIn(await mailTo(colleague, 'Verify your email'), '/api/auth/verify-email');
if (verify) await them('GET', verify);
const accepted = inviteLink ? await them('POST', `/api/invites/${inviteLink.split('/invite/')[1]}/accept`) : { status: 0 };
check('a colleague was invited as a Viewer and joined', invited.status === 201 && accepted.status < 300, `invite ${invited.status}, accept ${accepted.status}`);

// --- The API, with a key ------------------------------------------------------------------------------------
async function api(method, path, body, headers = { Authorization: `Bearer ${KEY}` }) {
  const res = await fetch(`${API}${path}`, { method, headers: { ...headers, ...(body !== undefined && { 'Content-Type': 'application/json' }) }, ...(body !== undefined && { body: JSON.stringify(body) }) });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch { /* not JSON */ }
  return { status: res.status, json, text };
}
const type = `brief-${tag}`;
const slug = `spring-menu-${tag}`;
check('create a page type', (await api('POST', '/v2/admin/page-types/', { name: `Brief ${tag}`, slug: type, schema: { fields: [{ key: 'headline', name: 'Headline', type: 'short_text' }, { key: 'price', name: 'Price', type: 'short_text' }], seo: { url_pattern: `/${type}/{slug}` } } })).status < 300);
await api('POST', '/v2/pages/', { page_type: type, slug, title: 'Spring menu', status: 'draft', fields: { headline: 'Spring menu', price: '12' } });
let id = null;
for (let i = 0; i < 40 && !id; i++) {
  id = (await api('GET', `/v2/admin/content-items/?type=page&page_type=${type}&slug=${slug}`)).json?.data?.[0]?.id ?? null;
  if (!id) await sleep(500);
}
check('a draft page exists, and the API gives its id', !!id);
const N = `/v2/content/page/${id}/notes`;

const people = (await api('GET', '/v2/admin/content-notes/mentionable/')).json?.data ?? [];
check('the API lists who can be mentioned: the colleague, with their role', people.some((p) => p.email === colleague && p.role === 'VIEWER' && p.name === 'Casey Colleague'), `${people.length} listed`);
check('  everyone listed has a role in this environment', people.length >= 1 && people.every((p) => ['VIEWER', 'EDITOR', 'ADMIN', 'OWNER'].includes(p.role)));

await fetch(`${MAIL}/messages`, { method: 'DELETE' });
const created = await api('POST', `${N}/`, { type: 'bug', body: "The price is last year's. It should be 14.", anchor: { field: 'fields.price' }, locale: 'en', mentions: [colleague] });
const note = created.json?.data;
check('add a note on a field, mentioning the colleague: 201, mail sent', created.status === 201 && created.json?.mail === 'sent' && note?.status === 'open' && note?.anchor?.field === 'fields.price' && note?.author?.type === 'api_key', `status ${created.status}, mail ${created.json?.mail}`);
const mail = await mailTo(colleague, 'mentioned you on');
const link = linkIn(mail, '/open/');
check('the colleague got one email with the note and a link to it', !!mail && mail.text.includes("The price is last year's.") && (await inbox()).filter((m) => [m.to].flat().includes(colleague)).length === 1);
check('  the link goes through /open/<environment>/ to the editor, naming the note', link === `${ADMIN}/open/${dev}/content/pages/${type}/${slug}?note=${note?.id}`, link ?? 'no link');
const signedOut = link ? await browser()('GET', link) : { status: 0 };
check('  opened signed out, it asks to sign in and comes back with the note', [303, 307].includes(signedOut.status) && (signedOut.location ?? '').startsWith('/login?callbackUrl=') && decodeURIComponent(signedOut.location).includes(`?note=${note?.id}`));
const opened = link ? await them('GET', link) : { status: 0 };
check('  opened by the colleague, it goes to the item with the note', opened.status === 303 && opened.location === `/content/pages/${type}/${slug}?note=${note?.id}`, `${opened.status} ${opened.location}`);

for (const [name, address] of [['a stranger', 'stranger@elsewhere.example'], ['someone at an address that looks like a colleague\'s', `colleague-${tag}@example.org`]]) {
  const before = (await api('GET', `${N}/`)).json?.data?.length;
  const refused = await api('POST', `${N}/`, { type: 'bug', body: 'x', mentions: [address] });
  const after = (await api('GET', `${N}/`)).json?.data?.length;
  check(`mentioning ${name} is refused, and nothing is saved`, refused.status === 422 && refused.json?.code === 'MENTION_NOT_A_MEMBER' && !refused.text.includes(address) && before === after);
}
check('  no mail went to anyone for those', (await inbox()).length === 1);

check('a read key cannot see notes', (await api('GET', `${N}/`, undefined, { Authorization: `Bearer ${READ}` })).status === 403);
check('no key: 401', (await api('GET', `${N}/`, undefined, {})).status === 401);
const foreign = await api('GET', `${N}/`, undefined, { Authorization: `Bearer ${PROD}` });
const unknown = await api('GET', '/v2/content/page/no-such-id-0000000000000/notes/', undefined, { Authorization: `Bearer ${PROD}` });
check("Production's key gets 404 for Development's item, exactly as for an id that does not exist", foreign.status === 404 && foreign.text === unknown.text);
check('  and cannot resolve or delete its note', (await api('POST', `${N}/${note.id}/resolve/`, {}, { Authorization: `Bearer ${PROD}` })).status === 404 && (await api('DELETE', `${N}/${note.id}/`, undefined, { Authorization: `Bearer ${PROD}` })).status === 404);

check('a note on a field the item does not have: 422', (await api('POST', `${N}/`, { type: 'bug', body: 'x', anchor: { field: 'fields.subtitle' } })).json?.code === 'ANCHOR_NOT_FOUND');
check('a note with no text, or an unknown key: 400', (await api('POST', `${N}/`, { type: 'bug', body: ' ' })).status === 400 && (await api('POST', `${N}/`, { type: 'bug', body: 'x', status: 'resolved' })).status === 400);

const replied = await api('POST', `${N}/${note.id}/replies/`, { body: 'Changed to 14.' });
check('reply: 201, the note carries it', replied.status === 201 && replied.json?.data?.replies?.[0]?.body === 'Changed to 14.' && replied.json?.mail === 'none');
check("edit one's own note (the key's)", (await api('PATCH', `${N}/${note.id}/`, { body: 'The price should be 14.' })).json?.data?.edited_at != null);
const resolved = await api('POST', `${N}/${note.id}/resolve/`, {});
check('resolve: who and when are kept', resolved.status === 200 && resolved.json?.data?.status === 'resolved' && !!resolved.json.data.resolved_at && resolved.json.data.resolved_by?.type === 'api_key');
check('  a resolved note takes no reply (409)', (await api('POST', `${N}/${note.id}/replies/`, { body: 'late' })).json?.code === 'NOTE_RESOLVED');
check('reopen', (await api('POST', `${N}/${note.id}/reopen/`, {})).json?.data?.status === 'open');
const second = (await api('POST', `${N}/`, { type: 'question', body: 'Is the headline final?' })).json?.data;
const summary = (await api('GET', '/v2/admin/content-notes/summary/?type=page')).json?.data ?? [];
check('open counts for lists: 2 open, 1 bug, named by page type and slug', summary.some((r) => r.id === id && r.slug === slug && r.page_type === type && r.open === 2 && r.open_bugs === 1));
check('filters: open bugs only', ((await api('GET', `${N}/?status=open&type=bug`)).json?.data ?? []).map((n) => n.id).join() === note.id);

// The field leaves the page type: the note stays, on the whole item
const typeId = ((await api('GET', '/v2/admin/page-types/')).json?.data ?? []).find((t) => t.slug === type)?.id;
check('take the price out of the page type', (await api('PATCH', `/v2/admin/page-types/${typeId}`, { schema: { fields: [{ key: 'headline', name: 'Headline', type: 'short_text' }], seo: { url_pattern: `/${type}/{slug}` } } })).status === 200);
let lost = null;
for (let i = 0; i < 40; i++) {
  lost = (await api('GET', `${N}/${note.id}/`)).json?.data;
  if (lost?.anchor_lost) break;
  await sleep(500);
}
check('the note is now on the whole item, and says it was on the price', lost?.anchor === null && lost?.anchor_lost?.field === 'fields.price' && lost?.body === 'The price should be 14.');

// Notes are not content
check('publish the page', (await api('PATCH', `/v2/pages/${type}/${slug}/`, { title: 'Spring menu', status: 'published', fields: { headline: 'Spring menu' } })).status === 202);
let live = null;
for (let i = 0; i < 40; i++) {
  live = await fetch(`${API}/v2/pages/${type}/${slug}/?auth_token=${READ}`);
  if (live.status === 200) break;
  await sleep(500);
}
const liveText = live ? await live.text() : '';
const previewText = (await api('GET', `/v2/pages/${type}/${slug}/?preview=1`)).text;
check('the published page and its preview carry no note', live?.status === 200 && ![liveText, previewText].some((t) => /should be 14|headline final|"notes?"/.test(t)));

// Audit, and logs
await sleep(6000);
const audit = (await api('GET', '/v2/admin/audit/?action=content.note&page_size=100')).json?.data ?? [];
const actions = new Set(audit.map((e) => e.action));
check('the audit log has every note action, without any note text', ['content.note.created', 'content.note.updated', 'content.note.reply_created', 'content.note.resolved', 'content.note.reopened'].every((a) => actions.has(a)) && !/should be 14|last year|Changed to 14/.test(JSON.stringify(audit)));
const apiLog = compose('logs', 'api');
check('no key and no note text in the API log', ![KEY, READ, PROD].some((k) => apiLog.includes(k)) && !/should be 14|Changed to 14/.test(apiLog));

// Deleting
check('delete a note (a key acts as an Admin): 204, then 404', (await api('DELETE', `${N}/${second.id}/`)).status === 204 && (await api('GET', `${N}/${second.id}/`)).status === 404);
check('delete the page; its notes are not reachable in the trash', (await api('DELETE', `/v2/pages/${type}/${slug}/`)).status === 204 && (await api('GET', `${N}/`)).status === 404);
const kept = psql('postgres-content', 'cms_content', `select count(*) from "ContentNote" where "contentId" = '${id}'`);
check('  and are kept with it (one row), for when it is restored', kept === '1', `${kept} rows`);

console.log(failed ? `\n${failed} check(s) failed` : '\nAll checks passed');
process.exit(failed ? 1 : 0);
