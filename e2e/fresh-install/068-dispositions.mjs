// Fresh-install proof for spec 068: review outcomes, approval chains, request changes and email action links.
//
// Run against a clean install with the mail catcher beside it, so the emails a reviewer and a respondent would
// receive can be read:
//
//   API_PORT=3965 ADMIN_PORT=3966 CONTENT_DB_PORT=5585 ADMIN_DB_PORT=5586 REDIS_PORT=6485 AZURITE_BLOB_PORT=10165 \
//   OUTBOUND_ALLOWED_HOSTS=api,gate RESEND_API_URL=http://mail:8025 RESEND_API_KEY=proof-not-a-real-key \
//   FORMS_FROM="Loomwork proof <forms@loomwork.local>" \
//     docker compose -p loomwork-065 -f docker-compose.yml -f e2e/mail.compose.yml up --build -d
//   node e2e/fresh-install/068-dispositions.mjs
//
// The Admin UI issues the keys (never printed) and is the reviewer's way in; everything else is the API with a
// key. The bootstrap super admin is the named reviewer: this install has no other person.
import { execFileSync } from 'node:child_process';

const PROJECT = process.env.PROJECT || 'loomwork-065';
const ADMIN = process.env.ADMIN_URL || 'http://localhost:3966';
const API = process.env.API_URL || 'http://localhost:3965';
const MAIL = process.env.MAIL_URL || 'http://localhost:3968';
const compose = (...args) => execFileSync('docker', ['compose', '-p', PROJECT, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
const psql = (service, db, sql) => compose('exec', '-T', service, 'psql', '-U', 'cms', '-d', db, '-At', '-c', sql).trim();

let failed = 0;
const check = (name, ok, detail = '') => {
  if (!ok) failed++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`);
};
const pause = (ms) => new Promise((r) => setTimeout(r, ms));

const logs = compose('logs', 'bootstrap');
const email = /Email:\s+(\S+)/.exec(logs)[1];
const password = /Password:\s+(\S+)/.exec(logs)[1];
let cookie = '';
async function admin(method, path, body, extra = {}) {
  const res = await fetch(`${ADMIN}${path}`, { method, headers: { Origin: ADMIN, ...(cookie && { Cookie: cookie }), ...(body && { 'Content-Type': 'application/json' }), ...extra }, ...(body && { body: JSON.stringify(body) }), redirect: 'manual' });
  const set = res.headers.getSetCookie?.() ?? [];
  if (set.length) cookie = [...cookie.split('; ').filter(Boolean), ...set.map((c) => c.split(';')[0])].join('; ');
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch { /* not JSON */ }
  return { status: res.status, json, text, location: res.headers.get('location') };
}
await admin('POST', '/api/auth/sign-in/email', { email, password });
const demo = psql('postgres-admin', 'cms_admin', `select id from "Tenant" where name = 'Demo' limit 1`);
const dev = psql('postgres-admin', 'cms_admin', `select id from "Environment" where "tenantId" = '${demo}' and type::text ilike 'dev%' limit 1`);
await admin('POST', '/api/session/switch', { tenantId: demo, environmentId: dev });
const E = { 'X-Loomwork-Environment': dev };
const issue = async (type) => (await admin('POST', `/api/tenants/${demo}/environments/${dev}/api-keys`, { name: `Dispositions proof ${type} ${Date.now().toString(36)}`, type, expiresInDays: 1 })).json;
const [w, r] = [await issue('WRITE'), await issue('READ')];
const KEY = w?.key;
const READ = r?.key;
check('a write key and a read key were issued (not shown)', /^cms_write_/.test(KEY ?? '') && /^cms_read_/.test(READ ?? ''));
if (!KEY || !READ) process.exit(1);

async function api(method, path, body, headers = { Authorization: `Bearer ${KEY}` }) {
  const res = await fetch(`${API}${path}`, { method, headers: { ...headers, ...(body !== undefined && { 'Content-Type': 'application/json' }) }, ...(body !== undefined && { body: JSON.stringify(body) }) });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch { /* not JSON */ }
  return { status: res.status, json, text };
}
const inbox = async () => (await (await fetch(`${MAIL}/messages`)).json()).messages;
const clearMail = () => fetch(`${MAIL}/messages`, { method: 'DELETE' });
const mailTo = async (to, subject) => {
  for (let i = 0; i < 40; i++) {
    const found = (await inbox()).filter((m) => m.to.includes(to) && m.subject.includes(subject));
    if (found.length) return found.at(-1);
    await pause(500);
  }
  return null;
};
const tag = Date.now().toString(36);

// The environment's site address: a response can only be sent back to a page on it
const site = (await api('GET', '/v2/admin/seo/site/')).json?.data ?? {};
const saved = await api('PUT', '/v2/admin/seo/site/', { ...site, base_url: 'https://site.proof.test' });
check('set the environment\'s site address', saved.status < 300, `status ${saved.status} ${saved.text.slice(0, 120)}`);

const definition = { fields: [{ key: 'name', type: 'short_text', label: 'Your name', required: true }, { key: 'email', type: 'email', label: 'Email', required: true }, { key: 'venue', type: 'short_text', label: 'Venue' }] };
const steps = (config) => [
  { id: 'legal', name: 'Legal sign-off', type: 'review', config: { reviewers: [email], on_approve: 'yes', on_reject: 'no', ...config } },
  { id: 'yes', type: 'update', config: { tags_add: ['approved'] }, next: 'fin' },
  { id: 'no', type: 'update', config: { tags_add: ['declined'] }, next: 'fin' },
  // Only reachable through an outcome of the step's own: a form without one may not use the review's variables here
  { id: 'board', type: 'update', config: { tags_add: [config.outcomes ? 'board-{review.legal.decision}' : 'board'] }, next: 'fin' },
  { id: 'fin', type: 'end' },
];
async function form(name, config) {
  const key = `${name}-${tag}`;
  const made = await api('POST', '/v2/admin/forms/', { key, name: `Proof ${name}`, definition, settings: { pipeline: { steps: steps(config) } } });
  if (made.status !== 201) check(`save the ${name} form`, false, `status ${made.status} ${made.text.slice(0, 200)}`);
  await api('POST', `/v2/admin/forms/${made.json?.data?.id}/publish/`, {});
  return { key, id: made.json?.data?.id };
}
async function respond(f, answers, extra = {}) {
  const pub = await api('GET', `/v2/forms/${f.key}/`, undefined, { Authorization: `Bearer ${READ}` });
  await pause(4000); // a response sent within three seconds of loading the form is held as likely spam
  return api('POST', `/v2/forms/${f.key}/submissions/`, { answers, page_url: 'https://site.proof.test/book', started_token: pub.json?.data?.started_token, ...extra }, { Authorization: `Bearer ${READ}` });
}
const latest = async (f) => (await api('GET', `/v2/admin/forms/${f.id}/submissions/?page_size=1`)).json?.data?.[0]?.id;
const detail = async (id) => (await api('GET', `/v2/admin/forms/submissions/${id}/`)).json?.data;
const settled = async (id, test) => {
  let d = null;
  for (let i = 0; i < 40; i++) {
    d = await detail(id);
    if (d && test(d)) return d;
    await pause(500);
  }
  return d;
};

// --- Saving: the API names what is wrong ---------------------------------------------------------------------------
const bad = await api('POST', '/v2/admin/forms/', { key: `bad-${tag}`, name: 'Bad', definition, settings: { pipeline: { steps: steps({ mode: 'most', outcomes: [{ id: 'approve', label: 'Mine' }] }) } } });
check('a review step with a wrong mode and a shadowed outcome id is refused on save, by name', bad.status === 422 && bad.text.includes('mode must be') && bad.text.includes('already used'), `status ${bad.status}`);

// --- An email action link, opened and then confirmed ----------------------------------------------------------------
await clearMail();
const custom = await form('outcomes', { outcomes: [{ id: 'escalate', label: 'Escalate to the board', goto: 'board', comment: 'required' }] });
const first = await respond(custom, { name: 'Ada Lovelace', email: 'ada@example.com' });
check('a visitor submits a response', first.status < 300, `status ${first.status} ${first.text.slice(0, 200)}`);
const asked = await mailTo(email, 'Review needed');
check('the reviewer is emailed their own links, one per outcome', !!asked && /^Approve: \S+decide=approve&t=v1\./m.test(asked.text) && /^Reject: \S+decide=reject/m.test(asked.text) && /^Escalate to the board: \S+decide=escalate/m.test(asked.text), asked ? '' : 'no email');
const link = /^Escalate to the board: (\S+)$/m.exec(asked?.text ?? '')?.[1] ?? '';
check('the links go through the Admin UI\'s /open/ for this environment', link.startsWith(`${ADMIN}/open/${dev}/content/forms/${custom.id}/entries/`));
const sid = await latest(custom);
const before = JSON.stringify((await detail(sid)).pipeline);

// A mail scanner opens it, with no session, twice
const scanner = await fetch(link, { redirect: 'manual' });
const scanner2 = await fetch(link, { redirect: 'manual' });
check('opened with no session: sent to sign in, both times', [scanner.status, scanner2.status].every((s) => s >= 300 && s < 400) && (scanner.headers.get('location') ?? '').includes('/login?callbackUrl='));
// The reviewer's browser opens it, signed in, twice
const opened = await admin('GET', link.slice(ADMIN.length));
await admin('GET', link.slice(ADMIN.length));
check('opened signed in: redirected to the response with the outcome and its token, nothing else', opened.status === 303 && /^\/content\/forms\/[^/]+\/entries\/[^/?]+\?decide=escalate&t=v1\./.test(opened.location ?? ''), `status ${opened.status} ${opened.location}`);
check('opening the link decided nothing', JSON.stringify((await detail(sid)).pipeline) === before && (await detail(sid)).review?.decisions?.length === 0);

const token = new URL(link).searchParams.get('t');
const checked = await admin('POST', `/api/forms/submissions/${sid}/review/link`, { decision: 'escalate', token }, E);
check('the page asks the API about the link: valid, for this person, and what it would choose', checked.json?.data?.state === 'ok' && checked.json.data.outcome?.label === 'Escalate to the board', JSON.stringify(checked.json?.data).slice(0, 140));
const tampered = await admin('POST', `/api/forms/submissions/${sid}/review/link`, { decision: 'approve', token }, E);
check('the same token for another outcome is not valid', tampered.json?.data?.state === 'invalid');
const noComment = await admin('POST', `/api/forms/submissions/${sid}/review`, { decision: 'escalate', token }, E);
check('confirming without the comment the outcome requires is refused (422)', noComment.status === 422);
const wrongOutcome = await admin('POST', `/api/forms/submissions/${sid}/review`, { decision: 'approve', token }, E);
check('the token sent with a different decision is refused (409), and nothing is decided', wrongOutcome.status === 409 && wrongOutcome.json?.code === 'LINK_NOT_VALID' && (await detail(sid)).review?.decisions?.length === 0);
const confirmed = await admin('POST', `/api/forms/submissions/${sid}/review`, { decision: 'escalate', comment: 'Above my limit', token }, E);
const after = await settled(sid, (d) => d.pipeline?.status === 'done');
check('the confirming POST decides: the outcome\'s own path is taken and later steps read its id', confirmed.status === 200 && JSON.stringify(after?.tags) === '["board-escalate"]' && after.pipeline.reviews.legal.decision === 'escalate', `status ${confirmed.status} tags ${JSON.stringify(after?.tags)}`);
const again = await admin('POST', `/api/forms/submissions/${sid}/review`, { decision: 'escalate', comment: 'Again', token }, E);
check('the same link a second time: already decided (409), and it says by whom', again.status === 409 && again.json?.code === 'ALREADY_DECIDED' && again.json?.details?.by === email);

// --- Who may decide ---------------------------------------------------------------------------------------------------
const named = await form('named', { reviewers: ['someone.else@example.com'] });
await respond(named, { name: 'Grace Hopper', email: 'grace@example.com' });
const nid = await latest(named);
const held = await settled(nid, (d) => !!d.review);
check('a reviewer who is not a member cannot decide here: the step is held and says so', /can decide in this environment/.test(held?.review?.held ?? ''), JSON.stringify(held?.review?.held));
const superDecides = await admin('POST', `/api/forms/submissions/${nid}/review`, { decision: 'approve' }, E);
const marked = psql('postgres-content', 'cms_content', `select data->>'super_admin' from "FormSubmissionEvent" where "submissionId" = '${nid}' and type = 'review_decided'`);
check('a super admin may decide, and the decision is recorded as a super admin\'s', superDecides.status === 200 && marked === 'true', `status ${superDecides.status} ${marked}`);
const overrode = psql('postgres-content', 'cms_content', `select data->>'override' from "FormSubmissionEvent" where "submissionId" = '${nid}' and type = 'review_decided'`);
check('...as an override: they were not one of the reviewers who were asked', overrode === 'true', overrode);
const byKey = await form('key', {});
await respond(byKey, { name: 'Key Test', email: 'key@example.com' });
const kid = await latest(byKey);
await settled(kid, (d) => !!d.review);
check('a read key cannot decide (403)', (await api('POST', `/v2/admin/forms/submissions/${kid}/review/`, { decision: 'approve' }, { Authorization: `Bearer ${READ}` })).status === 403);
const forged = await api('POST', `/v2/admin/forms/submissions/${kid}/review/`, { decision: 'approve' }, { Authorization: `Bearer ${KEY}`, 'X-Loomwork-Actor': email, 'X-Loomwork-Actor-Id': 'usr_forged', 'X-Loomwork-Actor-Role': 'OWNER' });
check('a write key that names a person without a valid signature is refused (403), not treated as the key', forged.status === 403 && (await detail(kid)).review?.decisions?.length === 0, `status ${forged.status}`);
const keyDecides = await api('POST', `/v2/admin/forms/submissions/${kid}/review/`, { decision: 'reject', comment: 'By the key' });
const keyDone = await settled(kid, (d) => d.pipeline?.status === 'done');
check('the write key on its own decides, recorded as the key', keyDecides.status === 200 && /^api_key:cms_write_/.test(keyDone?.pipeline?.reviews?.legal?.by ?? ''), `status ${keyDecides.status}`);

// --- A chain ----------------------------------------------------------------------------------------------------------
const chain = await form('chain', { mode: 'all', reviewers: [email, 'second.reviewer@example.com'] });
await respond(chain, { name: 'Chain Test', email: 'chain@example.com' });
const cid = await latest(chain);
await settled(cid, (d) => !!d.review);
await admin('POST', `/api/forms/submissions/${cid}/review`, { decision: 'approve', comment: 'First of two' }, E);
const half = await detail(cid);
check('all: one approval of two does not end the step; the response shows who has decided', half.pipeline.status === 'paused' && half.review.decisions.length === 1 && half.review.decisions[0].by === email && half.tags.length === 0);
check('the same reviewer cannot decide twice (409)', (await admin('POST', `/api/forms/submissions/${cid}/review`, { decision: 'approve' }, E)).status === 409);
// Someone who was not asked does not vote: the key's decision ends the step, whatever the chain still needed
const keyInChain = await api('POST', `/v2/admin/forms/submissions/${cid}/review/`, { decision: 'reject', comment: 'Stopped by the key' });
const stopped = await settled(cid, (d) => d.pipeline?.status === 'done');
check('the write key in a chain is an override: its decision ends the step at once', keyInChain.status === 200 && stopped?.pipeline?.reviews?.legal?.decision === 'reject' && stopped.pipeline.reviews.legal.decisions?.at(-1)?.override === true, `status ${keyInChain.status}`);
check('...and it cannot decide again (409)', (await api('POST', `/v2/admin/forms/submissions/${cid}/review/`, { decision: 'approve' })).status === 409);

// --- Request changes: back to the respondent, and in again as the same response -----------------------------------------
await clearMail();
const changes = await form('changes', { request_changes: { max_rounds: 1 } });
await respond(changes, { name: 'Ada Lovelace', email: 'ada@example.com' });
const xid = await latest(changes);
await settled(xid, (d) => !!d.review);
check('the response offers Request changes', (await detail(xid)).review.outcomes.some((o) => o.id === 'request_changes'));
const roundOne = /^Approve: \S+[?&]t=(v1\.[A-Za-z0-9._-]+)$/m.exec((await mailTo(email, 'Review needed'))?.text ?? '')?.[1] ?? '';
const fits = await admin('POST', `/api/forms/submissions/${xid}/review/link`, { decision: 'approve', token: roundOne }, E);
check('the link of round one fits round one', !!roundOne && fits.json?.data?.state === 'ok', `status ${fits.status} ${JSON.stringify(fits.json?.data?.state)}`);
const back = await admin('POST', `/api/forms/submissions/${xid}/review`, { decision: 'request_changes', comment: 'Please add the venue.' }, E);
check('a reviewer sends it back', back.status === 200 && (await detail(xid)).review?.waiting === 'changes', `status ${back.status}`);
const toRespondent = await mailTo('ada@example.com', 'Changes needed');
const resume = /https:\/\/site\.proof\.test\/book\?resume=([A-Za-z0-9_-]+)/.exec(toRespondent?.text ?? '')?.[1];
check('the respondent is emailed the comment and a link that reopens the form', !!resume && toRespondent.text.includes('Please add the venue.'));
const draft = await api('GET', `/v2/forms/${changes.key}/drafts/${resume}/`, undefined, { Authorization: `Bearer ${READ}` });
check('the link gives them their answers back', draft.status === 200 && draft.json?.data?.answers?.name === 'Ada Lovelace', `status ${draft.status}`);
await clearMail();
const resent = await respond(changes, { name: 'Ada Lovelace', email: 'ada@example.com', venue: 'The Harbour Room' }, { resume_token: resume });
const round2 = await settled(xid, (d) => d.review?.waiting === 'review');
const count = psql('postgres-content', 'cms_content', `select count(*) from "FormSubmission" where "formId" = '${changes.id}'`);
check('sending the form again updates the same response and returns to the same review step', resent.status < 300 && count === '1' && round2?.answers?.venue === 'The Harbour Room' && round2.review?.step === 'legal', `count ${count}`);
check('the reviewer is asked again, with links of the new round', !!(await mailTo(email, 'Review needed')));
const stale = await admin('POST', `/api/forms/submissions/${xid}/review/link`, { decision: 'approve', token: roundOne }, E);
check('the review link of round one no longer fits round two', stale.json?.data?.state === 'invalid', `status ${stale.status} ${JSON.stringify(stale.json?.data?.state)}`);
const staleDecide = await admin('POST', `/api/forms/submissions/${xid}/review`, { decision: 'approve', token: roundOne }, E);
check('...and decides nothing when it is sent along (409)', staleDecide.status === 409 && staleDecide.json?.code === 'LINK_NOT_VALID' && (await detail(xid)).review?.decisions?.length === 0, `status ${staleDecide.status}`);
const used = await respond(changes, { name: 'Ada Lovelace', email: 'ada@example.com', venue: 'Somewhere else' }, { resume_token: resume });
check('the respondent\'s link is used once: sent again, it makes a new response and leaves this one alone', (await detail(xid)).answers?.venue === 'The Harbour Room', `status ${used.status}`);
const limit = await admin('POST', `/api/forms/submissions/${xid}/review`, { decision: 'request_changes', comment: 'Once more.' }, E);
const overLimit = await settled(xid, (d) => d.pipeline?.status === 'done');
check('at the limit, asking again takes the reject path and writes to nobody', limit.status === 200 && JSON.stringify(overLimit?.tags) === '["declined"]' && !(await inbox()).some((m) => m.to.includes('ada@example.com')), JSON.stringify(overLimit?.tags));

// --- A link for changes only ever answers that request ----------------------------------------------------------------
await clearMail();
const late = await form('late', { request_changes: {} });
await respond(late, { name: 'Late Test', email: 'late@example.com' });
const lid = await latest(late);
await settled(lid, (d) => !!d.review);
await admin('POST', `/api/forms/submissions/${lid}/review`, { decision: 'request_changes', comment: 'Add the venue.' }, E);
const lateLink = /\?resume=([A-Za-z0-9_-]+)/.exec((await mailTo('late@example.com', 'Changes needed'))?.text ?? '')?.[1];
const rerun = await api('POST', `/v2/admin/forms/submissions/${lid}/rerun/`, {});
const afterRerun = await settled(lid, (d) => d.review?.waiting === 'review');
const tooLate = await respond(late, { name: 'Late Test', email: 'late@example.com', venue: 'Too late' }, { resume_token: lateLink });
const lateCount = psql('postgres-content', 'cms_content', `select count(*) from "FormSubmission" where "formId" = '${late.id}'`);
check('after the pipeline was run again, the old link changes nothing and makes nothing (409)', !!lateLink && rerun.status === 200 && afterRerun?.review?.waiting === 'review' && tooLate.status === 409 && tooLate.json?.code === 'CHANGES_NOT_WAITING' && lateCount === '1' && (await detail(lid)).answers?.venue === undefined, `rerun ${rerun.status} resubmit ${tooLate.status} count ${lateCount}`);
const leases = psql('postgres-content', 'cms_content', `select count(*) from "FormSubmission" where "pipelineLock" is not null`);
check('no response is left held after all of this', leases === '0', leases);

// --- Events, audit, the reference, the database ----------------------------------------------------------------------
const timeline = (await api('GET', `/v2/admin/forms/submissions/${xid}/events/`)).json?.data?.map((e) => e.type) ?? [];
check('the timeline has every decision, the request for changes and the resubmission', ['review_decided', 'changes_requested', 'resubmitted', 'changes_limit_reached'].every((t) => timeline.includes(t)), timeline.join(' '));
await pause(6000);
const audit = await api('GET', '/v2/admin/audit/?action=forms.submission.reviewed&limit=100');
check('decisions are in the audit log under the person\'s name or the key, with no token and no comment', audit.status === 200 && (audit.json?.data ?? []).length >= 6 && !audit.text.includes(token) && !audit.text.includes('Above my limit'), `${(audit.json?.data ?? []).length} entries`);
const spec = (await api('GET', '/openapi.json', undefined, {})).json;
check('the API reference has the decide and link-check routes', !!spec?.paths?.['/v2/admin/forms/submissions/{sid}/review/']?.post && !!spec?.paths?.['/v2/admin/forms/submissions/{sid}/review/link/']?.post);
check('the migrations are applied on a fresh database', psql('postgres-content', 'cms_content', `select count(*) from "_prisma_migrations" where (migration_name like '%form_decided_events' or migration_name like '%form_pipeline_lock') and finished_at is not null`) === '2');
const apiLog = compose('logs', 'api');
const workerLog = compose('logs', 'worker');
check('no key and no link token is in the API or worker logs', [KEY, READ, token, resume].every((s) => !apiLog.includes(s) && !workerLog.includes(s)));

for (const issued of [w, r]) if (issued?.record?.id) await admin('DELETE', `/api/tenants/${demo}/environments/${dev}/api-keys/${issued.record.id}`);

console.log(failed === 0 ? '\nALL CHECKS PASSED' : `\n${failed} CHECK(S) FAILED`);
process.exit(failed === 0 ? 0 : 1);
