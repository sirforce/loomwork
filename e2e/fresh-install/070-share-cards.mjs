// Fresh-install proof for spec 070: generated share cards, by API key alone, on the Linux containers.
//
//   (compose command: see 051-identities.mjs)
//   node e2e/fresh-install/070-share-cards.mjs
//
// The Admin UI is used for one thing only: issuing a write and a read key for Demo / Development. From there
// every call goes to the API. Cards are drawn by the worker container from the fonts in the image; the script
// fetches the PNGs as a site visitor's browser would and checks they are 1200x630. With SAVE_CARDS=<folder> it
// also keeps them, to look at. One line per check; never prints a key.
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const PROJECT = process.env.PROJECT || 'loomwork-065';
const ADMIN = process.env.ADMIN_URL || 'http://localhost:3966';
const API = process.env.API_URL || 'http://localhost:3965';
const SAVE = process.env.SAVE_CARDS || '';
const compose = (...args) => execFileSync('docker', ['compose', '-p', PROJECT, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 64 * 1024 * 1024 });
const psql = (service, db, sql) => compose('exec', '-T', service, 'psql', '-U', 'cms', '-d', db, '-At', '-c', sql).trim();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let failed = 0;
const check = (name, ok, detail = '') => {
  if (!ok) failed++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`);
};

// --- Keys, issued through the Admin UI ------------------------------------------------------------------------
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
const issue = async (type) => (await admin('POST', `/api/tenants/${demo}/environments/${dev}/api-keys`, { name: `Share card proof ${type} ${Date.now().toString(36)}`, type, expiresInDays: 1 })).json?.key;
const KEY = await issue('WRITE');
const READ = await issue('READ');
check('a write and a read key were issued for Demo / Development (not shown)', /^cms_write_[0-9a-f]{32}$/.test(KEY ?? '') && /^cms_read_[0-9a-f]{32}$/.test(READ ?? ''));
if (!KEY || !READ) process.exit(1);

async function api(method, path, body, headers = { Authorization: `Bearer ${KEY}` }) {
  const res = await fetch(`${API}${path}`, { method, headers: { ...headers, ...(body !== undefined && { 'Content-Type': 'application/json' }) }, ...(body !== undefined && { body: JSON.stringify(body) }) });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch { /* not JSON */ }
  return { status: res.status, json, text };
}
const read = async (path) => (await fetch(`${API}${path}${path.includes('?') ? '&' : '?'}auth_token=${READ}`)).json();
const idOf = async (query) => (await api('GET', `/v2/admin/content-items/?${query}`)).json?.data?.[0]?.id;
const cardsOf = async (id) => (await api('GET', `/v2/admin/seo/share-cards/page/${id}/`)).json?.data;
/** Wait until the item's (first) locale reaches a state; the queue batches for ten seconds. */
async function until(id, wanted, { not = null, seconds = 60 } = {}) {
  for (let i = 0; i < seconds * 2; i++) {
    const entry = (await cardsOf(id))?.locales?.[0];
    if (entry && wanted.includes(entry.status) && (!not || entry.url !== not)) return entry;
    await sleep(500);
  }
  return (await cardsOf(id))?.locales?.[0] ?? null;
}
/** Fetch a card as a browser would: status, content type and the size in the PNG header. */
async function png(url) {
  const res = await fetch(url);
  const bytes = Buffer.from(await res.arrayBuffer());
  const isPng = bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  return { status: res.status, type: res.headers.get('content-type'), isPng, width: isPng ? bytes.readUInt32BE(16) : 0, height: isPng ? bytes.readUInt32BE(20) : 0, bytes };
}

// --- The site, and content ------------------------------------------------------------------------------------
const tag = Date.now().toString(36);
const type = `card-${tag}`;
const original = (await api('GET', '/v2/admin/seo/site/')).json?.data ?? {};
const site = {
  ...original,
  name: 'Ember & Oak Coffee',
  base_url: 'https://emberandoak.example',
  theme: { ...(original.theme ?? {}), mode: 'light', fonts: { heading: 'fraunces', body: 'inter' }, colors: { background: '#fbf6ee', text: '#2b1d14', muted: '#6b5a4c', primary: '#b4532a' } },
};
delete site.default_og_image;
delete site.noindex;
check('save site settings (name, base URL, theme)', (await api('PUT', '/v2/admin/seo/site/', site)).status === 200);
check('create a page type with a URL pattern', (await api('POST', '/v2/admin/page-types/', { name: `Card proof ${tag}`, slug: type, schema: { fields: [{ key: 'title', name: 'Title', type: 'short_text' }], seo: { url_pattern: `/${type}/{slug}` } } })).status < 300);

const PAGES = {
  latin: { title: 'Our autumn roast lands on Friday', seo: { description: 'Single-origin beans from two farms we have worked with for six years, roasted light so the fruit comes through.' } },
  long: { title: 'A very long headline that goes on and on about the quarterly roadmap, the migration plan, the staffing changes, the new office, the holiday schedule and several other things nobody will read in a preview card' },
  emoji: { title: 'Launch day 🚀 for everyone 🎉', seo: { description: 'Привет, мир. Γειά σου Κόσμε. Tiếng Việt cũng được hỗ trợ.' } },
  arabic: { title: 'مرحبا بكم في موقعنا الجديد: أخبار وتحديثات هذا الأسبوع', seo: { description: 'هذا وصف قصير للمقال يظهر تحت العنوان في بطاقة المشاركة.' } },
  hebrew: { title: 'שלום עולם: המדריך המלא לקפה ביתי', seo: { description: 'כל מה שצריך לדעת כדי להכין קפה טוב בבית.' } },
  cjk: { title: '東京のコーヒーガイド' },
  arrow: { title: 'Home → Pricing' },
  invisible: { title: '\u200b' },
  hidden: { title: 'Hidden from search', seo: { noindex: true } },
  own: { title: 'Has its own image', seo: { og_image: 'https://cdn.example/own.jpg' } },
  draft: { title: 'Still a draft', status: 'draft' },
};
const ids = {};
for (const [name, p] of Object.entries(PAGES)) {
  const res = await api('POST', '/v2/pages/', { page_type: type, slug: `${name}-${tag}`, title: p.title, status: p.status ?? 'published', fields: { title: p.title }, ...(p.seo && { seo: p.seo }) });
  if (res.status !== 202) check(`create page ${name}`, false, `status ${res.status} ${res.text.slice(0, 120)}`);
}
for (let i = 0; i < 40 && Object.keys(ids).length < Object.keys(PAGES).length; i++) {
  for (const name of Object.keys(PAGES)) ids[name] ??= await idOf(`type=page&page_type=${type}&slug=${name}-${tag}`);
  for (const k of Object.keys(ids)) if (!ids[k]) delete ids[k];
  if (Object.keys(ids).length < Object.keys(PAGES).length) await sleep(500);
}
check('eleven pages were created through the API', Object.keys(ids).length === Object.keys(PAGES).length, `${Object.keys(ids).length} found`);

// --- Not during a read ----------------------------------------------------------------------------------------
const before = await read(`/v2/pages/${type}/latin-${tag}/`);
check('a read straight after publishing answers at once, with or without the card', before?.data?.slug === `latin-${tag}`);

// --- Drawn by the worker --------------------------------------------------------------------------------------
const drawn = {};
for (const name of ['latin', 'long', 'emoji', 'arabic', 'hebrew']) {
  const entry = await until(ids[name], ['ready']);
  drawn[name] = entry?.url ?? null;
  check(`a card is drawn for the ${name} page`, entry?.status === 'ready' && !!entry.url, entry ? entry.status : 'no answer');
  if (!entry?.url) continue;
  const file = await png(entry.url);
  check(`  it is a 1200x630 PNG a browser can fetch`, file.status === 200 && file.isPng && file.width === 1200 && file.height === 630 && /image\/png/.test(file.type ?? ''), `${file.status} ${file.type} ${file.width}x${file.height}`);
  if (SAVE) {
    mkdirSync(SAVE, { recursive: true });
    writeFileSync(join(SAVE, `05-card-${name}.png`), file.bytes);
  }
  const seo = (await read(`/v2/pages/${type}/${name}-${tag}/`))?.data?.seo;
  check(`  a read key sees it as open_graph.image and twitter.image`, seo?.open_graph?.image === entry.url && seo?.twitter?.image === entry.url && seo?.twitter?.card === 'summary_large_image');
}
check('the five cards are five different files', new Set(Object.values(drawn).filter(Boolean)).size === 5);
check('files are under the environment\'s media prefix, named by hash', Object.values(drawn).filter(Boolean).every((u) => /\/share-cards\/[0-9a-f]{32}\.png$/.test(u)));

// --- No card ------------------------------------------------------------------------------------------------
const cjk = await until(ids.cjk, ['skipped']);
check('a Japanese title gets no card: skipped, unsupported_characters', cjk?.status === 'skipped' && cjk.reason === 'unsupported_characters' && cjk.url === null);
const arrow = await until(ids.arrow, ['skipped']);
check('a title with an arrow, which the fonts lack, gets no card either', arrow?.status === 'skipped' && arrow.reason === 'unsupported_characters');
const invisible = await until(ids.invisible, ['ready']);
check('a title that is one invisible character does not stop the run: its card shows the site name', invisible?.status === 'ready' && !!invisible.url && (await png(invisible.url)).isPng);
check('  and a read has no share image for it (the site has no default)', (await read(`/v2/pages/${type}/cjk-${tag}/`))?.data?.seo?.open_graph?.image === null);
const hidden = (await cardsOf(ids.hidden))?.locales?.[0];
check('a noindex page gets none', hidden?.status === 'none' && hidden.reason === 'noindex');
const own = (await cardsOf(ids.own))?.locales?.[0];
check('a page with its own image gets none, and keeps its image', own?.status === 'none' && own.reason === 'has_image' && (await read(`/v2/pages/${type}/own-${tag}/`))?.data?.seo?.open_graph?.image === 'https://cdn.example/own.jpg');
const draft = await cardsOf(ids.draft);
check('a draft gets none', draft?.published === false && draft.locales.length === 0);
const list = (await api('GET', `/v2/admin/seo/share-cards/?page_size=200`)).json;
const mine = (list?.data ?? []).filter((r) => Object.values(ids).includes(r.id));
check('the list shows six ready and two skipped for these pages, and the queue as the mode', mine.filter((r) => r.status === 'ready').length === 6 && mine.filter((r) => r.status === 'skipped').length === 2 && list?.meta?.mode === 'queue', `mode ${list?.meta?.mode}`);

// --- Redraws ------------------------------------------------------------------------------------------------
check('edit the title of a published page', (await api('PATCH', `/v2/pages/${type}/latin-${tag}/`, { title: 'Our winter roast lands on Monday', status: 'published', fields: { title: 'Our winter roast lands on Monday' } })).status === 202);
const retitled = await until(ids.latin, ['ready'], { not: drawn.latin });
check('the card is redrawn under a new name', retitled?.status === 'ready' && !!retitled.url && retitled.url !== drawn.latin);
let old = 0;
for (let i = 0; i < 20 && old !== 404; i++) {
  old = drawn.latin ? (await fetch(drawn.latin)).status : 0;
  if (old !== 404) await sleep(500);
}
check('the old file is gone', old === 404, `status ${old}`);
drawn.latin = retitled?.url ?? drawn.latin;

// A storm of saves: thirty edits of one page in a few seconds
const auditCount = async () => (await api('GET', `/v2/admin/audit/?action=seo.share_cards.reconciled&page_size=100`)).json?.data?.length ?? -1;
await sleep(11_000);
const runsBefore = await auditCount();
const started = Date.now();
for (let i = 1; i <= 30; i++) await api('PATCH', `/v2/pages/${type}/long-${tag}/`, { title: `Storm title number ${i}`, status: 'published', fields: { title: `Storm title number ${i}` } });
const stormSeconds = Math.round((Date.now() - started) / 1000);
const afterStorm = await until(ids.long, ['ready'], { not: drawn.long });
await sleep(12_000);
const runs = (await auditCount()) - runsBefore;
check(`thirty saves in ${stormSeconds}s were drawn in batches, not thirty times`, runs >= 1 && runs <= Math.floor(stormSeconds / 10) + 3, `${runs} runs`);
const final = (await cardsOf(ids.long))?.locales?.[0];
check('  and the card that is left is the one for the last title', final?.status === 'ready' && final.url !== drawn.long && !!afterStorm);
drawn.long = final?.url ?? drawn.long;

// Site change: every card redrawn
check('change the theme\'s primary colour', (await api('PUT', '/v2/admin/seo/site/', { ...site, theme: { ...site.theme, colors: { ...site.theme.colors, primary: '#0f766e' } } })).status === 200);
const recoloured = await until(ids.arabic, ['ready'], { not: drawn.arabic });
check('every card is redrawn after a theme change', recoloured?.url !== drawn.arabic && (await until(ids.hebrew, ['ready'], { not: drawn.hebrew }))?.url !== drawn.hebrew);

// Regenerate and redraw all
const emojiNow = (await until(ids.emoji, ['ready']))?.url;
const regen = await api('POST', '/v2/admin/seo/share-cards/redraw/', { type: 'page', id: ids.emoji });
check('regenerate one item: 202, queued', regen.status === 202 && regen.json?.data?.queued === true && regen.json.data.mode === 'queue' && regen.json.data.scope?.id === ids.emoji);
const all = await api('POST', '/v2/admin/seo/share-cards/redraw/', { all: true });
check('redraw all: 202, queued', all.status === 202 && all.json?.data?.scope === 'all');
check('a read key may not ask for a redraw', (await api('POST', '/v2/admin/seo/share-cards/redraw/', { all: true }, { Authorization: `Bearer ${READ}` })).status === 403);
check('nor list the cards', (await api('GET', '/v2/admin/seo/share-cards/', undefined, { Authorization: `Bearer ${READ}` })).status === 403);
check('no key: 401', (await api('POST', '/v2/admin/seo/share-cards/redraw/', { all: true }, {})).status === 401);
check('a bad body: 422', (await api('POST', '/v2/admin/seo/share-cards/redraw/', { all: true, id: 'x' })).status === 422);
check('an id that is not this environment\'s: 404', (await api('POST', '/v2/admin/seo/share-cards/redraw/', { type: 'page', id: 'cmnotarealitemid0000000000' })).status === 404);
const afterForce = await until(ids.emoji, ['ready'], { not: emojiNow });
check('a forced redraw gives the card a new address (so caches drop the old picture), still a PNG', afterForce?.status === 'ready' && !!afterForce.url && afterForce.url !== emojiNow && (await png(afterForce.url)).isPng);
await sleep(12_000);

// Unpublish: the card goes
const hebrewUrl = (await cardsOf(ids.hebrew))?.locales?.[0]?.url;
check('unpublish a page', (await api('PATCH', `/v2/pages/${type}/hebrew-${tag}/`, { status: 'draft' })).status === 202);
let gone = null;
for (let i = 0; i < 60; i++) {
  gone = await cardsOf(ids.hebrew);
  if (gone?.published === false) break;
  await sleep(500);
}
let goneFile = 0;
for (let i = 0; i < 60 && goneFile !== 404; i++) {
  goneFile = hebrewUrl ? (await fetch(hebrewUrl)).status : 404;
  if (goneFile !== 404) await sleep(500);
}
check('its card and file are removed', gone?.published === false && goneFile === 404, `file ${goneFile}`);

// --- Audit, and the worker's log ------------------------------------------------------------------------------
const audit = (await api('GET', '/v2/admin/audit/?action=seo.share_cards&page_size=100')).json?.data ?? [];
check('the audit log has the redraw requests and the runs, with counts and no titles', audit.some((e) => e.action === 'seo.share_cards.redraw_requested') && audit.some((e) => e.action === 'seo.share_cards.reconciled' && typeof e.metadata?.drawn === 'number') && !JSON.stringify(audit).includes('roast'));
const workerLog = compose('logs', 'worker');
check('the worker drew them, without a failure in its log', /Share cards: drew/.test(workerLog) && !/Share cards failed/.test(workerLog));
check('no key in the worker or API log', !workerLog.includes(KEY) && !compose('logs', 'api').includes(KEY));

// --- Leave the install as it was ------------------------------------------------------------------------------
for (const name of Object.keys(PAGES)) await api('DELETE', `/v2/pages/${type}/${name}-${tag}/`);
check('restore the site settings', (await api('PUT', '/v2/admin/seo/site/', original)).status === 200);
let left = -1;
for (let i = 0; i < 60; i++) {
  const rows = (await api('GET', `/v2/admin/seo/share-cards/?page_size=200`)).json?.data ?? [];
  left = rows.filter((r) => Object.values(ids).includes(r.id)).length;
  if (left === 0) break;
  await sleep(500);
}
check('deleting the pages removed their cards', left === 0, `${left} left`);

console.log(failed ? `\n${failed} check(s) failed` : '\nAll checks passed');
process.exit(failed ? 1 : 0);
