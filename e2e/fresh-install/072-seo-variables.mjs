// Fresh-install proof for spec 072: variables in SEO text, by API key alone.
//
//   (compose command: see 051-identities.mjs)
//   node e2e/fresh-install/072-seo-variables.mjs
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
const issue = async (type) => (await admin('POST', `/api/tenants/${demo}/environments/${dev}/api-keys`, { name: `SEO variables proof ${type} ${Date.now().toString(36)}`, type, expiresInDays: 1 })).json?.key;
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
const seoOf = async (path) => {
  const res = await fetch(`${API}${path}${path.includes('?') ? '&' : '?'}auth_token=${READ}`);
  return res.status === 200 ? (await res.json()).data : null;
};
/** A write is accepted first and stored a moment later: read until the expected title is there. */
const until = async (path, title) => {
  let got = null;
  for (let i = 0; i < 40; i++) {
    got = await seoOf(path);
    if (got?.seo?.title === title) break;
    await sleep(500);
  }
  return got;
};

const tag = Date.now().toString(36);
const type = `dish-${tag}`;
const original = (await api('GET', '/v2/admin/seo/site/')).json?.data ?? {};
const site = { ...original, name: 'Harbor Table', base_url: 'https://harbortable.example', title_separator: ' | ' };
delete site.seo_defaults;
check('save the site name', (await api('PUT', '/v2/admin/seo/site/', site)).status === 200);

const variables = (await api('GET', '/v2/admin/seo/variables/')).json?.data?.variables ?? [];
check('the API lists the variables', variables.map((v) => v.written).join(' ') === '{item.title} {item.slug} {item.summary} {item.<field>} {site.name} {type.name} {locale} {page_number}');
check('  to a write key only', (await api('GET', '/v2/admin/seo/variables/', undefined, { Authorization: `Bearer ${READ}` })).status === 403);

const fields = [{ key: 'name', name: 'Name', type: 'short_text' }, { key: 'course', name: 'Course', type: 'short_text' }, { key: 'chef', name: 'Chef', type: 'short_text' }];
const made = await api('POST', '/v2/admin/page-types/', { name: `Dish ${tag}`, slug: type, schema: { fields, seo: { url_pattern: `/${type}/{slug}` } } });
check('create a page type', made.status < 300);
const typeId = made.json?.data?.id;

const P = `/v2/pages/${type}/chowder-${tag}/`;
const created = await api('POST', '/v2/pages/', { page_type: type, slug: `chowder-${tag}`, status: 'published', fields: { name: 'Chowder', course: 'Starter' }, seo: { title: '{item.name} | {item.chef} | {site.name}', description: '{item.course} on the {type.name} ({locale})', og_title: 'Try the {item.name} {page_number}' } });
check('publish a page whose SEO text uses variables: accepted', created.status === 202, `status ${created.status}`);
const page = await until(P, 'Chowder | Harbor Table');
check('the title is resolved, and the empty chef took its separator with it', page?.seo?.title === 'Chowder | Harbor Table', page?.seo?.title);
check('the description and the share title are resolved', page?.seo?.description === `Starter on the Dish ${tag} (en)` && page?.seo?.open_graph?.title === 'Try the Chowder');
check('the meta tags and JSON-LD carry the resolved text, and no brace of a variable', !/\{[a-z_.]+\}/i.test(JSON.stringify([page?.seo?.meta_tags, page?.seo?.json_ld])) && JSON.stringify(page?.seo?.meta_tags).includes('Try the Chowder') && JSON.stringify(page?.seo?.meta_tags).includes('Starter on the Dish'));
check('what the editor wrote is kept as written', page?.seo_fields?.title === '{item.name} | {item.chef} | {site.name}');
check('{page_number} comes from the request', (await seoOf(`${P}?page_number=3`))?.seo?.open_graph?.title === 'Try the Chowder 3' && (await seoOf(`${P}?page_number=1`))?.seo?.open_graph?.title === 'Try the Chowder');
check('a page number that is not one is refused (400)', (await fetch(`${API}${P}?page_number=0&auth_token=${READ}`)).status === 400);

const bad = await api('PATCH', P, { status: 'published', seo: { title: 'Hello {site.secret}' } });
check('a name that is not a variable is refused when saved, and named', bad.status === 422 && bad.text.includes('{site.secret} is not a variable'), `status ${bad.status}`);
check('  and nothing changed', (await seoOf(P))?.seo_fields?.title === '{item.name} | {item.chef} | {site.name}');
check('braces around other text are text', (await api('PATCH', P, { status: 'published', seo: { title: 'Soup { of the day } | {site.name}' } })).status === 202 && (await until(P, 'Soup { of the day } | Harbor Table'))?.seo?.title === 'Soup { of the day } | Harbor Table');

// A value with braces and markup in it is shown as it is
check('save a field value that looks like a variable', (await api('PATCH', P, { status: 'published', fields: { name: '{site.name} </title><script>', course: 'Starter' }, seo: { title: '{item.name} | {site.name}' } })).status === 202);
const tricky = await until(P, '{site.name} </title><script> | Harbor Table');
check('a value is never read for variables again', tricky?.seo?.title === '{site.name} </title><script> | Harbor Table', tricky?.seo?.title);
check('  and JSON-LD stays valid JSON with it', (() => { try { return JSON.parse(JSON.stringify(tricky?.seo?.json_ld)) !== null; } catch { return false; } })());

// Type and site templates
const patchType = (seo) => api('PATCH', `/v2/admin/page-types/${typeId}`, { schema: { fields, seo: { url_pattern: `/${type}/{slug}`, ...seo } } });
check("a type's template may not name a field the type lacks", (await patchType({ title_template: '{item.region}' })).status >= 400);
check('  nor something that is not a variable', (await patchType({ description_template: '{env.DATABASE_URL}' })).status >= 400);
check("a type's templates, with the old names too", (await patchType({ title_template: '{item.name}, {course} | {site_name}', description_template: '{type.name}: {item.course}' })).status === 200);
await api('POST', '/v2/pages/', { page_type: type, slug: `stew-${tag}`, status: 'published', fields: { name: 'Stew', course: 'Main' } });
const stew = await until(`/v2/pages/${type}/stew-${tag}/`, 'Stew, Main | Harbor Table');
check('an item with no SEO values of its own gets the type\'s templates', stew?.seo?.title === 'Stew, Main | Harbor Table' && stew?.seo?.description === `Dish ${tag}: Main`, `${stew?.seo?.title} / ${stew?.seo?.description}`);
check('the site default is refused with an unknown variable', (await api('PUT', '/v2/admin/seo/site/', { ...site, seo_defaults: { title_template: '{site.password}' } })).status === 422);
check('save site default templates', (await api('PUT', '/v2/admin/seo/site/', { ...site, seo_defaults: { title_template: '{item.name} · {site.name}', description_template: 'From {site.name}' } })).status === 200);
check('remove the type\'s templates', (await patchType({})).status === 200);
const defaulted = await until(`/v2/pages/${type}/stew-${tag}/`, 'Stew · Harbor Table');
check('the site default applies where the type sets none', defaulted?.seo?.title === 'Stew · Harbor Table' && defaulted?.seo?.description === 'From Harbor Table');

// Leave the install as it was
for (const slug of [`chowder-${tag}`, `stew-${tag}`]) await api('DELETE', `/v2/pages/${type}/${slug}/`);
check('restore the site settings', (await api('PUT', '/v2/admin/seo/site/', original)).status === 200);
check('no key in the API log', ![KEY, READ].some((k) => compose('logs', 'api').includes(k)));

console.log(failed ? `\n${failed} check(s) failed` : '\nAll checks passed');
process.exit(failed ? 1 : 0);
