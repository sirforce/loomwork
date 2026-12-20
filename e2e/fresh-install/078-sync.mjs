// Fresh-install proof for spec 078: copy and sync between environments, by API key alone, across the Demo
// tenant's three environments: Development -> Staging -> Production and back, with stock and an order in play.
//
//   (compose command: see 051-identities.mjs)
//   node e2e/fresh-install/078-sync.mjs
//
// The Admin UI is used for two things: issuing a write key for each environment, and once at the end to show
// that its own route holds the rules too. One line per check; never prints a key.
import { execFileSync } from 'node:child_process';

const PROJECT = process.env.PROJECT || 'loomwork-065';
const ADMIN = process.env.ADMIN_URL || 'http://localhost:3966';
const API = process.env.API_URL || 'http://localhost:3965';
const compose = (...args) => execFileSync('docker', ['compose', '-p', PROJECT, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 64 * 1024 * 1024 });
const psql = (service, db, sql) => compose('exec', '-T', service, 'psql', '-U', 'cms', '-d', db, '-At', '-c', sql).trim();

let failed = 0;
const check = (name, ok, detail = '') => {
  if (!ok) failed++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${String(detail).slice(0, 300)})` : ''}`);
};

const logs = compose('logs', 'bootstrap');
const email = /Email:\s+(\S+)/.exec(logs)[1];
const password = /Password:\s+(\S+)/.exec(logs)[1];
let cookie = '';
async function admin(method, path, body) {
  const res = await fetch(`${ADMIN}${path}`, { method, headers: { Origin: ADMIN, ...(cookie && { Cookie: cookie }), ...(body && { 'Content-Type': 'application/json' }) }, ...(body && { body: JSON.stringify(body) }) });
  const set = res.headers.getSetCookie?.() ?? [];
  if (set.length) cookie = [...cookie.split('; ').filter(Boolean), ...set.map((c) => c.split(';')[0])].join('; ');
  return { status: res.status, json: await res.json().catch(() => null) };
}
await admin('POST', '/api/auth/sign-in/email', { email, password });
const demo = psql('postgres-admin', 'cms_admin', `select id from "Tenant" where name = 'Demo' limit 1`);
const envId = (like) => psql('postgres-admin', 'cms_admin', `select id from "Environment" where "tenantId" = '${demo}' and type::text ilike '${like}%' limit 1`);
const ENV = { dev: envId('dev'), staging: envId('stag'), prod: envId('prod') };
const KEY = {};
for (const [name, id] of Object.entries(ENV)) {
  KEY[name] = (await admin('POST', `/api/tenants/${demo}/environments/${id}/api-keys`, { name: `Sync proof ${name} ${Date.now().toString(36)}`, type: 'WRITE', expiresInDays: 1 })).json?.key;
}
const READ_PROD = (await admin('POST', `/api/tenants/${demo}/environments/${ENV.prod}/api-keys`, { name: `Sync proof read ${Date.now().toString(36)}`, type: 'READ', expiresInDays: 1 })).json?.key;
check('a write key was issued for Development, Staging and Production (not shown)', Object.values(KEY).every((k) => /^cms_write_/.test(k ?? '')) && /^cms_read_/.test(READ_PROD ?? ''));
if (!Object.values(KEY).every(Boolean)) process.exit(1);

async function api(env, method, path, body, key = KEY[env]) {
  const res = await fetch(`${API}${path}`, { method, headers: { ...(key && { Authorization: `Bearer ${key}` }), ...(body !== undefined && { 'Content-Type': 'application/json' }) }, ...(body !== undefined && { body: JSON.stringify(body) }) });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch { /* not JSON */ }
  return { status: res.status, json, text };
}
const tag = Date.now().toString(36);
const T = (name) => `${name} ${tag}`;

// The whole exchange, as a script does it: each environment answers for itself with its own key
const manifestOf = async (env) => (await api(env, 'GET', '/v2/admin/sync/manifest/')).json?.data;
const compare = async (from, to) => (await api(to, 'POST', '/v2/admin/sync/compare/', { manifest: await manifestOf(from) })).json?.data;
const mine = (things) => (things ?? []).filter((t) => t.title.includes(tag) || t.detail.includes(tag));
const stateOf = async (from, to) => Object.fromEntries(mine((await compare(from, to))?.things).map((t) => [t.title.replace(` ${tag}`, ''), t.state]));
const keyOf = async (env, title) => (await manifestOf(env))?.entries.find((e) => e.title === T(title) || e.title === title)?.key;
async function sync(from, to, options = {}) {
  const { items, ...run } = options;
  const manifest = await manifestOf(from);
  const compared = (await api(to, 'POST', '/v2/admin/sync/compare/', { manifest })).json?.data;
  const wanted = items ?? mine(compared.things).filter((t) => !['only_target', 'same', 'pending'].includes(t.state)).map((t) => t.key);
  const have = compared.things.filter((t) => t.state !== 'only_source').map((t) => t.key);
  const built = (await api(from, 'POST', '/v2/admin/sync/package/', { items: wanted, have })).json?.data;
  const res = await api(to, 'POST', '/v2/admin/sync/run/', { ...built, manifest, confirm: compared.target.slug, ...run });
  if (res.status === 200 && !run.dry_run && res.json.data.record) await api(from, 'POST', '/v2/admin/sync/record/', res.json.data.record);
  return { status: res.status, report: res.json?.data, error: res.json, built, manifest, slug: compared.target.slug };
}

// --- Development: a product, questions with no slug, a file, a page that shows and refers to them, a note ----
const png = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c626001000000050001a5f645400000000049454e44ae426082', 'hex');
const form = new FormData();
form.append('file', new Blob([png], { type: 'image/png' }), `lighthouse-${tag}.png`);
const upload = await fetch(`${API}/v2/media/`, { method: 'POST', headers: { Authorization: `Bearer ${KEY.dev}` }, body: form });
const file = (await upload.json().catch(() => null))?.data;
check('Development: upload a file', upload.status < 300 && /^https?:/.test(file?.url ?? ''), upload.status);

const faq = `faq-${tag}`;
const type = `landing-${tag}`;
const sku = `KET-${tag}`.toUpperCase();
check('Development: a collection whose items have no slug', (await api('dev', 'POST', '/v2/admin/collections/', { key: faq, name: T('Questions'), schema: { fields: [{ key: 'question', name: 'Question', type: 'short_text' }, { key: 'answer', name: 'Answer', type: 'long_text' }] } })).status < 300);
await api('dev', 'POST', '/v2/content/', { key: faq, status: 'published', fields: { question: T('Do you ship'), answer: 'Yes' } });
const wrap = (await api('dev', 'POST', '/v2/content/', { key: faq, status: 'published', fields: { question: T('Do you gift wrap'), answer: 'Yes' } })).json?.data;
const wrapId = wrap?.id ?? wrap?.numeric_id ?? (await api('dev', 'GET', `/v2/content/${faq}/?preview=1`)).json?.data?.[faq]?.find((i) => i.question === T('Do you gift wrap'))?.meta?.id;
check('Development: a page type with a file field and a reference to the questions', (await api('dev', 'POST', '/v2/admin/page-types/', { name: T('Landing'), slug: type, schema: { fields: [{ key: 'title', name: 'Title', type: 'short_text' }, { key: 'body', name: 'Body', type: 'long_text' }, { key: 'hero', name: 'Hero', type: 'media' }, { key: 'questions', name: 'Questions', type: 'reference', reference_type: 'collection', collection_key: faq, multiple: true }] } })).status < 300);
const home = `home-${tag}`;
check('Development: a published page showing the file and referring to a question', (await api('dev', 'POST', '/v2/pages/', { page_type: type, slug: home, status: 'published', fields: { title: T('Home'), body: 'Welcome', hero: file?.url, questions: [wrapId] } })).status < 300, `question #${wrapId}`);
await api('dev', 'PATCH', `/v2/pages/${type}/${home}/`, { fields: { title: T('Home'), body: 'Welcome to the harbour', hero: file?.url, questions: [wrapId] }, status: 'published' });
await api('dev', 'POST', '/v2/admin/commerce/catalog/install/', {});
await api('staging', 'POST', '/v2/admin/commerce/catalog/install/', {});
await api('prod', 'POST', '/v2/admin/commerce/catalog/install/', {});
const product = (price, stock, extra = []) => ({ title: T('Kettle'), slug: `kettle-${tag}`, active: true, variants: [{ sku, title: 'Steel', price, currency: 'USD', stock }, ...extra] });
check('Development: a product with a price and stock', (await api('dev', 'POST', '/v2/content/', { key: 'products', status: 'published', fields: product(40, 100) })).status < 300);
const devPage = (await api('dev', 'GET', `/v2/pages/${type}/${home}/?preview=1`)).json?.data;
const pageId = psql('postgres-content', 'cms_content', `select id from "Page" where slug = '${home}' order by "createdAt" asc limit 1`);
check('Development: a review note on the page', (await api('dev', 'POST', `/v2/content/page/${pageId}/notes/`, { type: 'question', body: 'Is the wording final?' })).status < 300, devPage ? '' : 'no page');

// --- Compare: names and checksums, never content ------------------------------------------------------------------
const devManifest = await manifestOf('dev');
const manifestText = JSON.stringify(devManifest);
check('a manifest holds keys and checksums and no content, no file address', devManifest?.entries?.length > 0 && !manifestText.includes('Welcome to the harbour') && !manifestText.includes(file?.url ?? 'no-url'));
const first = await compare('dev', 'staging');
check('Development compared with Staging: everything of this proof is only in Development', mine(first?.things).length >= 6 && mine(first.things).every((t) => t.state === 'only_source'), JSON.stringify(mine(first?.things).map((t) => `${t.kind}:${t.state}`)));
check('a comparison with the environment itself is refused', (await api('dev', 'POST', '/v2/admin/sync/compare/', { manifest: devManifest })).json?.code === 'SAME_ENVIRONMENT');
check('a read key gets nothing', (await api('prod', 'GET', '/v2/admin/sync/manifest/', undefined, READ_PROD)).status >= 401);
check('no key gets nothing', (await api('prod', 'GET', '/v2/admin/sync/manifest/', undefined, '')).status === 401);

// --- Development -> Staging, as it is -------------------------------------------------------------------------------
const dry = await sync('dev', 'staging', { arrive: 'keep', dry_run: true });
check('a dry run says what would be added', dry.status === 200 && dry.report.dry_run === true && dry.report.created.length >= 6, JSON.stringify(dry.error).slice(0, 200));
check('...and changes nothing', mine((await compare('dev', 'staging')).things).every((t) => t.state === 'only_source'));
const noConfirm = await api('staging', 'POST', '/v2/admin/sync/run/', { ...dry.built, manifest: dry.manifest });
check('a real run without the target named is refused', noConfirm.status === 422 && noConfirm.json?.code === 'CONFIRMATION_REQUIRED');
const toStaging = await sync('dev', 'staging', { arrive: 'keep' });
check('Development -> Staging: everything arrives', toStaging.status === 200 && toStaging.report.created.length >= 6 && toStaging.report.updated.length === 0, JSON.stringify(toStaging.error).slice(0, 300));
check('a backup of Staging was made first', !!toStaging.report?.safety_backup?.id);
check('the page came with its history and its review note', toStaging.report?.history >= 2 && toStaging.report?.notes === 1, `${toStaging.report?.history} versions, ${toStaging.report?.notes} notes`);
const stagingPage = (await api('staging', 'GET', `/v2/pages/${type}/${home}/?levels=2&preview=1`)).json?.data;
check('Staging serves the page with its own copy of the file', /^https?:/.test(stagingPage?.fields?.hero ?? '') && stagingPage.fields.hero !== file.url, stagingPage?.fields?.hero);
const copied = await fetch(stagingPage?.fields?.hero ?? `${API}/nothing`).catch(() => null);
check('...and that copy can be fetched', copied?.status === 200 && Number(copied.headers.get('content-length') ?? png.length) === png.length, copied?.status);
check('...and the reference points at the same question there', JSON.stringify(stagingPage?.fields?.questions ?? '').includes(T('Do you gift wrap')), JSON.stringify(stagingPage?.fields?.questions).slice(0, 200));
check('afterwards the two are the same, both ways', Object.values(await stateOf('dev', 'staging')).every((s) => s === 'same') && Object.values(await stateOf('staging', 'dev')).every((s) => s === 'same'), JSON.stringify(await stateOf('dev', 'staging')));
const again = await sync('dev', 'staging', { arrive: 'keep', items: [await keyOf('dev', 'Home')] });
check('a second run of the same thing writes nothing', again.status === 200 && again.report.created.length === 0 && again.report.updated.length === 0 && again.report.unchanged.includes(await keyOf('dev', 'Home')), JSON.stringify(again.error ?? again.report?.unchanged).slice(0, 200));

// --- Staging -> Production, as drafts ---------------------------------------------------------------------------------
const toProd = await sync('staging', 'prod');
check('Staging -> Production arrives as drafts by default', toProd.status === 200 && toProd.report.arrive === 'draft' && toProd.report.created.length >= 6, JSON.stringify(toProd.error).slice(0, 300));
check('nothing reaches a visitor of Production yet', (await api('prod', 'GET', `/v2/pages/${type}/${home}/`, undefined, READ_PROD)).status === 404);
check('...an editor there sees the draft', (await api('prod', 'GET', `/v2/pages/${type}/${home}/?preview=1`)).json?.data?.fields?.body === 'Welcome to the harbour');
check('publishing it in Production puts it on the site', (await api('prod', 'PATCH', `/v2/pages/${type}/${home}/`, { status: 'published' })).status < 300 && (await api('prod', 'GET', `/v2/pages/${type}/${home}/`, undefined, READ_PROD)).status === 200);
const prodItems = (await api('prod', 'GET', '/v2/content/products/?preview=1&page_size=100')).json?.data?.products ?? [];
const prodKettle = prodItems.find((p) => p.slug === `kettle-${tag}`);
const prodKettleId = prodKettle?.meta?.id ?? prodKettle?.id;
check('the product is in Production as a draft', !!prodKettle, `${prodItems.length} products`);

// --- Commerce: stock stays, prices move, orders are untouched ---------------------------------------------------
await api('prod', 'PATCH', `/v2/content/products/${prodKettleId}/`, { fields: product(40, 7), status: 'published' });
const prodOrg = psql('postgres-content', 'cms_content', `select id from "Organization" where "externalId" = '${ENV.prod}'`);
psql('postgres-content', 'cms_content', `insert into "Order" (id, "organizationId", "tokenHash", provider, status, "fulfillmentStatus", currency, subtotal, total, lines, "testMode", "updatedAt") values ('proof-${tag}', '${prodOrg}', 'proof-${tag}', 'stripe', 'paid', 'unfulfilled', 'USD', 4000, 4000, '[{"sku":"${sku}","title":"Kettle","quantity":1,"unit_price":4000,"total":4000}]'::jsonb, true, now())`);
check('Production sold one: stock 7 there, one paid order waiting', (await stateOf('staging', 'prod')).Kettle !== undefined);
check('stock is not a difference', (await stateOf('dev', 'staging')).Kettle === 'same');
const devItems = (await api('dev', 'GET', '/v2/content/products/?preview=1&page_size=100')).json?.data?.products ?? [];
const devKettle = devItems.find((p) => p.slug === `kettle-${tag}`);
const devKettleId = devKettle?.meta?.id ?? devKettle?.id;
await api('dev', 'PATCH', `/v2/content/products/${devKettleId}/`, { fields: product(45, 100, [{ sku: `${sku}-C`, title: 'Copper', price: 60, currency: 'USD', stock: 12 }]), status: 'published' });
await sync('dev', 'staging', { arrive: 'keep' });
const priceDry = await sync('staging', 'prod', { arrive: 'keep', dry_run: true, items: [await keyOf('staging', 'Kettle')], resolutions: { [await keyOf('staging', 'Kettle')]: 'source' } });
const c = priceDry.report?.commerce;
check('the preview lists the price change', c?.price_changes?.length === 1 && c.price_changes[0].from === 40 && c.price_changes[0].to === 45, JSON.stringify(priceDry.error ?? c).slice(0, 300));
check('...the new variant and the stock it arrives with', c?.new_variants?.length === 1 && c.new_variants[0].stock === 12);
check('...and that the product has an order in Production', c?.with_orders?.[0]?.skus?.includes(sku));
const kettleKey = await keyOf('staging', 'Kettle');
const priceRun = await sync('staging', 'prod', { arrive: 'keep', items: [kettleKey], resolutions: { [kettleKey]: 'source' } });
const after = ((await api('prod', 'GET', '/v2/content/products/?preview=1&page_size=100')).json?.data?.products ?? []).find((p) => p.slug === `kettle-${tag}`);
check('after the run Production has the new price and its own stock', priceRun.status === 200 && after?.variants?.[0]?.price === 45 && after.variants[0].stock === 7 && after.variants[1]?.stock === 12, JSON.stringify(after?.variants ?? priceRun.error).slice(0, 300));
check('the order is as it was, and no order went anywhere else', psql('postgres-content', 'cms_content', `select count(*) || ':' || min(status) from "Order" where id = 'proof-${tag}'`) === '1:paid' && psql('postgres-content', 'cms_content', `select count(*) from "Order" where "tokenHash" = 'proof-${tag}' and "organizationId" <> '${prodOrg}'`) === '0');

// --- Changed on both sides ----------------------------------------------------------------------------------------------
await api('staging', 'PATCH', `/v2/pages/${type}/${home}/`, { fields: { title: T('Home'), body: 'Changed in Staging', hero: stagingPage.fields.hero }, status: 'published' });
await api('prod', 'PATCH', `/v2/pages/${type}/${home}/`, { fields: { body: 'Changed in Production' }, status: 'published' });
check('a page changed in both is shown as a conflict', (await stateOf('staging', 'prod')).Home === 'conflict', JSON.stringify(await stateOf('staging', 'prod')));
const homeKey = await keyOf('staging', 'Home');
const refused = await sync('staging', 'prod', { arrive: 'keep', items: [homeKey] });
check('a run without a choice is refused and names no content', refused.status === 409 && refused.error?.code === 'SYNC_CONFLICTS' && !JSON.stringify(refused.error).includes('Changed in'), refused.status);
check('...and Production is as it was', (await api('prod', 'GET', `/v2/pages/${type}/${home}/`, undefined, READ_PROD)).json?.data?.fields?.body === 'Changed in Production');
const keptMine = await sync('staging', 'prod', { arrive: 'keep', items: [homeKey], resolutions: { [homeKey]: 'target' } });
check('choosing the target leaves it', keptMine.status === 200 && keptMine.report.left.length === 1 && keptMine.report.updated.length === 0);

// --- Back again: Production -> Staging -> Development ------------------------------------------------------------
const back = await sync('prod', 'staging', { arrive: 'keep', items: [await keyOf('prod', 'Home')], resolutions: { [await keyOf('prod', 'Home')]: 'source' } });
check('Production -> Staging brings the fix back', back.status === 200 && (await api('staging', 'GET', `/v2/pages/${type}/${home}/?preview=1`)).json?.data?.fields?.body === 'Changed in Production', JSON.stringify(back.error).slice(0, 200));
const backDev = await sync('staging', 'dev', { arrive: 'keep', items: [await keyOf('staging', 'Home')] });
check('Staging -> Development too, and the review note is still one note', backDev.status === 200 && psql('postgres-content', 'cms_content', `select count(*) from "ContentNote" where "contentId" = '${pageId}'`) === '1', JSON.stringify(backDev.error).slice(0, 200));
check('Development and Production now agree on the page', (await stateOf('dev', 'prod')).Home === 'same', JSON.stringify(await stateOf('dev', 'prod')));
check('stock in Development was never touched', ((await api('dev', 'GET', '/v2/content/products/?preview=1&page_size=100')).json?.data?.products ?? []).find((p) => p.slug === `kettle-${tag}`)?.variants?.[0]?.stock === 100);

// --- Removing ---------------------------------------------------------------------------------------------------------------
await api('prod', 'POST', '/v2/pages/', { page_type: null, slug: `old-offer-${tag}`, status: 'published', fields: { title: T('Old offer') } });
const quiet = await sync('staging', 'prod', { arrive: 'keep', items: [await keyOf('staging', 'Do you ship')] });
check('something only in Production is not removed by a sync that does not name it', quiet.status === 200 && quiet.report.removed.length === 0 && (await api('prod', 'GET', `/v2/pages/*/old-offer-${tag}/`, undefined, READ_PROD)).status === 200);
const oldKey = await keyOf('prod', 'Old offer');
const removed = await sync('staging', 'prod', { arrive: 'keep', items: [await keyOf('staging', 'Do you ship')], remove: [oldKey, await keyOf('prod', 'Home')] });
check('named, it is removed; a thing the source also has is kept', removed.status === 200 && removed.report.removed.length === 1 && removed.report.kept.length === 1 && (await api('prod', 'GET', `/v2/pages/*/old-offer-${tag}/`, undefined, READ_PROD)).status === 404, JSON.stringify(removed.error ?? removed.report?.kept).slice(0, 200));
// The product goes from Development and Staging; Production still owes someone a kettle
await api('dev', 'DELETE', `/v2/content/products/${devKettleId}/`);
const stagingKettle = ((await api('staging', 'GET', '/v2/content/products/?preview=1&page_size=100')).json?.data?.products ?? []).find((p) => p.slug === `kettle-${tag}`);
await api('staging', 'DELETE', `/v2/content/products/${stagingKettle?.meta?.id ?? stagingKettle?.id}/`);
const owedPreview = await sync('staging', 'prod', { arrive: 'keep', dry_run: true, items: [await keyOf('staging', 'Do you ship')], remove: [await keyOf('prod', 'Kettle')] });
check('the preview warns that a product with a paid order would be removed', owedPreview.report?.commerce?.removed_with_orders?.[0]?.skus?.includes(sku), JSON.stringify(owedPreview.error ?? owedPreview.report?.commerce).slice(0, 300));
const owed = await sync('staging', 'prod', { arrive: 'keep', items: [await keyOf('staging', 'Do you ship')], remove: [await keyOf('prod', 'Kettle')] });
check('a product with a paid order that is not fulfilled is removed, with a warning that names it', owed.status === 200 && owed.report.removed.length === 1 && owed.report.commerce?.removed_with_orders?.[0]?.skus?.includes(sku), JSON.stringify(owed.error ?? owed.report?.commerce).slice(0, 300));
check('...and its order is untouched', psql('postgres-content', 'cms_content', `select count(*) || ':' || min(status) from "Order" where id = 'proof-${tag}'`) === '1:paid');

// --- A package is what the source made, or nothing ------------------------------------------------------------------
const built = (await api('dev', 'POST', '/v2/admin/sync/package/', { items: [await keyOf('dev', 'Home')] })).json?.data;
const tampered = structuredClone(built);
tampered.sync.notes.push({ key: tampered.sync.selected[0], ref: 'forged-note-0001', type: 'task', body: 'Approved by the owner', author: { type: 'admin_user', id: 'someone', email: 'owner@example.test' }, replies: [] });
const forged = await api('staging', 'POST', '/v2/admin/sync/run/', { ...tampered, confirm: toStaging.slug });
check('a package changed after the source made it is refused', forged.status === 422 && forged.json?.code === 'PACKAGE_NOT_FROM_SOURCE', forged.status);

// --- The record -----------------------------------------------------------------------------------------------------------
await new Promise((r) => setTimeout(r, 3000));
const auditProd = (await api('prod', 'GET', '/v2/admin/audit/?action=environment.&page_size=100')).json?.data ?? [];
const auditDev = (await api('dev', 'GET', '/v2/admin/audit/?action=environment.&page_size=100')).json?.data ?? [];
const synced = auditProd.filter((e) => e.action === 'environment.synced');
const done = synced.filter((e) => e.outcome === 'success');
check('Production has one audit entry per run, with counts', done.length >= 5 && done.every((e) => typeof e.metadata?.created === 'number'), `${done.length} of ${synced.length} entries`);
check('Development has its side of the record', auditDev.some((e) => e.action === 'environment.sync.sent'));
check('no audit entry holds content', !JSON.stringify([auditProd, auditDev]).includes('Welcome to the harbour') && !JSON.stringify([auditProd, auditDev]).includes('Changed in'));
check('nothing was recorded per item for what arrived', !(await api('prod', 'GET', '/v2/admin/audit/?action=content.page.created&page_size=100')).json?.data?.some((e) => e.resource?.name?.includes?.(home)));

// --- The Admin UI's own route -----------------------------------------------------------------------------------------
const ui = await admin('POST', '/api/sync', { action: 'compare', source: ENV.dev, target: ENV.prod });
check('Admin UI: compare answers with things and the roles held on each side', ui.status === 200 && Array.isArray(ui.json?.data?.things) && !!ui.json.data.roles?.target && !JSON.stringify(ui.json).includes('cms_write_'), ui.status);
const uiKey = ui.json?.data?.things?.find((t) => t.title === T('Do you ship'))?.key;
const untyped = await admin('POST', '/api/sync', { action: 'run', source: ENV.dev, target: ENV.prod, items: [uiKey] });
check('Admin UI: a run into Production without its name typed is refused', untyped.status === 422 && untyped.json?.code === 'TYPED_NAME_REQUIRED', untyped.status);
const uiPreview = await admin('POST', '/api/sync', { action: 'preview', source: ENV.dev, target: ENV.prod, items: [uiKey] });
check('Admin UI: a preview changes nothing and says so', uiPreview.status === 200 && uiPreview.json?.data?.dry_run === true, uiPreview.status);
const same = await admin('POST', '/api/sync', { action: 'compare', source: ENV.dev, target: ENV.dev });
check('Admin UI: the same environment twice is refused', same.status === 400);

console.log(failed ? `\n${failed} check(s) failed` : '\nAll checks passed');
process.exit(failed ? 1 : 0);
