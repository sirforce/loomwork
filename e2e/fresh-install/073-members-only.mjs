// Fresh-install proof for spec 073: members-only content, by API key alone.
//
//   (compose command: see 051-identities.mjs)
//   node e2e/fresh-install/073-members-only.mjs
//
// The Admin UI is used for issuing keys for Demo / Development and Staging, and for one check that an Editor is
// kept from the signing secret. Tokens are signed here with node:crypto, as any site in any language would.
// One line per check; never prints a key, a secret or a token.
import { execFileSync } from 'node:child_process';
import { createHmac } from 'node:crypto';

const PROJECT = process.env.PROJECT || 'loomwork-065';
const ADMIN = process.env.ADMIN_URL || 'http://localhost:3966';
const API = process.env.API_URL || 'http://localhost:3965';
const compose = (...args) => execFileSync('docker', ['compose', '-p', PROJECT, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 64 * 1024 * 1024 });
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
async function admin(method, path, body) {
  const res = await fetch(`${ADMIN}${path}`, { method, headers: { Origin: ADMIN, ...(cookie && { Cookie: cookie }), ...(body && { 'Content-Type': 'application/json' }) }, ...(body && { body: JSON.stringify(body) }), redirect: 'manual' });
  const set = res.headers.getSetCookie?.() ?? [];
  if (set.length) cookie = [...cookie.split('; ').filter(Boolean), ...set.map((c) => c.split(';')[0])].join('; ');
  return { status: res.status, json: await res.json().catch(() => null) };
}
await admin('POST', '/api/auth/sign-in/email', { email, password });
const demo = psql('postgres-admin', 'cms_admin', `select id from "Tenant" where name = 'Demo' limit 1`);
const dev = psql('postgres-admin', 'cms_admin', `select id from "Environment" where "tenantId" = '${demo}' and type::text ilike 'dev%' limit 1`);
const issue = async (type) => (await admin('POST', `/api/tenants/${demo}/environments/${dev}/api-keys`, { name: `Members proof ${type} ${Date.now().toString(36)}`, type, expiresInDays: 1 })).json?.key;
const KEY = await issue('WRITE');
const READ = await issue('READ');
check('a write and a read key were issued for Demo / Development (not shown)', /^cms_write_/.test(KEY ?? '') && /^cms_read_/.test(READ ?? ''));
if (!KEY || !READ) process.exit(1);

async function api(method, path, body, headers = { Authorization: `Bearer ${KEY}` }) {
  const res = await fetch(`${API}${path}`, { method, headers: { ...headers, ...(body !== undefined && { 'Content-Type': 'application/json' }) }, ...(body !== undefined && { body: JSON.stringify(body) }) });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch { /* not JSON */ }
  return { status: res.status, json, text };
}
const staging = psql('postgres-admin', 'cms_admin', `select id from "Environment" where "tenantId" = '${demo}' and type::text ilike 'stag%' limit 1`);
const issueFor = async (env, type) => (await admin('POST', `/api/tenants/${demo}/environments/${env}/api-keys`, { name: `Members proof ${type} ${Date.now().toString(36)}`, type, expiresInDays: 1 })).json?.key;
const STAGING_KEY = await issueFor(staging, 'WRITE');
const STAGING_READ = await issueFor(staging, 'READ');
check('and a write and a read key for Demo / Staging (not shown)', /^cms_write_/.test(STAGING_KEY ?? '') && /^cms_read_/.test(STAGING_READ ?? ''));

const b64 = (v) => Buffer.from(typeof v === 'string' ? v : JSON.stringify(v)).toString('base64url');
function token(secret, audience, tags, over = {}, header = { alg: 'HS256', typ: 'JWT' }) {
  const now = Math.floor(Date.now() / 1000);
  const input = `${b64(header)}.${b64({ sub: 'proof-visitor', access: tags, aud: audience, iat: now - 5, exp: now + 300, ...over })}`;
  return `${input}.${createHmac('sha256', secret).update(input).digest('base64url')}`;
}
async function visit(path, claims, key = READ) {
  const res = await fetch(`${API}${path}`, { headers: { Authorization: `Bearer ${key}`, ...(claims && { 'X-Loomwork-Visitor-Claims': claims }) } });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch { /* not JSON */ }
  return { status: res.status, json, text, headers: res.headers };
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const stamp = Date.now().toString(36);
const MARK = `zqproof${stamp}`;

// --- The signing secret ---------------------------------------------------------------------------------------
const before = await api('GET', '/v2/admin/visitor-access/');
check('a fresh environment has no signing secret, and says which audience to sign for', before.status === 200 && before.json.data.configured === false && typeof before.json.data.audience === 'string' && before.json.data.audience.length > 0, `configured ${before.json?.data?.configured}`);
const AUD = before.json.data.audience;
check('the audience is the environment id the Admin UI knows', AUD === dev);
const made = await api('POST', '/v2/admin/visitor-access/secret/', {});
const SECRET = made.json?.data?.signing_secret;
check('the secret is made and given once (not shown)', made.status === 201 && /^lwv_[A-Za-z0-9_-]{43}$/.test(SECRET ?? ''), `status ${made.status}`);
check('making it again is refused', (await api('POST', '/v2/admin/visitor-access/secret/', {})).status === 409);
const status = await api('GET', '/v2/admin/visitor-access/');
check('afterwards only its last four characters are shown', status.json.data.configured === true && status.json.data.secret.hint === SECRET.slice(-4) && !status.text.includes(SECRET));
check('it is stored sealed, not as it is', (() => { const row = psql('postgres-content', 'cms_content', `select "visitorAccess"::text from "Organization" where "externalId" = '${dev}'`); return row.includes('v1.') && !row.includes(SECRET); })());
check('a read key cannot read the secret\'s status', (await api('GET', '/v2/admin/visitor-access/', undefined, { Authorization: `Bearer ${READ}` })).status === 403);
check('nor can a request with no key', (await fetch(`${API}/v2/admin/visitor-access/`)).status === 401);

// --- Content: a public guide that refers to a members' guide, a members' post, a members' answer -----------------
const type = await api('POST', '/v2/admin/page-types/', { name: `Proof guide ${stamp}`, slug: `proof-guide-${stamp}`, schema: { fields: [{ key: 'name', name: 'Name', type: 'short_text' }, { key: 'body', name: 'Body', type: 'long_text' }, { key: 'next', name: 'Next', type: 'reference' }, { key: 'more', name: 'More', type: 'reference' }], seo: { url_pattern: `/proof-${stamp}/{slug}` } } });
check('a page type with reference fields is created', type.status < 300, `status ${type.status}`);
const T = `proof-guide-${stamp}`;
const secretSlug = `${MARK}-inside`;
const secretPath = `/v2/pages/${T}/${secretSlug}/`;
const members = await api('POST', '/v2/pages/', { page_type: T, slug: secretSlug, status: 'published', fields: { name: `Inside ${MARK}`, body: `Only for ${MARK}` }, access: { mode: 'restricted', tags: ['members'] } });
const open = await api('POST', '/v2/pages/', { page_type: T, slug: `open-${stamp}`, status: 'published', fields: { name: 'Open guide', body: 'For everyone', next: secretPath, more: [secretPath] } });
const gold = await api('POST', '/v2/pages/', { page_type: T, slug: `${MARK}-gold`, status: 'published', fields: { name: `Gold ${MARK}`, body: 'Gold only' }, access: { mode: 'restricted', tags: ['gold'] } });
check('a restricted page, a public page that refers to it, and a page for another tag are created', members.status === 202 && open.status === 202 && gold.status === 202);
const refused = await api('POST', '/v2/pages/', { page_type: T, slug: `bad-${stamp}`, status: 'published', fields: {}, access: { mode: 'restricted', tags: ['Not A Tag'] } });
check('an access tag that is not one is refused', refused.status >= 400 && refused.status < 500, `status ${refused.status}`);
// A post needs an author. With a key, authors come in with a package (their own routes are for the legacy sign-in).
const AUTHOR = `proof-author-${stamp}`;
const imported = await api('POST', '/v2/admin/import/', {
  mode: 'merge',
  package: {
    format: 'loomwork-package', version: 1, exported_at: new Date().toISOString(), source: { name: 'proof', slug: 'proof' }, scope: { kind: 'selection' },
    page_types: [], collections: [], categories: [], tags: [], pages: [], posts: [], collection_items: [], media: [], redirects: [], forms: [],
    authors: [{ slug: AUTHOR, first_name: 'Proof', last_name: 'Author', email: null, bio: null, title: null, profile_image: null, social: { linkedin: null, twitter: null, facebook: null, instagram: null, pinterest: null } }],
  },
});
const authors = await api('GET', `/v2/authors/?auth_token=${READ}`, undefined, {});
const author = authors.json?.data?.find((a) => a.slug === AUTHOR)?.slug;
check('an author for the post is brought in with a package', imported.status < 300 && author === AUTHOR, `status ${imported.status}`);
const post = author ? await api('POST', '/v2/posts/', { slug: `${MARK}-post`, title: `Members post ${MARK}`, body: `<p>Body ${MARK}</p>`, status: 'published', author, access: { mode: 'restricted', tags: ['members'] } }) : { status: 0 };
check('a restricted post is created', post.status === 202, author ? `status ${post.status}` : 'no author in the sample content');

const listUrl = `/v2/pages/${T}/`;
let listed = null;
for (let i = 0; i < 40; i++) {
  listed = await visit(listUrl, token(SECRET, AUD, ['members', 'gold']));
  if (listed.json?.meta?.count === 3) break;
  await sleep(500);
}
check('a visitor with both tags is listed all three pages', listed.json?.meta?.count === 3, `count ${listed.json?.meta?.count}`);

// --- Not found means not found ---------------------------------------------------------------------------------
const anon = await visit(secretPath, null);
const never = await visit(`/v2/pages/${T}/never-${stamp}/`, null);
check('without claims the restricted page answers 404', anon.status === 404);
check('with the same body as an address that never existed', anon.text.replaceAll(secretSlug, 'X') === never.text.replaceAll(`never-${stamp}`, 'X'));
check('also as Markdown', (await visit(`${secretPath}?format=md`, null)).status === 404);
const anonList = await visit(listUrl, null);
check('the list and its count hold only the public page', anonList.json?.meta?.count === 1 && !anonList.text.includes(MARK), `count ${anonList.json?.meta?.count}`);
check('page search does not find it', !(await visit(`/v2/pages/search/?query=${MARK}`, null)).text.includes(MARK));
check('nor does post search, the post list or the post\'s address', !(await visit(`/v2/posts/search/?query=${MARK}`, null)).text.includes(MARK) && !(await visit('/v2/posts/?page_size=100', null)).text.includes(MARK) && (await visit(`/v2/posts/${MARK}-post/`, null)).status === 404);
const openPage = await visit(`/v2/pages/${T}/open-${stamp}/?levels=1`, null);
check('the public page\'s reference to it is taken out: null, and dropped from the list', openPage.json?.data?.fields?.next === null && Array.isArray(openPage.json?.data?.fields?.more) && openPage.json.data.fields.more.length === 0 && !openPage.text.includes(MARK));
const openDeep = await visit(`/v2/pages/${T}/open-${stamp}/?levels=3`, null);
check('with references expanded too', openDeep.json?.data?.fields?.next === null && !openDeep.text.includes(MARK));
check('a write key without preview reads as a visitor does', (await visit(secretPath, null, KEY)).status === 404);
check('a write key with preview=1 sees it, as the Admin UI does', (await visit(`${secretPath}?preview=1`, null, KEY)).status === 200);
for (const [name, path] of [['the sitemap', `/v2/seo/sitemaps/pages.xml`], ['llms.txt', '/v2/seo/llms.txt'], ['llms-full.txt', '/v2/seo/llms-full.txt'], ['the RSS feed', '/v2/feeds/rss/'], ['the Atom feed', '/v2/feeds/atom/']]) {
  const anyone = await visit(path, null);
  const member = await visit(path, token(SECRET, AUD, ['members', 'gold']));
  check(`${name} never holds a restricted item, for a member either`, anyone.status === 200 && member.status === 200 && !anyone.text.includes(MARK) && !member.text.includes(MARK), `status ${anyone.status}/${member.status}`);
}
const model = await visit('/v2/admin/page-types/', null);
const counted = model.json?.data?.find((t) => t.slug === T)?.page_count;
const modelWrite = await visit('/v2/admin/page-types/', null, KEY);
check('the content model tells a read key 1 page, a write key 3', counted === 1 && modelWrite.json?.data?.find((t) => t.slug === T)?.page_count === 3, `read ${counted}`);

// --- With claims ------------------------------------------------------------------------------------------------
const member = await visit(secretPath, token(SECRET, AUD, ['members']));
check('a visitor with the tag reads the page', member.status === 200 && member.json.data.fields.name === `Inside ${MARK}`);
check('it says who it is for, and is noindex', member.json?.data?.access?.mode === 'restricted' && member.json.data.access.tags[0] === 'members' && /^noindex/.test(member.json.data.seo?.robots ?? ''));
check('the response is private and never stored', member.headers.get('cache-control') === 'private, no-store');
check('and every keyed response varies by the claims header', (member.headers.get('vary') ?? '').includes('X-Loomwork-Visitor-Claims') && ((await visit(listUrl, null)).headers.get('vary') ?? '').includes('X-Loomwork-Visitor-Claims'));
check('a response without claims carries no such cache header', (await visit(listUrl, null)).headers.get('cache-control') !== 'private, no-store');
const memberList = await visit(listUrl, token(SECRET, AUD, ['members']));
check('their list has the public page and the members\' page, not the gold one', memberList.json?.meta?.count === 2 && !memberList.text.includes(`${MARK}-gold`));
check('the public page shows them the reference again', (await visit(`/v2/pages/${T}/open-${stamp}/?levels=2`, token(SECRET, AUD, ['members']))).json?.data?.fields?.next?.slug === secretSlug);
check('a visitor with another tag gets 404, like anyone', (await visit(secretPath, token(SECRET, AUD, ['silver']))).status === 404);
check('a visitor with no tags too', (await visit(secretPath, token(SECRET, AUD, []))).status === 404);
check('the members\' post is read with the tag', (await visit(`/v2/posts/${MARK}-post/`, token(SECRET, AUD, ['members']))).status === 200);

// --- Tokens that are not good -----------------------------------------------------------------------------------
const reason = async (claims, key = READ, path = secretPath) => { const r = await visit(path, claims, key); return r.status === 401 && r.json?.code === 'VISITOR_CLAIMS_INVALID' ? r.json.details.reason : `status ${r.status}`; };
check('a forged token is refused (signature)', (await reason(token('lwv_not-the-secret-at-all-0000000000000000000000', AUD, ['members']))) === 'signature');
check('an expired one (expired)', (await reason(token(SECRET, AUD, ['members'], { iat: Math.floor(Date.now() / 1000) - 900, exp: Math.floor(Date.now() / 1000) - 120 }))) === 'expired');
check('one for another audience (audience)', (await reason(token(SECRET, staging, ['members']))) === 'audience');
check('one that would live an hour (lifetime)', (await reason(token(SECRET, AUD, ['members'], { exp: Math.floor(Date.now() / 1000) + 3600 }))) === 'lifetime');
check('one that says alg none (algorithm)', (await reason(token(SECRET, AUD, ['members'], {}, { alg: 'none' }))) === 'algorithm');
check('one that says HS512 (algorithm)', (await reason(token(SECRET, AUD, ['members'], {}, { alg: 'HS512', typ: 'JWT' }))) === 'algorithm');
check('nonsense (malformed)', (await reason('members')) === 'malformed');
check('a bad token is refused on a public page too, never quietly dropped', (await reason(token('lwv_not-the-secret-at-all-0000000000000000000000', AUD, ['members']), READ, listUrl)) === 'signature');
// The same slug exists nowhere in Staging; what matters is that Development's token is not believed there
const stagingStatus = await api('GET', '/v2/admin/visitor-access/', undefined, { Authorization: `Bearer ${STAGING_KEY}` });
check('Staging has its own audience and no secret', stagingStatus.json?.data?.audience === staging && stagingStatus.json.data.configured === false);
check('Development\'s token beside a Staging key is refused: Staging accepts none (not_configured)', (await reason(token(SECRET, AUD, ['members']), STAGING_READ, '/v2/pages/*/')) === 'not_configured');
const stagingSecret = (await api('POST', '/v2/admin/visitor-access/secret/', {}, { Authorization: `Bearer ${STAGING_KEY}` })).json?.data?.signing_secret;
check('with a secret of its own, Staging still refuses Development\'s token (signature)', !!stagingSecret && (await reason(token(SECRET, AUD, ['members']), STAGING_READ, '/v2/pages/*/')) === 'signature');
check('and a token made with Development\'s secret for Staging\'s audience (signature)', (await reason(token(SECRET, staging, ['members']), STAGING_READ, '/v2/pages/*/')) === 'signature');
check('and Staging\'s token is nothing in Development (signature)', (await reason(token(stagingSecret, AUD, ['members']))) === 'signature');
check('Staging\'s own token works in Staging', (await visit('/v2/pages/*/', token(stagingSecret, staging, ['members']), STAGING_READ)).status === 200);
await api('DELETE', '/v2/admin/visitor-access/secret/', undefined, { Authorization: `Bearer ${STAGING_KEY}` });
check('claims without a key are refused for want of the key', await (async () => { const r = await fetch(`${API}${secretPath}`, { headers: { 'X-Loomwork-Visitor-Claims': token(SECRET, AUD, ['members']) } }); return r.status === 401 && (await r.json()).code !== 'VISITOR_CLAIMS_INVALID'; })());

// --- Access changes at once -----------------------------------------------------------------------------------
check('opening the page takes effect without a publish', (await api('PATCH', secretPath, { access: { mode: 'public' } })).status === 202 && (await visit(secretPath, null)).status === 200);
const reopened = await visit(secretPath, null);
check('and keeps its tags for later', reopened.json?.data?.access?.mode === 'public' && reopened.json.data.access.tags[0] === 'members');
check('restricting it again, without naming tags, closes it', (await api('PATCH', secretPath, { access: { mode: 'restricted' } })).status === 202 && (await visit(secretPath, null)).status === 404 && (await visit(secretPath, token(SECRET, AUD, ['members']))).status === 200);
check('an update that says nothing of access leaves it restricted', (await api('PATCH', secretPath, { status: 'published', fields: { name: `Inside ${MARK}`, body: `Edited ${MARK}` } })).status === 202 && (await visit(secretPath, null)).status === 404);
const items = await api('GET', `/v2/admin/content-items/?type=page&access=restricted&page_type=${T}`);
check('the admin list of items shows which are restricted', items.json?.meta?.count === 2 && items.json.data.every((p) => p.access.mode === 'restricted'), `count ${items.json?.meta?.count}`);

// --- Rotation ---------------------------------------------------------------------------------------------------
const rotated = await api('POST', '/v2/admin/visitor-access/secret/rotate/', { grace_hours: 1 });
const SECRET2 = rotated.json?.data?.signing_secret;
check('rotating gives a new secret and keeps the old one for the grace period', rotated.status === 200 && !!SECRET2 && SECRET2 !== SECRET && rotated.json.data.previous?.hint === SECRET.slice(-4));
check('both sign tokens that work', (await visit(secretPath, token(SECRET, AUD, ['members']))).status === 200 && (await visit(secretPath, token(SECRET2, AUD, ['members']))).status === 200);
check('revoking the replaced one ends it at once', (await api('DELETE', '/v2/admin/visitor-access/secret/previous/')).status === 200 && (await reason(token(SECRET, AUD, ['members']))) === 'signature' && (await visit(secretPath, token(SECRET2, AUD, ['members']))).status === 200);
check('a grace period out of range is refused', (await api('POST', '/v2/admin/visitor-access/secret/rotate/', { grace_hours: 500 })).status === 422);

// --- The hook is in the contract --------------------------------------------------------------------------------
const hooks = await api('GET', '/v2/admin/hooks/');
check('content:access:before_read is in the hook contract, as a gate and a transform', hooks.json?.data?.events?.some((e) => e.name === 'content:access:before_read' && e.kinds.includes('gate') && e.kinds.includes('transform')));

// --- Roles, through the Admin UI ---------------------------------------------------------------------------------
const proxied = await admin('GET', '/api/cms/admin/visitor-access/');
check('the Admin UI shows the super admin the status, without the secret', proxied.status === 200 && proxied.json?.data?.configured === true && !JSON.stringify(proxied.json).includes(SECRET2));

// --- Audit: what happened, never the secret or a token ----------------------------------------------------------
await sleep(2500);
const audit = await api('GET', '/v2/admin/audit/?action=visitor_access&page_size=50');
const actions = (audit.json?.data ?? []).map((e) => e.action);
check('making, rotating and revoking are in the audit log', ['visitor_access.secret.created', 'visitor_access.secret.rotated', 'visitor_access.secret.previous_revoked'].every((a) => actions.includes(a)), actions.join(', '));
const denials = await api('GET', '/v2/admin/audit/?action=access.denied&outcome=denied&page_size=100');
check('refused tokens are on record as denials', (denials.json?.data ?? []).some((e) => e.request?.status === 401 && String(e.request?.path ?? '').startsWith('/v2/pages/')), `${denials.json?.data?.length ?? 0} denials`);
const dump = psql('postgres-content', 'cms_content', `select coalesce(string_agg(row_to_json(a)::text, ' '), '') from "AuditEvent" a where a."timestamp" > now() - interval '30 minutes'`);
check('no secret and no token is in the audit log', !dump.includes(SECRET) && !dump.includes(SECRET2) && !dump.includes(SECRET.slice(4)) && !/eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9\.[A-Za-z0-9_-]+\./.test(dump));
const apiLogs = compose('logs', '--since', '30m', 'api');
check('nor in the API\'s log', !apiLogs.includes(SECRET) && !apiLogs.includes(SECRET2) && !/eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9\.[A-Za-z0-9_-]+\./.test(apiLogs));

// --- Clean up: leave the install as other proofs expect it ------------------------------------------------------
await api('DELETE', secretPath);
await api('DELETE', `/v2/pages/${T}/open-${stamp}/`);
await api('DELETE', `/v2/pages/${T}/${MARK}-gold/`);
await api('DELETE', `/v2/posts/${MARK}-post/`);
check('removing the secret closes restricted content to every visitor', (await api('DELETE', '/v2/admin/visitor-access/secret/')).status === 200 && (await reason(token(SECRET2, AUD, ['members']), READ, listUrl)) === 'not_configured');

console.log(failed === 0 ? '\nAll checks passed' : `\n${failed} check(s) failed`);
process.exit(failed === 0 ? 0 : 1);
