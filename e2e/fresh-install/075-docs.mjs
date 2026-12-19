// Fresh-install proof for spec 075: versioned documentation workspaces, by API key alone.
//
//   (compose command: see 051-identities.mjs)
//   node e2e/fresh-install/075-docs.mjs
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
const issue = async (type) => (await admin('POST', `/api/tenants/${demo}/environments/${dev}/api-keys`, { name: `Docs proof ${type} ${Date.now().toString(36)}`, type, expiresInDays: 1 })).json?.key;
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
const read = async (path, key = READ) => {
  const res = await fetch(`${API}/v2/docs/${path}`, { headers: { Authorization: `Bearer ${key}` } });
  return { status: res.status, data: res.status === 200 ? (await res.json()).data : null };
};
const text = async (path) => (await fetch(`${API}${path}`, { headers: { Authorization: `Bearer ${READ}` } })).text();
const docs = (method, path, body) => api(method, `/v2/admin/docs/${path}`, body);

const tag = Date.now().toString(36);
const ws = `manual-${tag}`;
const original = (await api('GET', '/v2/admin/seo/site/')).json?.data ?? {};
const site = { ...original, name: 'Harbor Table', base_url: 'https://harbortable.example', noindex: false };
check('save the site address', (await api('PUT', '/v2/admin/seo/site/', site)).status === 200);

// --- A workspace, a version, a tree of pages ---------------------------------------------------------------
const made = await docs('POST', '', { key: ws, name: 'Manual' });
check('create a workspace', made.status === 201 && made.json?.data?.latest === null && made.json?.data?.url_pattern === '/docs/{workspace}/{version}/{path}', `${made.status}`);
check('  the same key again is refused', (await docs('POST', '', { key: ws, name: 'Again' })).status === 409);
check('  a version cannot be called latest', (await docs('POST', `${ws}/versions/`, { label: 'latest' })).status === 422);
const v1 = await docs('POST', `${ws}/versions/`, { label: '1.0' });
check('create version 1.0: a draft, nothing copied', v1.status === 201 && v1.json?.data?.version?.status === 'draft' && v1.json?.data?.copied === 0);
const page = (label, body) => docs('POST', `${ws}/versions/${label}/pages/`, body);
const p = async (slug, title, parent, extra = {}) => (await page('1.0', { slug, title, body: `<p>${title} in 1.0</p>`, status: 'published', ...(parent && { parent }), ...extra })).status;
check('create five pages in a tree', (await Promise.all([p('intro', 'Introduction')])).concat([await p('guides', 'Guides'), await p('install', 'Install', 'guides', { summary: 'How to install' }), await p('linux', 'On Linux', 'install'), await p('upgrade', 'Upgrade', 'guides')]).every((s) => s === 201));
check('  a page cannot go under itself or under what is below it', (await docs('PATCH', `${ws}/versions/1.0/pages/guides/`, { parent: 'linux' })).status === 422);
check('  nor take a name that is in use', (await page('1.0', { slug: 'intro', title: 'Again' })).status === 409);
const listed = (await docs('GET', `${ws}/versions/1.0/pages/`)).json?.data?.pages ?? [];
check('the pages come back in tree order with their paths', listed.map((x) => x.path).join() === 'intro,guides,guides/install,guides/install/linux,guides/upgrade', listed.map((x) => x.path).join());

check('nothing is delivered while the version is a draft', (await read(`${ws}/1.0/`)).status === 404 && !(await read('')).data.some((w) => w.key === ws));
check('  a write key with preview reads it', (await read(`${ws}/1.0/?preview=1`, KEY)).status === 200);
check('  a read key may not preview', (await read(`${ws}/1.0/?preview=1`)).status === 403);
check('a draft version cannot be made the latest', (await docs('POST', `${ws}/versions/1.0/make-latest/`)).status === 409);
const pub1 = await docs('PATCH', `${ws}/versions/1.0/`, { status: 'published' });
check('publish 1.0: the first published version becomes the latest', pub1.status === 200 && pub1.json?.data?.latest === '1.0');

// --- Delivery ---------------------------------------------------------------------------------------------------
const tree = (await read(`${ws}/latest/`)).data;
check('the tree by `latest`', tree?.version?.label === '1.0' && tree.pages.map((x) => x.slug).join() === 'intro,guides' && tree.pages[1].children.map((x) => x.path).join() === 'guides/install,guides/upgrade' && tree.pages[1].children[0].summary === 'How to install');
const install = (await read(`${ws}/1.0/guides/install/`)).data;
check('a page by its path, with breadcrumbs, previous and next', install?.title === 'Install' && install.fields.body === '<p>Install in 1.0</p>' && install.breadcrumbs.map((b) => b.path).join() === 'guides,guides/install' && install.previous?.path === 'guides' && install.next?.path === 'guides/install/linux');
check('  the same page by `latest`', (await read(`${ws}/latest/guides/install/`)).data?.title === 'Install');
check('  a wrong path is not found', (await read(`${ws}/1.0/install/`)).status === 404 && (await read(`${ws}/1.0/intro/install/`)).status === 404 && (await read(`${ws}/9.9/intro/`)).status === 404);
check('  no key, no answer', (await fetch(`${API}/v2/docs/${ws}/1.0/intro/`)).status === 401);
check('search engines: the latest version is canonical and indexed', install.seo?.canonical === `https://harbortable.example/docs/${ws}/1.0/guides/install` && /^index/.test(install.seo?.robots ?? ''), `${install.seo?.canonical} ${install.seo?.robots}`);

// Doc pages are pages, and in no ordinary page route
const linux = listed.find((x) => x.slug === 'linux');
const plain = (await api('GET', '/v2/pages/*/?page_size=100', undefined, { Authorization: `Bearer ${READ}` })).json?.data ?? [];
check('doc pages are in no ordinary page list or search', !plain.some((x) => x.slug.startsWith('doc-')) && !((await api('GET', '/v2/pages/search/?query=Linux', undefined, { Authorization: `Bearer ${READ}` })).json?.data ?? []).some((x) => x.slug === linux.page_slug));
check('  nor found at a page address by a site', (await api('GET', `/v2/pages/*/${linux.page_slug}/`, undefined, { Authorization: `Bearer ${READ}` })).status === 404);
const editor = await api('GET', `/v2/pages/*/${linux.page_slug}/?preview=1`);
check('  the page editor reads one by its page slug, and is told where it is', editor.status === 200 && editor.json?.data?.doc?.path === 'guides/install/linux' && editor.json.data.doc.version === '1.0');
check('  the page routes refuse to rename it', (await api('PATCH', `/v2/pages/*/${linux.page_slug}/`, { slug: `mine-${tag}` })).status === 422);
check('  history by its id', ((await api('GET', `/v2/content/page/${linux.id}/versions/`)).json?.data ?? []).length >= 1);
check('  a review note on it', (await api('POST', `/v2/content/page/${linux.id}/notes/`, { type: 'question', body: 'Still right for the new release?' })).status === 201);

// --- A new version is a copy ------------------------------------------------------------------------------------
await docs('PATCH', `${ws}/versions/1.0/pages/upgrade/`, { access: { mode: 'restricted', tags: ['members'] } });
const v2 = await docs('POST', `${ws}/versions/`, { label: '2.0' });
check('create 2.0: a draft with a copy of the latest version\'s five pages', v2.status === 201 && v2.json?.data?.copied === 5 && v2.json.data.copied_from === '1.0' && v2.json.data.version.status === 'draft');
const copy = (await docs('GET', `${ws}/versions/2.0/pages/`)).json?.data?.pages ?? [];
check('  the same tree, every page a draft, new pages (not the same ones)', copy.map((x) => x.path).join() === listed.map((x) => x.path).join() && copy.every((x) => x.status === 'draft') && !copy.some((x) => listed.some((o) => o.id === x.id)));
check('  access comes along', copy.find((x) => x.slug === 'upgrade')?.access?.mode === 'restricted');
check('  nothing of it is on the site', (await read(`${ws}/2.0/`)).status === 404 && (await read(`${ws}/latest/`)).data?.version?.label === '1.0');
check('edit and publish pages of 2.0', (await Promise.all(['intro', 'guides', 'install', 'upgrade'].map((slug) => docs('PATCH', `${ws}/versions/2.0/pages/${slug}/`, { status: 'published', ...(slug === 'install' && { body: '<p>Install in 2.0</p>' }) })))).every((r) => r.status === 200));
check('  the original is untouched', (await read(`${ws}/1.0/guides/install/`)).data?.fields?.body === '<p>Install in 1.0</p>');
check('publish 2.0: 1.0 is still the latest', (await docs('PATCH', `${ws}/versions/2.0/`, { status: 'published' })).json?.data?.latest === '1.0');
const newer = (await read(`${ws}/2.0/guides/install/`)).data;
check('  until the switch, 2.0 is noindex and points at 1.0', /^noindex/.test(newer?.seo?.robots ?? '') && newer.seo.canonical.endsWith(`/docs/${ws}/1.0/guides/install`));

// --- Switching the latest ---------------------------------------------------------------------------------------
const race = await Promise.all(['2.0', '1.0', '2.0', '1.0', '2.0', '1.0'].map((label) => docs('POST', `${ws}/versions/${label}/make-latest/`)));
const after = (await docs('GET', `${ws}/`)).json?.data;
check('six switches at once all answer, and exactly one version is the latest', race.every((r) => r.status === 200) && after.versions.filter((v) => v.is_latest).length === 1 && Number(psql('postgres-content', 'cms_content', `select count(*) from "DocVersion" v join "DocWorkspace" w on w.id = v."workspaceId" where w.key = '${ws}' and v."isLatest"`)) === 1);
check('make 2.0 the latest', (await docs('POST', `${ws}/versions/2.0/make-latest/`)).json?.data?.latest === '2.0');
check('  `latest` now reads 2.0', (await read(`${ws}/latest/guides/install/`)).data?.fields?.body === '<p>Install in 2.0</p>');
const old = (await read(`${ws}/1.0/guides/install/`)).data;
check('  1.0 is noindex, points at 2.0, and says where the page is in the latest', /^noindex/.test(old?.seo?.robots ?? '') && old.seo.canonical === `https://harbortable.example/docs/${ws}/2.0/guides/install` && old.latest?.label === '2.0' && old.latest.path === 'guides/install');
const oldLinux = (await read(`${ws}/1.0/guides/install/linux/`)).data;
check('  a page the latest version does not have is its own canonical', oldLinux?.seo?.canonical?.endsWith(`/docs/${ws}/1.0/guides/install/linux`) && oldLinux.latest.path === null);
check('the latest version cannot be archived, unpublished or deleted', (await docs('PATCH', `${ws}/versions/2.0/`, { status: 'archived' })).status === 409 && (await docs('PATCH', `${ws}/versions/2.0/`, { status: 'draft' })).status === 409 && (await docs('DELETE', `${ws}/versions/2.0/`)).status === 409);

// --- Sitemap, llms.txt, members-only ---------------------------------------------------------------------------
const sitemap = await text('/v2/seo/sitemaps/pages.xml');
const mine = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]).filter((u) => u.includes(`/docs/${ws}/`)).sort();
check('the sitemap lists 2.0\'s public, published pages at their docs addresses, and nothing of 1.0', mine.join() === [`https://harbortable.example/docs/${ws}/2.0/guides`, `https://harbortable.example/docs/${ws}/2.0/guides/install`, `https://harbortable.example/docs/${ws}/2.0/intro`].join(), mine.join(' '));
check('  no doc page is listed at a page address', !/\/doc-[a-z0-9]+-/.test(sitemap));
const llms = await text('/v2/seo/llms.txt');
check('  llms.txt the same', llms.includes(`/docs/${ws}/2.0/intro`) && !llms.includes(`/docs/${ws}/1.0/`) && !llms.includes(`/docs/${ws}/2.0/guides/upgrade`));
check('a members-only page is not in the tree and not found', !JSON.stringify((await read(`${ws}/2.0/`)).data).includes('upgrade') && (await read(`${ws}/2.0/guides/upgrade/`)).status === 404);
check('mark 1.0 as open to search engines: it is listed too', (await docs('PATCH', `${ws}/versions/1.0/`, { indexable: true })).status === 200 && (await text('/v2/seo/sitemaps/pages.xml')).includes(`/docs/${ws}/1.0/guides/install/linux`));

// --- Maintainers, review, the Admin UI's path -------------------------------------------------------------------
check('a maintainer must be a member who can edit here', (await docs('PATCH', `${ws}/`, { maintainers: [`stranger-${tag}@elsewhere.example`] })).status === 422);
const kept = await docs('PATCH', `${ws}/`, { maintainers: [email] });
check('  a member is accepted (asked of the Admin UI, signed)', kept.status === 200 && kept.json?.data?.maintainers?.length === 1, `${kept.status} ${kept.json?.message ?? ''}`);
const wf = await docs('POST', 'review-workflow/');
const wfAgain = await docs('POST', 'review-workflow/');
check('install the two-stage review; installing it again changes nothing', wf.status === 200 && wfAgain.json?.data?.installed === false && wfAgain.json.data.workflow.id === wf.json.data.workflow.id);
const stages = (await api('GET', `/v2/workflows/${wf.json.data.workflow.id}/`)).json?.data?.stages ?? [];
check('  content review, then technical review', stages.map((s) => s.name).join() === 'Content review,Technical review');
const through = await admin('GET', '/api/cms/admin/docs/');
check('the Admin UI reads the same through its proxy, for the signed-in person', through.status === 200 && (through.json?.data ?? []).some((w) => w.key === ws), `${through.status}`);

// --- Delete -----------------------------------------------------------------------------------------------------
check('delete a page: the pages under it move up', (await docs('DELETE', `${ws}/versions/1.0/pages/install/`)).status === 200 && ((await docs('GET', `${ws}/versions/1.0/pages/`)).json?.data?.pages ?? []).map((x) => x.path).join() === 'intro,guides,guides/linux,guides/upgrade');
const v3 = await docs('POST', `${ws}/versions/`, { label: '3.0-draft', copy_from: '1.0' });
const gone = await docs('DELETE', `${ws}/versions/3.0-draft/`);
check('delete a draft version: its pages go to the trash', v3.json?.data?.copied === 4 && gone.status === 200 && gone.json?.pages === 4);
check('a workspace with versions cannot be deleted', (await docs('DELETE', `${ws}/`)).status === 409);

// --- Audit ------------------------------------------------------------------------------------------------------
await sleep(3000);
const audit = (await api('GET', '/v2/admin/audit/?action=docs.&page_size=100')).json?.data ?? [];
const actions = new Set(audit.map((e) => e.action));
check('the audit log has every docs action', ['docs.workspace.created', 'docs.workspace.updated', 'docs.version.created', 'docs.version.updated', 'docs.version.made_latest', 'docs.version.deleted', 'docs.page.created', 'docs.page.updated', 'docs.page.deleted', 'docs.review_workflow.installed'].every((a) => actions.has(a)), [...actions].join(' '));
check('  without any page text', !/Install in 2\.0|Still right for/.test(JSON.stringify(audit)));

// Leave the install as it was (the workspace stays, with its own key: it is in no one's way)
check('restore the site settings', (await api('PUT', '/v2/admin/seo/site/', original)).status === 200);
check('no key in the API log', ![KEY, READ].some((k) => compose('logs', 'api').includes(k)));

console.log(failed ? `\n${failed} check(s) failed` : '\nAll checks passed');
process.exit(failed ? 1 : 0);
