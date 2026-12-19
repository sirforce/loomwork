// Fresh-install proof for spec 074: importing a site from a blog export file, by API key alone.
//
//   (compose command: see 051-identities.mjs, with e2e/fresh-install/074-old-site.compose.yml added to the
//   compose files and `old-site.test` added to OUTBOUND_ALLOWED_HOSTS: the stand-in for the old site is on the
//   stack's private network, which the API does not fetch from otherwise)
//   node e2e/fresh-install/074-blog-import.mjs
//
// The Admin UI is used only for issuing keys for Demo / Development. The export files are made here. One line
// per check; never prints a key.
import { execFileSync } from 'node:child_process';

const PROJECT = process.env.PROJECT || 'loomwork-065';
const ADMIN = process.env.ADMIN_URL || 'http://localhost:3966';
const API = process.env.API_URL || 'http://localhost:3965';
const OLD = process.env.OLD_SITE_URL || 'http://localhost:3969';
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
// Sign-ins are rate limited (ten in ten minutes), and the proofs before this one each made one. Asking again
// counts too, so on a refusal this waits the window out once and then asks again.
for (let attempt = 0; attempt < 3; attempt++) {
  const signedIn = await admin('POST', '/api/auth/sign-in/email', { email, password });
  if (signedIn.status !== 429) break;
  console.log('NOTE  sign-in is rate limited after the earlier proofs; waiting eleven minutes');
  await sleep(660_000);
}
const demo = psql('postgres-admin', 'cms_admin', `select id from "Tenant" where name = 'Demo' limit 1`);
const dev = psql('postgres-admin', 'cms_admin', `select id from "Environment" where "tenantId" = '${demo}' and type::text ilike 'dev%' limit 1`);
const issue = async (type) => (await admin('POST', `/api/tenants/${demo}/environments/${dev}/api-keys`, { name: `Import proof ${type} ${Date.now().toString(36)}`, type, expiresInDays: 1 })).json?.key;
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
const stamp = Date.now().toString(36);
const NS = 'xmlns:wp="http://wordpress.org/export/1.2/" xmlns:content="http://purl.org/rss/1.0/modules/content/" xmlns:excerpt="http://wordpress.org/export/1.2/excerpt/" xmlns:dc="http://purl.org/dc/elements/1.1/"';
const SITE = 'http://old-site.test';
const cdata = (v) => `<![CDATA[${v}]]>`;
const author = (login, name, mail) => `<wp:author><wp:author_login>${cdata(login)}</wp:author_login><wp:author_email>${cdata(mail)}</wp:author_email><wp:author_display_name>${cdata(name)}</wp:author_display_name></wp:author>`;
const entry = (o) => `<item><title>${cdata(o.title)}</title><link>${o.link ?? `${SITE}/?p=${o.id}`}</link><dc:creator>${cdata(o.creator ?? `ada-${stamp}`)}</dc:creator><content:encoded>${cdata(o.content ?? '')}</content:encoded><excerpt:encoded>${cdata(o.excerpt ?? '')}</excerpt:encoded><wp:post_id>${o.id}</wp:post_id><wp:post_date_gmt>${o.date ?? '2026-01-05 09:30:00'}</wp:post_date_gmt><wp:post_name>${cdata(o.slug ?? '')}</wp:post_name><wp:status>${o.status ?? 'publish'}</wp:status><wp:post_parent>${o.parent ?? 0}</wp:post_parent><wp:post_type>${o.type ?? 'post'}</wp:post_type><wp:post_password>${cdata(o.password ?? '')}</wp:post_password>${o.extra ?? ''}</item>`;
const file = (id, path, host = SITE) => entry({ id, title: `file ${id}`, type: 'attachment', status: 'inherit', slug: `file-${id}`, extra: `<wp:attachment_url>${cdata(`${host}${path}`)}</wp:attachment_url>` });
const exportFile = (items) => `<?xml version="1.0" encoding="UTF-8"?>\n<rss version="2.0" ${NS}><channel><title>Old Harbor ${stamp}</title><link>${SITE}</link>${author(`ada-${stamp}`, 'Ada Lovelace', `ada-${stamp}@old-site.test`)}${author(`grace-${stamp}`, 'Grace Hopper', `grace-${stamp}@old-site.test`)}${items}</channel></rss>`;

const WINTER = `winter-${stamp}`;
const small = exportFile(
  entry({ id: 101, title: 'Winter &amp; the harbor', slug: WINTER, link: `${SITE}/2026/01/${WINTER}/`, excerpt: 'Ice came early.',
    content: `<!-- wp:paragraph -->\n<p onclick="steal()">Ice came early.</p>\n<!-- /wp:paragraph -->\n<img src="${SITE}/uploads/ice-1024x683.jpg" alt="Ice" onerror="alert(1)"><script>alert(1)</script><a href="javascript:alert(2)">bad</a><iframe src="https://video.example/x"></iframe>\n[gallery ids="201,202"]`,
    extra: `<category domain="category" nicename="news-${stamp}">${cdata('Harbor news')}</category><category domain="post_tag" nicename="winter-${stamp}">${cdata('Winter')}</category><wp:postmeta><wp:meta_key>_thumbnail_id</wp:meta_key><wp:meta_value>201</wp:meta_value></wp:postmeta><wp:comment><wp:comment_id>1</wp:comment_id><wp:comment_content>${cdata(`A comment ${stamp}`)}</wp:comment_content></wp:comment>` }) +
  entry({ id: 102, title: 'Spring plans', slug: `spring-${stamp}`, status: 'draft', creator: `grace-${stamp}`, content: 'First line.\n\nSecond paragraph.' }) +
  entry({ id: 103, title: 'Berths', slug: `berths-${stamp}`, link: `${SITE}/2026/02/berths-${stamp}/`, password: 'letmein-not-kept', content: '<p>Had a password.</p>' }) +
  entry({ id: 110, title: 'About', type: 'page', slug: `about-${stamp}`, link: `${SITE}/about-${stamp}/`, content: '<p>About.</p>' }) +
  entry({ id: 111, title: 'The team', type: 'page', slug: 'team', parent: 110, link: `${SITE}/about-${stamp}/team/`, content: '<p>Who we are.</p>' }) +
  entry({ id: 104, title: 'Thrown away', status: 'trash', slug: 'gone' }) +
  entry({ id: 300, title: 'Home', type: 'nav_menu_item', slug: 'home' }) +
  file(201, '/uploads/ice.jpg') + file(202, '/uploads/moved.png') + file(203, '/uploads/elsewhere.png') + file(204, '/uploads/not-an-image.jpg') + file(205, '/uploads/huge.jpg') + file(206, '/uploads/plan.png', 'http://other-site.test') + file(207, '/latest/meta-data/x.png', 'http://169.254.169.254')
);

const upload = async (xml, headers = { Authorization: `Bearer ${KEY}` }) => {
  const res = await fetch(`${API}/v2/admin/imports/blog/?filename=export.xml`, { method: 'POST', headers: { ...headers, 'Content-Type': 'application/xml' }, body: xml });
  return { status: res.status, json: await res.json().catch(() => null) };
};
const finished = async (id, want = ['completed', 'failed', 'cancelled']) => {
  let got = null;
  for (let i = 0; i < 240; i++) {
    got = (await api('GET', `/v2/admin/imports/${id}/`)).json?.data;
    if (got && want.includes(got.status)) break;
    await sleep(500);
  }
  return got;
};
const postCount = async () => (await api('GET', '/v2/admin/content-items/?type=post&page_size=1')).json?.meta?.count ?? -1;
await fetch(`${OLD}/_reset`).catch(() => {});
check('the stand-in for the old site is up', (await fetch(`${OLD}/uploads/ice.jpg`).catch(() => ({ status: 0 }))).status === 200);
await fetch(`${OLD}/_reset`).catch(() => {});

// --- Files that are not exports, or are hostile -----------------------------------------------------------------
const bomb = `<?xml version="1.0"?><!DOCTYPE lolz [<!ENTITY lol "lol"><!ENTITY lol2 "&lol;&lol;&lol;&lol;&lol;&lol;&lol;&lol;&lol;&lol;"><!ENTITY lol3 "&lol2;&lol2;&lol2;&lol2;&lol2;&lol2;&lol2;&lol2;&lol2;&lol2;">]><rss ${NS}><channel><title>&lol3;</title><link>${SITE}</link></channel></rss>`;
const xxe = `<?xml version="1.0"?><!DOCTYPE rss [<!ENTITY xxe SYSTEM "file:///etc/passwd">]><rss ${NS}><channel><title>&xxe;</title><link>${SITE}</link>${entry({ id: 1, title: '&xxe;' })}</channel></rss>`;
const r1 = await upload(bomb);
check('an entity-expansion file is refused: a document type declaration is never read', r1.status === 422 && r1.json?.code === 'IMPORT_DOCTYPE', `status ${r1.status} ${r1.json?.code}`);
const r2 = await upload(xxe);
check('an external-entity file is refused, and shows nothing of this server', r2.status === 422 && r2.json?.code === 'IMPORT_DOCTYPE' && !JSON.stringify(r2.json).includes('root:'));
const r3 = await upload(small.slice(0, 1500));
check('a truncated file is refused as not well-formed, with the line', r3.status === 422 && r3.json?.code === 'IMPORT_NOT_XML' && /line \d+/.test(r3.json.message ?? ''), r3.json?.code);
const r4 = await upload(`<?xml version="1.0"?><rss version="2.0"><channel><title>Feed</title><link>${SITE}</link><item><title>x</title></item></channel></rss>`);
check('a site feed is refused as not an export', r4.status === 422 && r4.json?.code === 'IMPORT_NOT_AN_EXPORT');
const flood = `<?xml version="1.0"?><rss ${NS}><channel><title>T</title><link>${SITE}</link><item><category ${Array.from({ length: 200000 }, (_, i) => `a${i}="1"`).join(' ')}>x</category></item></channel></rss>`;
const t0 = Date.now();
const r5 = await upload(flood);
check('a tag with a flood of attributes is refused at once (it never reaches the parser)', r5.status === 413 && r5.json?.code === 'IMPORT_TOO_LARGE' && Date.now() - t0 < 5000, `status ${r5.status} ${r5.json?.code} in ${Date.now() - t0} ms`);
const t1 = Date.now();
const r6 = await upload(exportFile(entry({ id: 1, title: 'Slow?', slug: `slow-${stamp}`, content: `[caption]${'<img '.repeat(100000)}[/caption]` })));
check('text built to make a pattern slow is read in no time', r6.status === 201 && Date.now() - t1 < 5000, `status ${r6.status} in ${Date.now() - t1} ms`);
if (r6.json?.data?.id) await api('DELETE', `/v2/admin/imports/${r6.json.data.id}/`);
const r7 = await upload(small.replace(`<link>${SITE}</link>`, '<link>http://169.254.169.254</link>'));
check('a file that names an address inside the network as its site is refused', r7.status === 422 && /which site/.test(r7.json?.message ?? ''));
const r8 = await fetch(`${API}/v2/admin/imports/blog/`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ x: 'y'.repeat(3 * 1024 * 1024) }) });
check('a large JSON body with no key is turned away without being read whole', r8.status === 413, `status ${r8.status}`);
check('a read key cannot upload', (await upload(small, { Authorization: `Bearer ${READ}` })).status === 403);
check('nor can a request with no key', (await upload(small, {})).status === 401);
const listBefore = await api('GET', '/v2/admin/imports/');
check('none of those left an import behind', listBefore.status === 200 && !listBefore.json.data.some((i) => i.site.title === `Old Harbor ${stamp}`));

// --- The report ---------------------------------------------------------------------------------------------------
const before = await postCount();
const up = await upload(small);
const report = up.json?.data?.report;
const ID = up.json?.data?.id;
check('a real-shaped export is read and reported on', up.status === 201 && up.json.data.status === 'ready', `status ${up.status}`);
check('the report counts what is in it', report?.counts?.posts === 3 && report.counts.pages === 2 && report.counts.media === 5 && report.counts.authors === 2 && report.counts.categories === 1 && report.counts.tags === 1, JSON.stringify(report?.counts));
check('and what is left out: the comment, the trashed post, the menu entry, files on other hosts', report?.skipped?.comments === 1 && report.skipped.trashed === 1 && report.skipped.other_types['nav-menu-item'] === 1 && report.skipped.media_on_other_hosts === 2, JSON.stringify(report?.skipped));
check('it names the other hosts, the password item, the shortcode, the embeds, the redirects', report?.media?.other_hosts?.includes('other-site.test') && report.with_password === 1 && report.shortcodes.gallery === 1 && report.embeds_removed === 2 && report.redirects.to_create === 3 && report.redirects.without_a_path === 1 && report.redirects.address_in_use === 0, JSON.stringify({ r: report?.redirects?.to_create, e: report?.embeds_removed }));
check('and lists the redirects it would make, before any is made', report?.redirects?.first?.some((r) => r.from === `/2026/01/${WINTER}` && r.to === `/blog/${WINTER}`) && report.redirects.first.every((r) => r.to.startsWith('/')));
check('nothing was written, and nothing was fetched', (await postCount()) === before && (await (await fetch(`${OLD}/_asked`)).json()).length === 0);
check('nothing of the comment or the password is kept', (() => { const kept = psql('postgres-content', 'cms_content', `select coalesce(string_agg(payload::text, ' '), '') from "ContentImportItem" where "importId" = '${ID}'`); return !kept.includes(`A comment ${stamp}`) && !kept.includes('letmein-not-kept'); })());
check('the import is not there for a read key', (await api('GET', `/v2/admin/imports/${ID}/`, undefined, { Authorization: `Bearer ${READ}` })).status === 403);
check('start checks what it is sent', (await api('POST', `/v2/admin/imports/${ID}/start/`, { status: 'published' })).status === 422 && (await api('POST', `/v2/admin/imports/${ID}/start/`, { authors: { [`ada-${stamp}`]: 'no-such-author-here' } })).status === 422);

// --- The import ---------------------------------------------------------------------------------------------------
// Someone here already redirects the berths address elsewhere: that must survive the import
const mine = await api('POST', '/v2/admin/redirects/', { from: `/2026/02/berths-${stamp}`, to: `/kept-${stamp}`, status: 302 });
check('a redirect of our own is made first', mine.status < 300, `status ${mine.status}`);
const started = await api('POST', `/v2/admin/imports/${ID}/start/`, { status: 'keep' });
check('the import is started and queued', started.status === 202 && ['queued', 'running', 'completed'].includes(started.json?.data?.status), `status ${started.status}`);
check('starting it twice is refused', (await api('POST', `/v2/admin/imports/${ID}/start/`, {})).status === 409);
const done = await finished(ID);
check('the worker finishes it', done?.status === 'completed', done?.status);
check('with every row worked: 11 added, 3 files refused, 2 redirects made', done?.progress?.processed === 14 && done.progress.created === 11 && done.progress.failed === 3 && done.progress.redirects === 2 && done.progress.percent === 100, JSON.stringify(done?.progress));
const failedItems = (await api('GET', `/v2/admin/imports/${ID}/items/?status=failed`)).json?.data ?? [];
const skippedItems = (await api('GET', `/v2/admin/imports/${ID}/items/?status=skipped`)).json?.data ?? [];
const reasonOf = (id) => [...failedItems, ...skippedItems].find((i) => i.source_id === String(id))?.message ?? '';
check('the file that redirected to another host was refused', /another host/.test(reasonOf(203)), reasonOf(203));
check('the file that was not an image was refused by its content', failedItems.some((i) => i.source_id === '204'), reasonOf(204));
check('the file over the size limit was refused', /larger/.test(reasonOf(205)), reasonOf(205));
check('the files on other hosts were never queued for fetching', /another host/.test(reasonOf(206)) && /another host/.test(reasonOf(207)));
const asked = await (await fetch(`${OLD}/_asked`)).json();
check('the old site was asked only under its own name, never as the other host', asked.length > 0 && asked.every((a) => a.host === 'old-site.test'), JSON.stringify([...new Set(asked.map((a) => a.host))]));
check('and never for the other host\'s file or the metadata address', !asked.some((a) => a.path.includes('meta-data')));

const winter = await fetch(`${API}/v2/posts/${WINTER}/?auth_token=${READ}`).then((r) => r.json()).catch(() => null);
const body = winter?.data?.body ?? '';
check('the published post is readable with a read key, with its title as text', winter?.data?.title === 'Winter & the harbor' && winter.data.status === 'published');
check('with its original publish date', winter?.data?.published?.startsWith('2026-01-05T09:30:00'), winter?.data?.published);
check('nothing executable is in its text', !/<script|onclick|onerror|javascript:|<iframe|wp:paragraph/i.test(body) && body.includes('Ice came early.'), body.slice(0, 120));
const newUrl = /<img src="([^"]+)"/.exec(body)?.[1] ?? '';
check('its image has its new address (the sized variant too)', newUrl !== '' && !newUrl.includes('old-site.test'), newUrl.replace(/[0-9a-f-]{20,}/g, '…'));
check('and the file is really there', newUrl ? (await fetch(newUrl).catch(() => ({ status: 0 }))).status === 200 : false);
check('its featured image is that file', winter?.data?.featured_image === newUrl);
check('the shortcode is left as text', body.includes('[gallery ids="201,202"]'));
check('its author, category and tag came with it', winter?.data?.author?.slug === `ada-${stamp}` && winter.data.categories?.[0]?.name === 'Harbor news' && winter.data.tags?.[0]?.slug === `winter-${stamp}`);
check('the draft stayed a draft, and the password post became one', (await fetch(`${API}/v2/posts/spring-${stamp}/?auth_token=${READ}`)).status === 404 && (await fetch(`${API}/v2/posts/berths-${stamp}/?auth_token=${READ}`)).status === 404);
const spring = (await api('GET', `/v2/posts/spring-${stamp}/?preview=1`)).json?.data;
check('the classic post got paragraphs, and its own author', spring?.body?.includes('<p>First line.</p>') && spring.author?.slug === `grace-${stamp}`);
const team = await fetch(`${API}/v2/pages/*/about-${stamp}-team/?auth_token=${READ}`).then((r) => r.json()).catch(() => null);
check('the child page has its path in its slug', team?.data?.fields?.title === 'The team' && team.data.fields.body === '<p>Who we are.</p>');
const redirects = (await fetch(`${API}/v2/seo/redirects/?auth_token=${READ}`).then((r) => r.json())).data ?? [];
const to = (from) => redirects.find((r) => r.from === from)?.to;
check('old addresses redirect to the new ones', to(`/2026/01/${WINTER}`) === `/blog/${WINTER}` && to(`/about-${stamp}/team`) === `/about-${stamp}-team`, JSON.stringify(redirects.filter((r) => r.from.includes(stamp)).map((r) => [r.from, r.to])));
check('the redirect that was here was left as it was, and the item says why it got none', to(`/2026/02/berths-${stamp}`) === `/kept-${stamp}` && /in use here/.test(((await api('GET', `/v2/admin/imports/${ID}/items/?kind=post`)).json?.data ?? []).find((i) => i.source_id === '103')?.message ?? ''));
check('the rows\' content was cleared when it finished', psql('postgres-content', 'cms_content', `select count(*) from "ContentImportItem" where "importId" = '${ID}' and payload is not null`) === '0');

// --- Again: updates, not duplicates ---------------------------------------------------------------------------------
const posts1 = await postCount();
await fetch(`${OLD}/_reset`);
const up2 = await upload(small.replace('Ice came early.</p>', 'Ice came EARLIER.</p>'));
check('a second upload of the same site sees what was imported before', up2.json?.data?.report?.already_imported === 5 && up2.json.data.report.slug_conflicts.count === 0, JSON.stringify(up2.json?.data?.report?.already_imported));
await api('POST', `/v2/admin/imports/${up2.json.data.id}/start/`, { status: 'keep' });
const done2 = await finished(up2.json.data.id);
check('and updates instead of adding', done2?.status === 'completed' && done2.progress.created === 0 && (await postCount()) === posts1, JSON.stringify(done2?.progress));
const liveRes = await fetch(`${API}/v2/posts/${WINTER}/?auth_token=${READ}`);
const live = await liveRes.json().catch(() => ({}));
const draft = (await api('GET', `/v2/posts/${WINTER}/?preview=1`)).json?.data;
const aboutVersions = () => psql('postgres-content', 'cms_content', `select count(*) from "PageVersion" v join "Page" p on p.id = v."pageId" where p.slug = 'about-${stamp}'`);
check('the change to a published post waits as a draft; visitors still read the old text', live?.data?.body?.includes('Ice came early.') && draft?.body?.includes('Ice came EARLIER.') && draft.has_unpublished_changes === true, `live ${liveRes.status}`);
const versionsBefore = aboutVersions();
const up2b = await upload(small.replace('Ice came early.</p>', 'Ice came EARLIER.</p>'));
await api('POST', `/v2/admin/imports/${up2b.json.data.id}/start/`, { status: 'keep' });
const done2b = await finished(up2b.json.data.id);
const unchanged = ((await api('GET', `/v2/admin/imports/${up2b.json.data.id}/items/?kind=page`)).json?.data ?? []).filter((i) => /Unchanged/.test(i.message ?? '')).length;
check('the same file once more writes nothing for what has not changed', done2b?.status === 'completed' && aboutVersions() === versionsBefore && unchanged === 2, `${unchanged} pages unchanged`);
check('files already imported were not fetched again', !(await (await fetch(`${OLD}/_asked`)).json()).some((a) => a.path === '/uploads/ice.jpg'));

// --- Cancel, and carry on -------------------------------------------------------------------------------------------
const many = exportFile(Array.from({ length: 400 }, (_, i) => entry({ id: 1000 + i, title: `Bulk ${i}`, slug: `bulk-${stamp}-${i}`, link: `${SITE}/bulk-${stamp}/${i}/`, content: `<p>Body ${i}</p>` })).join(''));
const up3 = await upload(many);
const ID3 = up3.json?.data?.id;
check('a larger export is read', up3.status === 201 && up3.json.data.report.counts.posts === 400);
await api('POST', `/v2/admin/imports/${ID3}/start/`, {});
let mid = null;
for (let i = 0; i < 120; i++) {
  mid = (await api('GET', `/v2/admin/imports/${ID3}/`)).json?.data;
  if (mid?.progress?.processed >= 20) break;
  await sleep(250);
}
check('progress is shown while it runs', mid?.status === 'running' && mid.progress.processed >= 20 && mid.progress.percent > 0 && mid.progress.percent < 100, JSON.stringify(mid?.progress));
check('it cannot be deleted while it runs', (await api('DELETE', `/v2/admin/imports/${ID3}/`)).status === 409);
const cancel = await api('POST', `/v2/admin/imports/${ID3}/cancel/`);
await sleep(1500);
const stopped = (await api('GET', `/v2/admin/imports/${ID3}/`)).json?.data;
await sleep(1500);
const still = (await api('GET', `/v2/admin/imports/${ID3}/`)).json?.data;
check('cancel stops it: nothing more is imported afterwards', cancel.status === 200 && stopped?.status === 'cancelled' && stopped.progress.processed < 401 && still.progress.processed === stopped.progress.processed, `${stopped?.progress?.processed} of 401`);
check('what was imported before the cancel is there', (await postCount()) === posts1 + stopped.progress.processed - 1, `${await postCount()} posts`);
check('started again, it carries on and finishes', (await api('POST', `/v2/admin/imports/${ID3}/start/`, {})).status === 202 && (await finished(ID3))?.status === 'completed');
const final3 = (await api('GET', `/v2/admin/imports/${ID3}/`)).json?.data;
check('every post arrived once', final3?.progress?.processed === 401 && final3.progress.failed === 0 && (await postCount()) === posts1 + 400, JSON.stringify(final3?.progress));

// --- Audit, and deleting the reports --------------------------------------------------------------------------------
await sleep(2500);
const audit = await api('GET', '/v2/admin/audit/?action=import&page_size=100');
const actions = (audit.json?.data ?? []).map((e) => e.action);
check('uploads, starts, the cancel and what the job did are in the audit log', ['import.uploaded', 'import.started', 'import.cancel_requested', 'import.completed', 'import.cancelled'].every((a) => actions.includes(a)), [...new Set(actions)].join(', '));
const dump = psql('postgres-content', 'cms_content', `select coalesce(string_agg(row_to_json(a)::text, ' '), '') from "AuditEvent" a where a.action like 'import.%'`);
check('with counts, and no content', dump.includes('"created"') && !dump.includes('Ice came') && !dump.includes('Winter &') && !dump.includes(`ada-${stamp}@`));
for (const id of [ID, up2.json.data.id, up2b.json.data.id, ID3]) await api('DELETE', `/v2/admin/imports/${id}/`);
check('deleting the reports leaves the content', (await api('GET', `/v2/admin/imports/${ID}/`)).status === 404 && (await postCount()) === posts1 + 400);

console.log(failed === 0 ? '\nAll checks passed' : `\n${failed} check(s) failed`);
process.exit(failed === 0 ? 0 : 1);
