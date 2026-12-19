// Fresh-install proof for spec 066: form variables and step outputs.
//
//   API_PORT=3965 ADMIN_PORT=3966 CONTENT_DB_PORT=5585 ADMIN_DB_PORT=5586 REDIS_PORT=6485 AZURITE_BLOB_PORT=10165 \
//     OUTBOUND_ALLOWED_HOSTS=api docker compose -p loomwork-065 up --build -d
//   node e2e/fresh-install/066-form-variables.mjs
//   docker compose -p loomwork-065 down -v
//
// OUTBOUND_ALLOWED_HOSTS=api lets the pipeline's webhook step call a receiver inside the stack (the API's own
// public preview route, which answers JSON to anyone and changes nothing for an unknown link). In a real
// installation a receiver is a public https address and needs no exemption.
//
// Signs in to the Admin UI as the bootstrap super admin, builds a form whose pipeline uses variables, a designed
// webhook request and a captured value, publishes it, submits a response through the public API, and reads the
// result. One line per check; never prints the password, a key or a header value.
import { execFileSync } from 'node:child_process';

const PROJECT = process.env.PROJECT || 'loomwork-065';
const ADMIN = process.env.ADMIN_URL || 'http://localhost:3966';
const API = process.env.API_URL || 'http://localhost:3965';
const compose = (...args) => execFileSync('docker', ['compose', '-p', PROJECT, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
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
async function admin(method, path, body, extra = {}) {
  const res = await fetch(`${ADMIN}${path}`, {
    method,
    headers: { Origin: ADMIN, ...(cookie && { Cookie: cookie }), ...(body !== undefined && { 'Content-Type': 'application/json' }), ...extra },
    ...(body !== undefined && { body: JSON.stringify(body) }),
    redirect: 'manual',
  });
  const set = res.headers.getSetCookie?.() ?? [];
  if (set.length) cookie = [...cookie.split('; ').filter(Boolean), ...set.map((c) => c.split(';')[0])].join('; ');
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch { /* not JSON */ }
  return { status: res.status, json, text };
}

check('sign in to the Admin UI', (await admin('POST', '/api/auth/sign-in/email', { email, password })).status === 200);
const demo = ((await admin('GET', '/api/session/tenants')).json?.tenants ?? []).find((t) => t.name === 'Demo');
const dev = psql('postgres-admin', 'cms_admin', `select id from "Environment" where "tenantId" = '${demo.id}' and type::text ilike 'dev%' limit 1`);
check('switch to Demo / Development', (await admin('POST', '/api/session/switch', { tenantId: demo.id, environmentId: dev })).status === 200);
const E = { 'X-Loomwork-Environment': dev };
// The forms proxy takes paths without a trailing slash (it adds the slash the API needs)
const forms = (method, path, body) => admin(method, `/api/forms${path.replace(/\/$/, '')}`, body, E);
// A key of its own per run, so the script can be run again on the same install
const KEY = `proof-${Date.now().toString(36)}`;

const definition = {
  fields: [
    { key: 'name', type: 'short_text', label: 'Your name', required: true },
    { key: 'email', type: 'email', label: 'Email', required: true },
    { key: 'guests', type: 'number', label: 'Guests' },
  ],
};
const steps = [
  {
    id: 'ask', name: 'Ask the receiver', type: 'webhook',
    config: {
      url: 'http://api:3800/preview/proof-{submission.id}-not-a-real-link/verify-email/',
      headers: { Authorization: 'Bearer proof-only-token', 'X-Guests': '{guests}' },
      body: { email: '{email}' },
      capture: { answer: 'data.message', missing: 'data.nope' },
    },
  },
  { id: 'route', type: 'branch', config: { paths: [{ name: 'Answered', when: { field: '$steps.ask.output.answer', op: 'not_empty' }, goto: 'mark' }], otherwise: 'end' } },
  { id: 'mark', type: 'update', config: { status: 'in_progress', tags_add: ['guests-{guests}', 'by-{name}'] } },
  { id: 'end', type: 'end' },
];

// --- Saving checks every variable --------------------------------------------------------------------------------
const bad = await forms('POST', '/', { key: `${KEY}-bad`, name: 'Bad', definition, settings: { pipeline: { steps: [{ id: 'n', type: 'notify', config: { to: ['{nmae}'] } }, { id: 'w', type: 'webhook', config: { url: 'https://{name}.example.com/x' } }] } } });
const problems = (bad.json?.details?.errors?.pipeline ?? []).join(' | ');
check('a typo in a variable and a variable in a webhook host are refused, each with its step', bad.status === 422 && /n: to: unknown variable "nmae"/.test(problems) && /w: url: .*only after the host/.test(problems), problems.slice(0, 120));

const made = await forms('POST', '/', { key: KEY, name: 'Proof inquiry', definition, settings: { pipeline: { steps } } });
check('save a form whose pipeline uses variables, headers, a JSON body and a capture', made.status === 201, `status ${made.status} ${made.status !== 201 ? made.text.slice(0, 200) : ''}`);
const id = made.json.data.id;
check('publish it', (await forms('POST', `/${id}/publish/`)).status === 200);

// --- The variables each step may use, from the API --------------------------------------------------------------
const vars = (await forms('GET', `/${id}/pipeline/variables/`)).json?.data?.variables ?? {};
const at = (step) => (vars[step] ?? []).map((v) => v.variable);
check('the first step is offered the form and the response, not its own output', at('ask').includes('{email}') && at('ask').includes('{submission.id}') && !at('ask').some((v) => v.startsWith('{steps.')));
check('a later step is offered what the webhook captured', at('mark').includes('{steps.ask.output.answer}'));

// --- Dry run -------------------------------------------------------------------------------------------------------
const dry = await forms('POST', `/${id}/pipeline/test/`, { answers: { name: 'Ada', email: 'ada@example.com', guests: 12 }, sample_outputs: { ask: { answer: 'sample' } } });
const resolved = Object.fromEntries((dry.json?.data?.resolved ?? []).map((r) => [r.step, r]));
check('the dry run shows the resolved address, body and tags, and hides the credential', dry.status === 200
  && resolved.ask?.url === 'http://api:3800/preview/proof-test-not-a-real-link/verify-email/'
  && resolved.ask?.headers?.Authorization === '[hidden]' && resolved.ask?.headers?.['X-Guests'] === '12'
  && resolved.ask?.body?.email === 'ada@example.com'
  && JSON.stringify(resolved.mark?.tags_add) === JSON.stringify(['guests-12', 'by-Ada'])
  && !dry.text.includes('proof-only-token'), JSON.stringify(resolved.ask ?? {}).slice(0, 160));
check('the dry run took the branch the sample output opened', JSON.stringify(dry.json?.data?.path) === JSON.stringify(['ask', 'route', 'mark', 'end']));

// --- A real response, through the public API with the environment's read key --------------------------------
const org = psql('postgres-content', 'cms_content', `select id from "Organization" where "externalId" = '${dev}'`);
const keys = (await admin('GET', `/api/tenants/${demo.id}/environments/${dev}/api-keys`, undefined, E));
const pub = await admin('GET', `/api/cms/forms/${KEY}/`, undefined, E);
check('the published form is served to a read key (through the proxy)', pub.status === 200 && !!pub.json?.data?.started_token, `status ${pub.status}`);
// A response sent within three seconds of loading the form is held as likely spam: wait as a person would
await new Promise((r) => setTimeout(r, 4000));
const sent = await admin('POST', `/api/cms/forms/${KEY}/submissions/`, { answers: { name: 'Ada "Countess"\r\nX-Evil: 1', email: 'ada@example.com', guests: 40 }, started_token: pub.json?.data?.started_token }, E);
void keys;
let row = '';
for (let i = 0; i < 40; i++) {
  row = psql('postgres-content', 'cms_content', `select id || '|' || status || '|' || array_to_string(tags, ',') || '|' || coalesce(pipeline->>'status','') || '|' || coalesce(pipeline->'outputs'->'ask'->>'answer','') from "FormSubmission" where "organizationId" = '${org}' order by "createdAt" desc limit 1`);
  if (row && /\|(done|failed)\|/.test(row)) break;
  await new Promise((r) => setTimeout(r, 500));
}
const [sid, status, tags, pipeline, answer] = row.split('|');
check('a response is accepted', sent.status < 300 && !!sid, `status ${sent.status} ${sent.status >= 300 ? sent.text.slice(0, 200) : ''}`);
check('its pipeline ran to the end', pipeline === 'done', `pipeline ${pipeline}`);
check('the receiver\'s answer was captured into the saved state', answer.startsWith('If this address may open the preview'), answer.slice(0, 50));
check('the branch read the captured value and the update used variables', status === 'in_progress' && /guests-40/.test(tags), `status ${status}, tags ${tags}`);
check('a tag made from an answer is one clean line', /by-Ada "Countess" X-Evil: 1/.test(tags) && !/[\r\n]/.test(tags), tags);
const events = psql('postgres-content', 'cms_content', `select type || ' ' || data::text from "FormSubmissionEvent" where "submissionId" = '${sid}' order by "createdAt"`);
check('the timeline shows the call, what was captured and what was not', /webhook_sent .*"captured": \["answer"\]/.test(events) && /capture_failed .*"missing\\": the path found nothing/.test(events), events.split('\n').filter((l) => /webhook|capture/.test(l)).join(' ; ').slice(0, 200));
check('no credential is on the timeline or in the saved state', !/proof-only-token/.test(events) && !/proof-only-token/.test(psql('postgres-content', 'cms_content', `select pipeline::text from "FormSubmission" where id = '${sid}'`)));
const detail = await forms('GET', `/submissions/${sid}/`);
check('the API returns the outputs with the response', detail.json?.data?.pipeline?.outputs?.ask?.answer === answer);

console.log(failed === 0 ? '\nALL CHECKS PASSED' : `\n${failed} CHECK(S) FAILED`);
process.exit(failed === 0 ? 0 : 1);
