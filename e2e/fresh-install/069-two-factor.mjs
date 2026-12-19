// Fresh-install proof for spec 069: two-factor sign-in, sign-in links, the policy for a tenant, recovery.
//
// Run against a clean install with the mail catcher beside it and the Admin UI's email pointed at it:
//
//   API_PORT=3965 ADMIN_PORT=3966 CONTENT_DB_PORT=5585 ADMIN_DB_PORT=5586 REDIS_PORT=6485 AZURITE_BLOB_PORT=10165 \
//   RESEND_API_URL=http://mail:8025 RESEND_API_KEY=proof-not-a-real-key EMAIL_FROM="Loomwork proof <admin@loomwork.local>" \
//   FORMS_FROM="Loomwork proof <forms@loomwork.local>" \
//     docker compose -p loomwork-065 -f docker-compose.yml -f e2e/mail.compose.yml up --build -d
//   node e2e/fresh-install/069-two-factor.mjs
//
// Everything goes over HTTP to the Admin UI, as a browser would; the database is read only to show what is (and
// is not) stored. Codes are what an authenticator app would show for the key the set-up step gives.
//
// The last part starts the Admin UI again without the local switch for super admins (REQUIRE_SUPER_ADMIN_TWO_FACTOR),
// to show the rule a real deployment has, and then puts it back. It needs the same environment the stack was
// started with (ports, the compose files); set PROOF_SKIP_RESTART=1 to leave it out.
import { execFileSync } from 'node:child_process';
import { createHmac } from 'node:crypto';

const PROJECT = process.env.PROJECT || 'loomwork-065';
const ADMIN = process.env.ADMIN_URL || 'http://localhost:3966';
const MAIL = process.env.MAIL_URL || 'http://localhost:3968';
const compose = (args, env = process.env) => execFileSync('docker', ['compose', '-p', PROJECT, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], env });
const psql = (sql) => compose(['exec', '-T', 'postgres-admin', 'psql', '-U', 'cms', '-d', 'cms_admin', '-At', '-c', sql]).trim();

let failed = 0;
const check = (name, ok, detail = '') => {
  if (!ok) failed++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`);
};
const pause = (ms) => new Promise((r) => setTimeout(r, ms));

/** A browser: its own cookies */
function browser() {
  const jar = new Map();
  async function call(method, path, body, extra = {}) {
    const res = await fetch(`${ADMIN}${path}`, {
      method,
      redirect: 'manual',
      headers: { Origin: ADMIN, ...(jar.size && { Cookie: [...jar].map(([k, v]) => `${k}=${v}`).join('; ') }), ...(body !== undefined && { 'Content-Type': 'application/json' }), ...extra },
      ...(body !== undefined && { body: JSON.stringify(body) }),
    });
    for (const line of res.headers.getSetCookie?.() ?? []) {
      const [pair, ...attrs] = line.split(';');
      const eq = pair.indexOf('=');
      const [name, value] = [pair.slice(0, eq).trim(), pair.slice(eq + 1)];
      if (!value || attrs.some((a) => /^\s*max-age=0\s*$/i.test(a))) jar.delete(name);
      else jar.set(name, value);
    }
    const text = await res.text();
    let json = null;
    try { json = JSON.parse(text); } catch { /* not JSON */ }
    return { status: res.status, json, text, location: res.headers.get('location') };
  }
  return {
    get: (path, extra) => call('GET', path, undefined, extra),
    post: (path, body = {}, extra) => call('POST', path, body, extra),
    put: (path, body, extra) => call('PUT', path, body, extra),
    signedIn: () => [...jar.keys()].some((k) => k.endsWith('session_token')),
    token: () => decodeURIComponent([...jar].find(([k]) => k.endsWith('session_token'))?.[1] ?? '').split('.')[0],
    forget: () => jar.clear(),
  };
}

/** RFC 6238: what an authenticator app shows for a base32 key */
function totp(key, at = Date.now()) {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let bits = '';
  for (const ch of key.replace(/\s|=/g, '').toUpperCase()) bits += alphabet.indexOf(ch).toString(2).padStart(5, '0');
  const bytes = Buffer.from((bits.match(/.{8}/g) ?? []).map((b) => parseInt(b, 2)));
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(at / 30_000)));
  const mac = createHmac('sha1', bytes).update(counter).digest();
  const offset = mac[mac.length - 1] & 0x0f;
  return String((((mac[offset] & 0x7f) << 24) | (mac[offset + 1] << 16) | (mac[offset + 2] << 8) | mac[offset + 3]) % 1_000_000).padStart(6, '0');
}
const used = new Set();
/** A code that was not used yet (each works once): waits for the next half minute when it has to */
async function freshCode(key) {
  for (;;) {
    const code = totp(key);
    if (!used.has(code)) { used.add(code); return code; }
    await pause(2000);
  }
}
/** The library allows three code checks in ten seconds from one address */
const breathe = () => pause(11_000);

const inbox = async () => (await (await fetch(`${MAIL}/messages`)).json()).messages;
const clearMail = () => fetch(`${MAIL}/messages`, { method: 'DELETE' });
async function mailTo(to, subject, wait = 20_000) {
  for (const until = Date.now() + wait; Date.now() < until; await pause(500)) {
    const found = (await inbox()).filter((m) => [m.to].flat().includes(to) && m.subject.includes(subject)).pop();
    if (found) return found;
  }
  return null;
}
const linkIn = (mail, part) => new RegExp(`https?://\\S*${part}\\S*`).exec(mail?.text ?? '')?.[0]?.replace(/[)>.]+$/, '') ?? '';
const pathOf = (url) => { const u = new URL(url); return `${u.pathname}${u.search}`; };

const logs = compose(['logs', 'bootstrap']);
const rootEmail = /Email:\s+(\S+)/.exec(logs)[1];
const rootPassword = /Password:\s+(\S+)/.exec(logs)[1];
const tag = Date.now().toString(36);
const MEMBER = `member-${tag}@example.com`;
const MEMBER_PASSWORD = `proof-${tag}-not-a-secret-123`;

// --- A local install: the super admin signs in without a second factor, and the output said so ------------------------
check('the bootstrap output says what the first sign-in asks for', /Two-factor sign-in is not required of the super admin on this\s+local install/.test(logs.replace(/bootstrap-1\s+\|\s?/g, '')), 'missing notice');
const root = browser();
const rootIn = await root.post('/api/auth/sign-in/email', { email: rootEmail, password: rootPassword });
check('the super admin signs in with the password alone on this local install', rootIn.status === 200 && root.signedIn(), `status ${rootIn.status}`);
const demo = psql(`select id from "Tenant" where name = 'Demo' limit 1`);
const dev = psql(`select id from "Environment" where "tenantId" = '${demo}' and type::text ilike 'dev%' limit 1`);
await root.post('/api/session/switch', { tenantId: demo, environmentId: dev });
check('...and reaches the tenant', (await root.get('/api/session/context')).status === 200 && (await root.get('/api/cms/admin/overview/')).status === 200);
const config = await browser().get('/api/auth-config');
check('the sign-in pages are told: no captcha configured, sign-in links can be sent', config.status === 200 && config.json?.captcha === null && config.json?.magicLink === true, config.text.slice(0, 120));

// --- A member -----------------------------------------------------------------------------------------------------------
await clearMail();
const invited = await root.post(`/api/tenants/${demo}/invites`, { email: MEMBER, role: 'EDITOR' });
const inviteLink = linkIn(await mailTo(MEMBER, 'invited'), '/invite/');
check('an Editor is invited by email', invited.status === 201 && inviteLink.includes('/invite/'), `status ${invited.status}`);
const member = browser();
const signedUp = await member.post('/api/auth/sign-up/email', { email: MEMBER, password: MEMBER_PASSWORD, name: 'Mel Member' });
const verifyLink = linkIn(await mailTo(MEMBER, 'Verify your email'), '/api/auth/verify-email');
await member.get(pathOf(verifyLink));
const accepted = await member.post(`/api/invites/${inviteLink.split('/invite/')[1]}/accept`);
check('they make their account and join', signedUp.status === 200 && accepted.status < 300 && member.signedIn(), `sign-up ${signedUp.status} accept ${accepted.status}`);
check('without the rule they are in', (await member.get('/api/session/context')).status === 200);
check('a member below Admin cannot read or change the tenant\'s sign-in policy (403)', (await member.get(`/api/tenants/${demo}/two-factor`)).status === 403 && (await member.put(`/api/tenants/${demo}/two-factor`, { required: true })).status === 403);

// --- The tenant requires it ---------------------------------------------------------------------------------------------
const required = await root.put(`/api/tenants/${demo}/two-factor`, { required: true });
check('an owner (here the super admin) requires two-factor sign-in for the tenant', required.status === 200 && psql(`select "requireTwoFactor" from "Tenant" where id = '${demo}'`) === 't', `status ${required.status}`);
const page = await member.get('/content/pages');
check('a page of the tenant sends the member to set it up', page.status === 307 && (page.location ?? '').includes('/two-factor/setup?callbackUrl=%2Fcontent%2Fpages'), `${page.status} ${page.location}`);
const refusals = [];
for (const [what, path, extra] of [
  ['the tenant\'s own routes', `/api/tenants/${demo}/members`],
  ['the session\'s tenant', '/api/session/context'],
  ['the CMS proxy', '/api/cms/admin/overview/'],
  ['the forms proxy', '/api/forms'],
  ['a proxy call that names the environment', '/api/cms/admin/overview/', { 'X-Loomwork-Environment': dev }],
  ['a link into the environment', `/open/${dev}/content/pages`],
]) {
  const res = await member.get(path, extra);
  const ok = path.startsWith('/open/') ? res.status === 307 && (res.location ?? '').includes('/two-factor/setup') : res.status === 403 && res.json?.code === 'TWO_FACTOR_REQUIRED' && res.json?.action === 'enrol';
  if (!ok) refusals.push(`${what}: ${res.status}`);
}
check('every way into the tenant is closed to them: its routes, the proxies, the environment header, a direct link', refusals.length === 0, refusals.join('; '));
const switchIn = await member.post('/api/session/switch', { tenantId: demo, environmentId: dev });
check('...and choosing the tenant is refused too (403), with what to do', switchIn.status === 403 && switchIn.json?.code === 'TWO_FACTOR_REQUIRED' && switchIn.json?.url === '/two-factor/setup', `status ${switchIn.status}`);
const status = await member.get('/api/two-factor');
check('they can still see where they stand, and why', status.status === 200 && status.json?.enabled === false && JSON.stringify(status.json?.required) === JSON.stringify({ superAdmin: false, tenants: ['Demo'] }), status.text.slice(0, 160));

// --- Setting it up ------------------------------------------------------------------------------------------------------
check('setting it up needs the password', (await member.post('/api/auth/two-factor/enable', { password: 'not-the-password-at-all' })).status === 400);
const started = await member.post('/api/auth/two-factor/enable', { password: MEMBER_PASSWORD });
const key = new URL(started.json?.totpURI ?? 'otpauth://x').searchParams.get('secret') ?? '';
const backupCodes = started.json?.backupCodes ?? [];
check('it gives a key for an authenticator app and ten backup codes', started.status === 200 && /^[A-Z2-7]{16,}$/.test(key) && backupCodes.length === 10, `status ${started.status}`);
const userId = psql(`select id from "User" where email = '${MEMBER}'`);
check('nothing is on until a code was accepted', psql(`select "twoFactorEnabled" from "User" where id = '${userId}'`) === 'f' && (await member.get('/api/session/context')).status === 403);
check('a wrong code turns nothing on (401)', (await member.post('/api/auth/two-factor/verify-totp', { code: '000000' })).status === 401 && psql(`select "twoFactorEnabled" from "User" where id = '${userId}'`) === 'f');
const firstCode = await freshCode(key);
const turnedOn = await member.post('/api/auth/two-factor/verify-totp', { code: firstCode });
check('a code from the app turns it on, and this session has given its second factor', turnedOn.status === 200 && psql(`select "twoFactorEnabled" from "User" where id = '${userId}'`) === 't' && psql(`select count(*) from "Session" where token = '${member.token()}' and "twoFactorVerifiedAt" is not null`) === '1', `status ${turnedOn.status}`);
check('the member is in the tenant again', (await member.get('/api/session/context')).status === 200 && (await member.get('/api/cms/admin/overview/')).status === 200);
const stored = psql(`select "backupCodes" || '|' || secret from "TwoFactor" where "userId" = '${userId}'`);
const storedCodes = JSON.parse(stored.split('|')[0]);
check('backup codes are stored as hashes, and the key encrypted: neither can be read back from the database', storedCodes.length === 10 && storedCodes.every((c) => /^h1:[0-9a-f]{64}$/.test(c)) && backupCodes.every((c) => !stored.includes(c)) && !stored.includes(key));

// --- Signing in with a code ---------------------------------------------------------------------------------------------
await breathe();
member.forget();
const withPassword = await member.post('/api/auth/sign-in/email', { email: MEMBER, password: MEMBER_PASSWORD });
check('the password is not enough any more: no session, a code is asked for', withPassword.json?.twoFactorRedirect === true && !member.signedIn(), withPassword.text.slice(0, 120));
check('the code page is reachable before there is a session', (await member.get('/two-factor')).status === 200);
check('a wrong code signs nobody in (401)', (await member.post('/api/auth/two-factor/verify-totp', { code: '123456' })).status === 401 && !member.signedIn());
const replay = await member.post('/api/auth/two-factor/verify-totp', { code: firstCode });
check('the code that turned it on cannot be used again, even inside its half minute (401)', replay.status === 401 && !member.signedIn(), `status ${replay.status}`);
await breathe();
const withCode = await member.post('/api/auth/two-factor/verify-totp', { code: await freshCode(key), trustDevice: true });
check('the next code signs in', withCode.status === 200 && member.signedIn() && (await member.get('/api/session/context')).status === 200, `status ${withCode.status}`);
member.forget();
const again = await member.post('/api/auth/sign-in/email', { email: MEMBER, password: MEMBER_PASSWORD });
check('no device is ever trusted: the next sign-in asks again', again.json?.twoFactorRedirect === true && !member.signedIn());

// --- A sign-in link -----------------------------------------------------------------------------------------------------
await clearMail();
member.forget();
const asked = await member.post('/api/auth/sign-in/magic-link', { email: MEMBER, callbackURL: '/dashboard', errorCallbackURL: '/login?link=invalid' });
const linkMail = await mailTo(MEMBER, 'Your Loomwork sign-in link');
const signInLink = linkIn(linkMail, '/api/auth/magic-link/verify');
check('a sign-in link is emailed', asked.status === 200 && !!signInLink && /15 minutes/.test(linkMail?.text ?? ''), `status ${asked.status}`);
const token = new URL(signInLink).searchParams.get('token');
check('the link\'s token is stored hashed', psql(`select count(*) from "Verification" where identifier like '%${token}%' or value like '%${token}%'`) === '0');
const followed = await member.get(pathOf(signInLink));
check('the link signs in...', followed.status === 302 && member.signedIn(), `status ${followed.status}`);
const afterLink = await member.get('/api/session/context');
check('...and the code is still asked for: nothing of the tenant until then (403, verify)', afterLink.status === 403 && afterLink.json?.action === 'verify' && (await member.get('/content/pages')).location?.includes('/two-factor?'), `status ${afterLink.status}`);
const second = browser();
const reused = await second.get(pathOf(signInLink));
check('the link works once', !second.signedIn() && (reused.location ?? '').includes('error='), `${reused.status} ${reused.location}`);
await breathe();
const byBackup = await member.post('/api/auth/two-factor/verify-backup-code', { code: backupCodes[0] });
check('a backup code is the second factor too', byBackup.status === 200 && (await member.get('/api/session/context')).status === 200, `status ${byBackup.status}`);
check('...once: nine are left', (await member.get('/api/two-factor')).json?.backupCodesLeft === 9);
const other = browser();
await other.post('/api/auth/sign-in/email', { email: MEMBER, password: MEMBER_PASSWORD });
check('the same backup code a second time is refused (401)', (await other.post('/api/auth/two-factor/verify-backup-code', { code: backupCodes[0] })).status === 401 && !other.signedIn());
await clearMail();
const unknown = await browser().post('/api/auth/sign-in/magic-link', { email: `nobody-${tag}@example.com`, callbackURL: '/dashboard' });
await pause(2500);
check('an address with no account gets the same answer, and no email; nobody is made', unknown.status === asked.status && unknown.text === asked.text && (await inbox()).length === 0 && psql(`select count(*) from "User" where email = 'nobody-${tag}@example.com'`) === '0');

// --- Turning it off, and a super admin's reset --------------------------------------------------------------------------
await breathe();
const elsewhere = browser();
await elsewhere.post('/api/auth/sign-in/email', { email: MEMBER, password: MEMBER_PASSWORD });
await elsewhere.post('/api/auth/two-factor/verify-totp', { code: await freshCode(key) });
check('turning it off needs a current code: none, or a wrong one, changes nothing', (await member.post('/api/two-factor/disable', {})).status === 400 && (await member.post('/api/two-factor/disable', { code: '000000' })).status === 401 && psql(`select "twoFactorEnabled" from "User" where id = '${userId}'`) === 't');
check('the library\'s own turn-off (password only) is not there (404)', (await member.post('/api/auth/two-factor/disable', { password: MEMBER_PASSWORD })).status === 404);
await breathe();
const off = await member.post('/api/two-factor/disable', { code: await freshCode(key) });
check('with a current code it is off, and the person\'s other sessions are ended', off.status === 200 && off.json?.otherSessionsEnded >= 1 && psql(`select count(*) from "Session" where token = '${elsewhere.token()}'`) === '0', `status ${off.status} ${off.text.slice(0, 80)}`);
check('...at once: the other session is refused (401)', (await elsewhere.get('/api/session/context')).status === 401);
check('...and the tenant asks them to set it up again', (await member.get('/api/session/context')).json?.action === 'enrol');
const again2 = await member.post('/api/auth/two-factor/enable', { password: MEMBER_PASSWORD });
const key2 = new URL(again2.json?.totpURI ?? 'otpauth://x').searchParams.get('secret') ?? '';
await breathe();
await member.post('/api/auth/two-factor/verify-totp', { code: totp(key2) });
check('they set it up again', psql(`select "twoFactorEnabled" from "User" where id = '${userId}'`) === 't' && (await member.get('/api/session/context')).status === 200);
check('a member cannot reset anyone\'s two-factor (403)', (await member.post(`/api/admin/users/${userId}/two-factor/reset`)).status === 403);
const rootId = psql(`select id from "User" where email = '${rootEmail}'`);
check('a super admin cannot reset their own this way (400)', (await root.post(`/api/admin/users/${rootId}/two-factor/reset`)).status === 400);
await clearMail();
const reset = await root.post(`/api/admin/users/${userId}/two-factor/reset`);
const resetMail = await mailTo(MEMBER, 'Two-factor sign-in was reset');
check('a super admin resets it: off, every session of that person ended, and they are emailed', reset.status === 200 && psql(`select "twoFactorEnabled" from "User" where id = '${userId}'`) === 'f' && psql(`select count(*) from "Session" where "userId" = '${userId}'`) === '0' && psql(`select count(*) from "TwoFactor" where "userId" = '${userId}'`) === '0' && !!resetMail, `status ${reset.status}`);
const signedOut = await member.get('/api/session/context');
check('the member\'s open session stops working at once (401), not when a cached copy runs out', signedOut.status === 401 && (await member.get('/content/pages')).location?.includes('/login'), `status ${signedOut.status}`);

// --- Rate limits --------------------------------------------------------------------------------------------------------
const victim = `limit-${tag}@example.com`;
const tries = [];
// Paced: the library also stops bursts (it counts sign-ins from one address that follow each other within ten seconds), which is not what is shown here
for (let i = 0; i < 11; i++) {
  tries.push((await browser().post('/api/auth/sign-in/email', { email: victim, password: 'wrong-password-here-123' })).status);
  await pause(10_500);
}
check('password sign-in: the eleventh try for one account in ten minutes is refused (429)', tries.slice(0, 10).every((s) => s === 401) && tries[10] === 429, tries.join(','));

// --- The audit log, the logs, the database ------------------------------------------------------------------------------
await pause(1500);
const actions = psql(`select string_agg(distinct action, ',') from "AuditLog" where action like 'auth.two_factor%' or action like 'auth.magic_link%' or action like 'tenant.two_factor%' or action = 'auth.sign_in.rate_limited'`).split(',');
const expected = ['auth.two_factor.enabled', 'auth.two_factor.verified', 'auth.two_factor.failed', 'auth.two_factor.backup_code_used', 'auth.two_factor.disabled', 'auth.two_factor.reset', 'auth.magic_link.requested', 'auth.magic_link.used', 'tenant.two_factor.required_changed', 'auth.sign_in.rate_limited'];
check('the audit log has every step', expected.every((a) => actions.includes(a)), `missing: ${expected.filter((a) => !actions.includes(a)).join(', ')}`);
const auditText = psql(`select coalesce(string_agg(metadata::text, ' '), '') from "AuditLog" where action like 'auth.%' or action like 'tenant.two_factor%'`);
const secrets = [key, key2, token, firstCode, ...backupCodes, MEMBER_PASSWORD].filter(Boolean);
check('...with no code, key, link or password in it', secrets.every((s) => !auditText.includes(s)));
const adminLog = compose(['logs', 'admin']);
check('none of them is in the Admin UI\'s log either', secrets.every((s) => !adminLog.includes(s)));
check('the migration is applied on a fresh database', psql(`select count(*) from "_prisma_migrations" where migration_name like '%two_factor' and finished_at is not null`) === '1');
await root.put(`/api/tenants/${demo}/two-factor`, { required: false });
check('the policy is put back', psql(`select "requireTwoFactor" from "Tenant" where id = '${demo}'`) === 'f');

// --- The rule of a real deployment: super admins must use it ------------------------------------------------------------
if (process.env.PROOF_SKIP_RESTART === '1') {
  console.log('SKIP  super admins without the local switch (PROOF_SKIP_RESTART=1)');
} else {
  const up = async (value) => {
    compose(['up', '-d', '--no-deps', 'admin'], { ...process.env, REQUIRE_SUPER_ADMIN_TWO_FACTOR: value });
    for (let i = 0; i < 60; i++) {
      if ((await fetch(`${ADMIN}/login`).then((r) => r.status).catch(() => 0)) === 200) return;
      await pause(2000);
    }
  };
  try {
    await up('true');
    const strict = browser();
    const signIn = await strict.post('/api/auth/sign-in/email', { email: rootEmail, password: rootPassword });
    const dashboard = await strict.get('/dashboard');
    const call = await strict.get('/api/session/context');
    const tenants = await strict.get('/api/session/tenants');
    check('without the local switch, a super admin who has no two-factor is sent to set it up, from everywhere', signIn.status === 200 && dashboard.status === 307 && (dashboard.location ?? '').includes('/two-factor/setup') && call.status === 403 && call.json?.action === 'enrol' && tenants.status === 403, `page ${dashboard.status} api ${call.status} tenants ${tenants.status}`);
    check('...and can do so', (await strict.get('/two-factor/setup')).status === 200 && (await strict.get('/api/two-factor')).json?.required?.superAdmin === true);
  } finally {
    await up(process.env.REQUIRE_SUPER_ADMIN_TWO_FACTOR ?? 'false');
  }
  const back = browser();
  await back.post('/api/auth/sign-in/email', { email: rootEmail, password: rootPassword });
  check('the local switch is back', (await back.get('/api/session/context')).status === 200);
}

console.log(failed ? `\n${failed} check(s) failed` : '\nAll checks passed');
process.exit(failed ? 1 : 0);
