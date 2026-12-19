// Fresh-install proof for spec 076: stale-draft protection, presence and the edit lock, by API key alone
// (and once through the Admin UI, for the relayed stream). Presence here is in Valkey, as in production.
//
//   (compose command: see 051-identities.mjs)
//   node e2e/fresh-install/076-editing.mjs
//
// The Admin UI is used for one thing only: issuing a write and a read key for Demo / Development. One line per
// check; never prints a key.
import { execFileSync } from 'node:child_process';

const PROJECT = process.env.PROJECT || 'loomwork-065';
const ADMIN = process.env.ADMIN_URL || 'http://localhost:3966';
const API = process.env.API_URL || 'http://localhost:3965';
const compose = (...args) => execFileSync('docker', ['compose', '-p', PROJECT, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 64 * 1024 * 1024 });
const psql = (service, db, sql) => compose('exec', '-T', service, 'psql', '-U', 'cms', '-d', db, '-At', '-c', sql).trim();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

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
const issue = async (type) => (await admin('POST', `/api/tenants/${demo}/environments/${dev}/api-keys`, { name: `Editing proof ${type} ${Date.now().toString(36)}`, type, expiresInDays: 1 })).json?.key;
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
const H = (key = KEY) => ({ Authorization: `Bearer ${key}` });
const tag = Date.now().toString(36);
const slug = `harbor-notes-${tag}`;

/** A stream, read event by event */
async function follow(url, headers) {
  const controller = new AbortController();
  const res = await fetch(url, { headers, signal: controller.signal });
  const events = [];
  let ended = false;
  const done = (async () => {
    if (!res.ok || !res.body) return;
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    try {
      for (;;) {
        const { value, done: finished } = await reader.read();
        if (finished) break;
        buffer += decoder.decode(value, { stream: true });
        let cut;
        while ((cut = buffer.indexOf('\n\n')) !== -1) {
          const block = buffer.slice(0, cut);
          buffer = buffer.slice(cut + 2);
          const event = /^event: (.+)$/m.exec(block)?.[1];
          const data = /^data: (.+)$/m.exec(block)?.[1];
          if (event && data) events.push({ event, data: JSON.parse(data) });
        }
      }
    } catch { /* aborted */ }
    ended = true;
  })();
  const until = async (test, ms = 10000) => {
    const end = Date.now() + ms;
    while (!test() && Date.now() < end) await sleep(50);
    return test();
  };
  return { status: res.status, type: res.headers.get('content-type') ?? '', events, of: (name) => events.filter((e) => e.event === name), until, isEnded: () => ended, close: async () => { controller.abort(); await done; } };
}

// --- Stale-draft protection --------------------------------------------------------------------------------
check('create a page', (await api('POST', '/v2/pages/', { page_type: null, slug, status: 'draft', fields: { title: 'Harbor notes', body: 'First' } })).status < 300);
const first = (await api('GET', `/v2/pages/*/${slug}/?preview=1`)).json?.data;
check('a preview read says which version it shows and who saved it', first?.version === 1 && first.version_saved_by?.type === 'api_key' && !!first.version_saved_at, JSON.stringify(first?.version_saved_by));
const save = (body, base) => api('PATCH', `/v2/pages/*/${slug}/`, { fields: { body }, ...(base !== undefined && { base_version: base }) });
const second = await save('Second', 1);
check('a save from the newest version is written, and answers with the new version', second.status === 202 && second.json?.version === 2);
const late = await save('Too late', 1);
check('a save from an older version is refused: 409 STALE_DRAFT, with who and when', late.status === 409 && late.json?.code === 'STALE_DRAFT' && late.json.details?.current_version === 2 && !!late.json.details.saved_at && late.json.details.saved_by?.type === 'api_key' && late.json.details.changed_fields.includes('body'), `${late.status} ${late.json?.code}`);
check('  the refusal holds field names, never text', !late.text.includes('Second') && !late.text.includes('Too late'));
check('  nothing was written', (await api('GET', `/v2/pages/*/${slug}/?preview=1`)).json?.data?.fields?.body === 'Second');
const race = await Promise.all(Array.from({ length: 6 }, (_v, i) => save(`Writer ${i}`, 2)));
const won = race.filter((r) => r.status === 202);
const after = (await api('GET', `/v2/pages/*/${slug}/?preview=1`)).json?.data;
check('six saves from one version at once: exactly one is written, five are told', won.length === 1 && race.filter((r) => r.status === 409 && r.json?.code === 'STALE_DRAFT').length === 5 && after.version === 3 && /^Writer \d$/.test(after.fields.body), race.map((r) => r.status).join());
const unnamed = await Promise.all(Array.from({ length: 6 }, (_v, i) => save(`Unnamed ${i}`)));
check('saves that name no base all go through, as before (none fails on the race)', unnamed.every((r) => r.status === 202), unnamed.map((r) => r.status).join());
check('a base that is not a version is refused as input', (await save('x', -1)).status === 400 && (await save('x', 'two')).status === 400);

// The same for a post and a collection item
const author = `ed-${tag}`;
const ensureAuthor = await api('POST', '/v2/admin/import/', {
  mode: 'merge',
  package: {
    format: 'loomwork-package', version: 1, exported_at: new Date().toISOString(), source: { name: 'proof', slug: 'proof' }, scope: { kind: 'selection' },
    page_types: [], collections: [], categories: [], tags: [], pages: [], posts: [], collection_items: [], media: [], redirects: [], forms: [],
    authors: [{ slug: author, first_name: 'Ed', last_name: 'Itor', email: null, bio: null, title: null, profile_image: null, social: { linkedin: null, twitter: null, facebook: null, instagram: null, pinterest: null } }],
  },
});
check('an author for the post (brought in by package)', ensureAuthor.status < 300, `${ensureAuthor.status}`);
await api('POST', '/v2/posts/', { slug: `post-${tag}`, title: 'Post', body: 'First', status: 'draft', author });
check('a post: stale save refused', (await api('PATCH', `/v2/posts/post-${tag}/`, { body: 'Second', base_version: 1 })).json?.version === 2 && (await api('PATCH', `/v2/posts/post-${tag}/`, { body: 'Late', base_version: 1 })).json?.code === 'STALE_DRAFT');
const coll = `notes${tag}`.replace(/[^a-z0-9]/g, '');
await api('POST', '/v2/admin/collections/', { key: coll, name: 'Notes', schema: { fields: [{ key: 'text', name: 'Text', type: 'long_text' }] } });
await api('POST', '/v2/content/', { key: coll, status: 'draft', fields: { text: 'First' } });
const itemNo = (await api('GET', `/v2/content/${coll}/?preview=1`)).json?.data?.[coll]?.[0]?.meta;
check('a collection item says its version', itemNo?.version === 1);
check('a collection item: stale save refused', (await api('PATCH', `/v2/content/${coll}/${itemNo?.id}/`, { fields: { text: 'Second' }, base_version: 1 })).json?.version === 2 && (await api('PATCH', `/v2/content/${coll}/${itemNo?.id}/`, { fields: { text: 'Late' }, base_version: 1 })).json?.code === 'STALE_DRAFT');

// --- Presence and the lock (Valkey) ------------------------------------------------------------------------
const pageId = ((await api('GET', `/v2/admin/content-items/?type=page&slug=${slug}&page_type=*&page_size=1`)).json?.data ?? [])[0]?.id;
check('the page has an id', !!pageId);
const P = `/v2/content/page/${pageId}/presence`;
const A = `session-a-${tag}`.padEnd(16, '0');
const B = `session-b-${tag}`.padEnd(16, '0');
const beatA = await api('POST', `${P}/`, { session: A, editing: true });
check('a heartbeat: present, and the first editor holds the lock', beatA.status === 200 && beatA.json?.data?.present?.length === 1 && beatA.json.data.lock?.you === true && beatA.json.data.ttl_seconds === 30, `${beatA.status} ${beatA.json?.code ?? ''}`);
const beatB = await api('POST', `${P}/`, { session: B, editing: true });
check('a second session is present and does not get the lock by asking', beatB.json?.data?.present?.length === 2 && beatB.json.data.lock?.you === false);
check('  no session id is in what anyone reads', !beatB.text.includes(A));
const keys = compose('exec', '-T', 'redis', 'sh', '-c', "(valkey-cli --scan --pattern 'presence*' 2>/dev/null || redis-cli --scan --pattern 'presence*')").trim().split('\n').filter(Boolean);
check('it lives in Valkey, under a key with the environment, the kind and the item', keys.some((k) => k.endsWith(`:PAGE:${pageId}`) && k.startsWith('presence:')) && keys.some((k) => k.startsWith('presence-lock:')), keys.join(' '));

const streamA = await follow(`${API}${P}/stream/?session=${A}`, H());
check('the stream opens as server-sent events', streamA.status === 200 && streamA.type.startsWith('text/event-stream'), `${streamA.status} ${streamA.type}`);
check('  and sends the state at once', (await streamA.until(() => streamA.of('state').length > 0)) && streamA.of('state')[0].data.lock?.you === true);
check('a stream needs a session that is present', (await follow(`${API}${P}/stream/?session=never-sent-a-beat`, H())).status === 403);
check('  and a key', (await fetch(`${API}${P}/stream/?session=${A}`)).status === 401 && (await fetch(`${API}${P}/stream/?session=${A}`, { headers: H(READ) })).status === 403);

const now = (await api('GET', `/v2/pages/*/${slug}/?preview=1`)).json?.data?.version;
await save('Saved while the editor is open', now);
check('a save by anyone reaches the open editor on the stream', (await streamA.until(() => streamA.of('saved').length > 0)) && streamA.of('saved')[0].data.version === now + 1 && !JSON.stringify(streamA.events).includes('Saved while'));

const taken = await api('POST', `${P}/take-over/`, { session: B });
check('take over: the lock moves', taken.status === 200 && taken.json?.data?.lock?.you === true);
check('  the one who had it is told on their stream', (await streamA.until(() => streamA.of('lock').length > 0)) && streamA.of('lock')[0].data.you_lost_it === true);
check('  and does not get it back by asking', (await api('POST', `${P}/`, { session: A, editing: true })).json?.data?.lock?.you === false);

// Another environment
const staging = psql('postgres-admin', 'cms_admin', `select id from "Environment" where "tenantId" = '${demo}' and type::text ilike 'stag%' limit 1`);
const OTHER = (await admin('POST', `/api/tenants/${demo}/environments/${staging}/api-keys`, { name: `Editing proof other ${tag}`, type: 'WRITE', expiresInDays: 1 })).json?.key;
check('a key of another environment was issued (not shown)', /^cms_write_/.test(OTHER ?? ''));
const otherBeat = await api('POST', `${P}/`, { session: `session-x-${tag}`.padEnd(16, '0') }, H(OTHER));
const otherStream = await follow(`${API}${P}/stream/?session=${A}`, H(OTHER));
check('from another environment the item is not found: heartbeat, state, stream, take over', otherBeat.status === 404 && (await api('GET', `${P}/`, undefined, H(OTHER))).status === 404 && otherStream.status === 404 && (await api('POST', `${P}/take-over/`, { session: A }, H(OTHER))).status === 404);
check('  and it cannot save over the page either', (await api('PATCH', `/v2/pages/*/${slug}/`, { fields: { body: 'x' }, base_version: 1 }, H(OTHER))).status === 404);

// Through the Admin UI: the signed-in person, and the stream relayed
// (The page names the environment it shows, as the Admin UI's own pages do)
await admin('POST', '/api/session/switch', { tenantId: demo, environmentId: dev });
const uiHeaders = () => ({ Cookie: cookie, Origin: ADMIN, 'X-Loomwork-Environment': dev });
const uiBeat = await fetch(`${ADMIN}/api/cms/content/page/${pageId}/presence/`, { method: 'POST', headers: { ...uiHeaders(), 'Content-Type': 'application/json' }, body: JSON.stringify({ session: `session-ui-${tag}`.padEnd(16, '0'), editing: false }) });
const viaAdmin = { status: uiBeat.status, json: await uiBeat.json().catch(() => null) };
check('through the Admin UI the person is present by name', viaAdmin.status === 200 && viaAdmin.json?.data?.present?.some((p) => p.you && p.who.type === 'person' && p.who.name === email), `${viaAdmin.status}`);
const relayed = await follow(`${ADMIN}/api/cms/content/page/${pageId}/presence/stream/?session=${`session-ui-${tag}`.padEnd(16, '0')}`, uiHeaders());
check('  and the Admin UI relays the stream as it arrives', relayed.status === 200 && relayed.type.startsWith('text/event-stream') && (await relayed.until(() => relayed.of('state').length > 0)), `${relayed.status} ${relayed.type}`);
// Someone else arrives (a state is sent only when it differs from the one before)
await api('POST', `${P}/`, { session: `session-c-${tag}`.padEnd(16, '0'), editing: false });
check('  a change reaches the relayed stream too', await relayed.until(() => relayed.of('state').length > 1));
await relayed.close();

// Leaving and expiry
check('leave', (await api('DELETE', `${P}/?session=${B}`)).json?.left === true && (await api('GET', `${P}/`)).json?.data?.lock === null);
console.log('      (waiting 36 seconds for a session to expire)');
await sleep(36000);
check('a session that stops its heartbeats is gone after thirty seconds, and its stream is ended', (await api('GET', `${P}/`)).json?.data?.present?.length === 0 && (await streamA.until(() => streamA.isEnded(), 8000)) && streamA.of('closed').at(-1)?.data?.reason === 'expired', JSON.stringify(streamA.of('closed').at(-1)?.data));
await streamA.close();

// --- Audit ------------------------------------------------------------------------------------------------------
await sleep(3000);
const audit = (await api('GET', '/v2/admin/audit/?action=content.&page_size=100')).json?.data ?? [];
// (Of this run's page: the install may have been used by a run before)
const presenceRows = audit.filter((e) => (e.request?.path ?? '').includes(`/${pageId}/presence`));
check('the audit log has the take-over, once, and no heartbeats', presenceRows.length === 1 && presenceRows[0].action === 'content.lock.taken_over' && (presenceRows[0].resource?.id ?? presenceRows[0].resource_id) === pageId, presenceRows.map((e) => e.action).join());
check('  with no session in it', !JSON.stringify(presenceRows).includes(B));
const denied = (await api('GET', '/v2/admin/audit/?outcome=failure&page_size=100')).json?.data ?? [];
check('the refused saves are in the audit log as failures, without text', denied.some((e) => e.action === 'content.page.updated' && e.request?.status === 409) && !JSON.stringify(denied).includes('Too late'), `${denied.length}`);

// Leave the install as it was
await api('DELETE', `/v2/pages/*/${slug}/`);
await api('DELETE', `/v2/posts/post-${tag}/`);
check('no key in the API log', ![KEY, READ, OTHER].some((k) => compose('logs', 'api').includes(k)));

console.log(failed ? `\n${failed} check(s) failed` : '\nAll checks passed');
process.exit(failed ? 1 : 0);
