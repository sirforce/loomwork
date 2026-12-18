#!/usr/bin/env node
/**
 * pnpm showcase:local: the whole loomwork.link showcase on this machine, for review before any
 * Railway work (spec 058 §6, "Step 0: review locally").
 *
 *   pnpm showcase:local                 start (or update) the stack, provision it, start every site
 *   pnpm showcase:local down            stop it (keeps its data)
 *   pnpm showcase:local down --volumes  stop it and delete its data
 *
 * Options: --no-turnstile (no Cloudflare test keys), --no-sites (CMS only), --no-build, --public=<template> (remote
 * preview through tunnels: every URL a browser sees becomes the template with {name} = site id, api, cms or media,
 * e.g. https://loomwork-{name}.ngrok.app; writes .showcase/ngrok.yml; combine with --reimport so media URLs follow),
 * --reimport (reload every
 * tenant's sample content, so sample changes such as themes and menus take effect; provisioning keeps content otherwise).
 * SHOWCASE_LOCAL_PORTS="coffee=4508,www=4509" moves sites whose port is taken (by slug, site id or service).
 *
 * Its own compose project (loomwork-showcase) and ports, so it never touches the demo stack
 * (loomwork-demo, 3960/3961) or a dev stack (3800/3801):
 *   API 3970, Admin 3971, content DB 3972, admin DB 3973, Valkey 3974, Azurite 10170,
 *   sites on their manifest local_port (www 4500, coffee 4501 … launch 4507).
 *
 * Writes (gitignored, never printed): .showcase/local-stack.env (generated secrets and passwords),
 * .showcase/local.env (keys per site, from provisioning), .showcase/sites/<service>.env and
 * .showcase/compose.local.yml. Turnstile uses Cloudflare's documented always-pass test keys; email
 * is off (no RESEND_API_KEY); PostHog is off unless POSTHOG_KEY is set.
 */
import { spawnSync } from 'node:child_process';
import { createServer } from 'node:net';
import { randomBytes } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '../..');

export const PROJECT = 'loomwork-showcase';
export const PORTS = { api: 3970, admin: 3971, contentDb: 3972, adminDb: 3973, redis: 3974, azurite: 10170 };
/** Cloudflare's documented Turnstile test keys: always pass, never shown to real visitors. */
export const TURNSTILE_TEST = { siteKey: '1x00000000000000000000AA', secretKey: '1x0000000000000000000000000000000AA' };
export const ADMIN_EMAIL = 'admin@loomwork.local';

const SECRET_NAMES = ['BETTER_AUTH_SECRET', 'PROVISIONING_SECRET', 'KEY_ENCRYPTION_SECRET', 'JWT_SECRET', 'COMMERCE_SECRET_KEY', 'LOOMWORK_ADMIN_PASSWORD', 'SHOWCASE_VISITOR_PASSWORD'];

/** Internal port each starter image listens on when PORT is set (all of them honour PORT). */
const STARTER_DOCKERFILE = {
  nextjs: 'starters/nextjs/Dockerfile',
  astro: 'starters/astro/Dockerfile',
  nuxt: 'starters/nuxt/Dockerfile',
  sveltekit: 'starters/sveltekit/Dockerfile',
  aspnetcore: 'starters/aspnetcore/Dockerfile',
  website: 'website/Dockerfile',
};

export function parseArgs(argv) {
  const out = { command: 'up', volumes: false, turnstile: true, sites: true, build: true, reimport: false, public: null };
  for (const a of argv) {
    if (a === 'down' || a === 'up') out.command = a;
    else if (a === '--volumes') out.volumes = true;
    else if (a === '--no-turnstile') out.turnstile = false;
    else if (a === '--no-sites') out.sites = false;
    else if (a === '--no-build') out.build = false;
    else if (a === '--reimport') out.reimport = true;
    else if (a.startsWith('--public=')) {
      out.public = a.slice('--public='.length);
      if (!/^https:\/\/[^\s]*\{name\}[^\s]*$/.test(out.public)) throw new Error('--public needs an https URL template with {name}, e.g. https://loomwork-{name}.ngrok.app');
    }
    else throw new Error(`Unknown option: ${a}`);
  }
  return out;
}

/** Move sites to other ports: "coffee=4508,halcyon-hart=4509" (site id, slug or service). */
export function applyPortOverrides(manifest, spec) {
  const copy = structuredClone(manifest);
  for (const part of String(spec ?? '').split(',').map((p) => p.trim()).filter(Boolean)) {
    const [name, value] = part.split('=');
    const port = Number(value);
    const tenant = copy.tenants.find((t) => [t.slug, t.site_id, t.service].includes(name));
    if (!tenant || !Number.isInteger(port) || port < 1024 || port > 65535) throw new Error(`SHOWCASE_LOCAL_PORTS: bad entry "${part}"`);
    tenant.local_port = port;
  }
  const ports = copy.tenants.map((t) => t.local_port);
  if (new Set(ports).size !== ports.length) throw new Error('SHOWCASE_LOCAL_PORTS: two sites share a port');
  return copy;
}

/** Host ports that something other than this stack is listening on. */
export async function busyPorts(ports, owned = new Set(), canListen = listenable) {
  const busy = [];
  for (const port of ports) if (!owned.has(port) && !(await canListen(port))) busy.push(port);
  return busy;
}

function listenable(port) {
  return new Promise((done) => {
    const server = createServer();
    server.once('error', () => done(false));
    server.listen(port, '0.0.0.0', () => server.close(() => done(true)));
  });
}

/** Host ports already published by this compose project (re-running is fine). */
function ownedPorts() {
  const res = spawnSync('docker', ['ps', '--filter', `label=com.docker.compose.project=${PROJECT}`, '--format', '{{.Ports}}'], { encoding: 'utf8' });
  return new Set([...String(res.stdout ?? '').matchAll(/:(\d+)->/g)].map((m) => Number(m[1])));
}

export function parseEnv(text) {
  const env = {};
  for (const raw of String(text).split(/\r?\n/)) {
    const m = /^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/.exec(raw.trim());
    if (m) env[m[1]] = m[2];
  }
  return env;
}

/** The variables file written by provisioning: `# [service] name` blocks. */
export function parseServiceBlocks(text) {
  const out = {};
  let current = null;
  for (const raw of String(text).split(/\r?\n/)) {
    const line = raw.trim();
    const h = /^#\s*\[service\]\s+(\S+)/.exec(line);
    if (h) {
      current = h[1];
      out[current] = {};
    } else if (current && line && !line.startsWith('#')) {
      const eq = line.indexOf('=');
      if (eq > 0) out[current][line.slice(0, eq)] = line.slice(eq + 1);
    }
  }
  return out;
}

/** Generated once, then reused (so passwords and keys stay valid across runs). */
export function ensureSecrets(existing, gen = () => randomBytes(24).toString('hex')) {
  const out = { ...existing };
  for (const name of SECRET_NAMES) if (!out[name]) out[name] = gen();
  return out;
}

/**
 * Public URLs for remote preview (--public): `{name}` is each site's id, `api`, `cms` (the Admin UI) or `media`
 * (the blob store). null without a template.
 */
export function publicUrls(manifest, template) {
  if (!template) return null;
  const at = (name) => template.replace('{name}', name).replace(/\/+$/, '');
  return {
    api: at('api'),
    admin: at('cms'),
    media: at('media'),
    sites: Object.fromEntries((manifest.tenants ?? []).filter((t) => t.site_id).map((t) => [t.service, at(t.site_id)])),
  };
}

/**
 * The ngrok agent configuration for the public URLs (the account's own config holds the token). Sites, API and
 * Admin are endpoints; media is a tunnel with `host_header: rewrite`, because Azurite reads the storage account
 * from the Host header and answers 404 for any other host.
 */
export function ngrokConfig(manifest, pub) {
  const rows = [
    ['api', pub.api, PORTS.api],
    ['cms', pub.admin, PORTS.admin],
    ...(manifest.tenants ?? []).filter((t) => pub.sites[t.service]).map((t) => [t.site_id, pub.sites[t.service], t.local_port]),
  ];
  const lines = ['# Written by pnpm showcase:local --public; regenerated on every run.', 'version: "3"', 'endpoints:'];
  for (const [name, url, port] of rows) lines.push(`  - name: loomwork-${name}`, `    url: ${url}`, '    upstream:', `      url: ${port}`);
  lines.push('tunnels:', '  loomwork-media:', '    proto: http', `    addr: ${PORTS.azurite}`, `    domain: ${new URL(pub.media).host}`, '    host_header: rewrite');
  return `${lines.join('\n')}\n`;
}

/** The endpoint and tunnel names in ngrokConfig, for `ngrok start <names…>`. */
export const ngrokNames = (manifest, pub) => {
  const names = [...ngrokConfig(manifest, pub).matchAll(/name: (\S+)|^  (loomwork-[a-z]+):$/gm)].map((m) => m[1] ?? m[2]);
  return [...names.slice(0, 2), 'loomwork-media', ...names.slice(2).filter((n) => n !== 'loomwork-media')];
};

/**
 * Host names the API may call on the compose network (revalidation webhooks go to
 * `http://<service>:<port>/api/revalidate`). Passed as OUTBOUND_ALLOWED_HOSTS so production-mode
 * private-address refusal still lets those deliveries through.
 */
export function outboundHostsFor(manifest) {
  return (manifest.tenants ?? []).map((t) => t.service).filter(Boolean).join(',');
}

/** Environment for `docker compose` (the root docker-compose.yml) on the showcase ports. */
export function stackEnv(secrets, opts = {}) {
  return {
    COMPOSE_PROJECT_NAME: PROJECT,
    LOOMWORK_TAG: 'showcase',
    // Loopback by default (root compose BIND_ADDRESS); the secrets below are generated, not the
    // compose file's built-in defaults, so the insecure-default opt-in stays off.
    BIND_ADDRESS: opts.bindAddress ?? '127.0.0.1',
    ALLOW_INSECURE_DEFAULT_SECRETS: 'false',
    ADMIN_SIGNUP: 'invite',
    API_PORT: String(PORTS.api),
    ADMIN_PORT: String(PORTS.admin),
    CONTENT_DB_PORT: String(PORTS.contentDb),
    ADMIN_DB_PORT: String(PORTS.adminDb),
    REDIS_PORT: String(PORTS.redis),
    AZURITE_BLOB_PORT: String(PORTS.azurite),
    COMMERCE_TEST_ONLY: 'true',
    LOOMWORK_ADMIN_EMAIL: ADMIN_EMAIL,
    LOOMWORK_DEMO_TENANT: 'false',
    ...(opts.outboundAllowedHosts !== undefined && { OUTBOUND_ALLOWED_HOSTS: opts.outboundAllowedHosts }),
    ...Object.fromEntries(SECRET_NAMES.filter((n) => n !== 'SHOWCASE_VISITOR_PASSWORD').map((n) => [n, secrets[n]])),
    ...(opts.siteOrigins && {
      CORS_ORIGINS: [`http://localhost:${PORTS.admin}`, ...opts.siteOrigins, ...(opts.public ? [opts.public.admin, ...Object.values(opts.public.sites)] : [])].join(','),
    }),
    // Remote preview: media links and the Admin's own origin (sign-in, emails) use the public URLs
    ...(opts.public && { AZURE_STORAGE_PUBLIC_URL: `${opts.public.media}/devstoreaccount1/media`, ADMIN_PUBLIC_URL: opts.public.admin }),
  };
}

/** Which manifest tenants get a site container: a built package and a Dockerfile for its starter. */
export function plannedSites(manifest, { hasPackage, hasFile }) {
  const sites = [];
  const skipped = [];
  for (const t of manifest.tenants) {
    const dockerfile = STARTER_DOCKERFILE[t.starter];
    if (!hasPackage(t.set)) skipped.push({ tenant: t, reason: `no sample package samples/dist/${t.set}.loomwork.json (pnpm samples:build ${t.set})` });
    else if (!dockerfile || !hasFile(dockerfile)) skipped.push({ tenant: t, reason: `no Dockerfile for the ${t.starter} starter (${dockerfile ?? 'unknown starter'})` });
    else sites.push({ tenant: t, dockerfile });
  }
  return { sites, skipped };
}

/**
 * Links between the sites, locally: `origins` (LOOMWORK_LINK_ORIGINS, read by www) maps each public host to its local
 * port; `demos` (LOOMWORK_DEMO_LINKS, the starters' "More demos") lists the demos at their local ports.
 */
export function localLinks(manifest, pub = null) {
  const tenants = manifest.tenants ?? [];
  const url = (t) => pub?.sites[t.service] ?? `http://localhost:${t.local_port}`;
  return {
    origins: tenants.filter((t) => t.host && t.local_port).map((t) => `${t.host}=${url(t)}`).join(','),
    demos: tenants.filter((t) => t.demo && t.local_port).map((t) => `${t.name}|${url(t)}`).join(','),
  };
}

/** Per-site variables: provisioning's block plus the local review settings. */
export function siteEnv(tenant, block, opts = {}) {
  const port = String(tenant.local_port);
  return {
    ...block,
    PORT: port,
    HOST: '0.0.0.0',
    HOSTNAME: '0.0.0.0',
    NITRO_PORT: port,
    ASPNETCORE_URLS: `http://0.0.0.0:${port}`,
    NODE_ENV: 'production',
    LOOMWORK_MEDIA_ORIGINS: `http://localhost:${PORTS.azurite}`,
    COMMERCE_TEST_ONLY: 'true',
    // The site's id ("coffee"): "More demos" leaves out this site although SITE_URL is localhost
    ...(tenant.site_id && { LOOMWORK_SITE_ID: tenant.site_id }),
    ...(tenant.demo && { LOOMWORK_DEMO: 'true' }),
    ...(opts.turnstile && {
      TURNSTILE_SITE_KEY: TURNSTILE_TEST.siteKey,
      PUBLIC_TURNSTILE_SITE_KEY: TURNSTILE_TEST.siteKey,
      NUXT_PUBLIC_TURNSTILE_SITE_KEY: TURNSTILE_TEST.siteKey,
    }),
    ...(opts.posthogKey && { POSTHOG_KEY: opts.posthogKey }),
    ...(opts.links?.origins && { LOOMWORK_LINK_ORIGINS: opts.links.origins }),
    ...(opts.links?.demos && { LOOMWORK_DEMO_LINKS: opts.links.demos }),
    ...(opts.public && {
      ...(opts.public.sites[tenant.service] && { SITE_URL: opts.public.sites[tenant.service] }),
      LOOMWORK_MEDIA_ORIGINS: `http://localhost:${PORTS.azurite},${opts.public.media}`,
      LOOMWORK_ADMIN_URL: opts.public.admin,
    }),
  };
}

/** Starters whose image optimiser fetches media on the server. */
const IMAGE_OPTIMISING = new Set(['starters/nextjs/Dockerfile', 'starters/astro/Dockerfile']);

const q = (s) => JSON.stringify(String(s));

/**
 * The compose override (paths are relative to the repository root, the project directory):
 * Admin gallery from samples/dist, API settings, and one service per site. */
export function composeOverride(sites, opts = {}) {
  const lines = [
    '# Written by pnpm showcase:local; regenerated on every run.',
    'services:',
    '  api:',
    '    environment:',
    '      MCP_ENABLED: "true"',
    ...(opts.turnstile ? [`      TURNSTILE_SECRET_KEY: ${q(TURNSTILE_TEST.secretKey)}`] : []),
    ...(opts.outboundAllowedHosts
      ? [`      OUTBOUND_ALLOWED_HOSTS: ${q(opts.outboundAllowedHosts)}`]
      : []),
    '  admin:',
    '    environment:',
    '      SAMPLES_DIR: /samples',
    '    volumes:',
    '      - ./samples/dist:/samples:ro',
  ];
  for (const { tenant, dockerfile } of sites) {
    lines.push(
      `  ${tenant.service}:`,
      '    build:',
      '      context: .',
      `      dockerfile: ${dockerfile}`,
      '      args:',
      // Build containers can't reach the compose network. The website renders on request, so it gets no CMS
      // address at build time (it would otherwise check that the CMS is reachable and fail)
      ...(dockerfile === 'website/Dockerfile' ? [] : ['        LOOMWORK_API_URL: "http://api:3800"']),
      `        LOOMWORK_MEDIA_ORIGINS: ${q(`http://localhost:${PORTS.azurite}${opts.public ? `,${opts.public.media}` : ''}`)}`,
      `        SITE_URL: ${q(opts.public?.sites[tenant.service] ?? `http://localhost:${tenant.local_port}`)}`,
      // Media lives on the host's localhost, which the Next.js and Astro image optimisers inside the container can't
      // reach (the website renders CMS images as plain <img> tags)
      ...(IMAGE_OPTIMISING.has(dockerfile) ? ['        LOOMWORK_IMAGES_UNOPTIMIZED: "true"'] : []),
      ...(tenant.demo ? ['        LOOMWORK_DEMO: "true"'] : []),
      `    image: ${q(`loomwork-showcase-${tenant.service}:local`)}`,
      '    restart: unless-stopped',
      `    env_file: [${q(`.showcase/sites/${tenant.service}.env`)}]`,
      // Same BIND_ADDRESS as the root compose file (default 127.0.0.1): sites stay on this machine only
      `    ports: [${q('${BIND_ADDRESS:-127.0.0.1}:' + tenant.local_port + ':' + tenant.local_port)}]`,
      '    depends_on:',
      '      api:',
      '        condition: service_healthy'
    );
  }
  return `${lines.join('\n')}\n`;
}

/** The summary printed at the end: URLs and the visitor's email, never a secret. */
export function summary(manifest, { sites, skipped }) {
  const rows = [
    ['API', `http://localhost:${PORTS.api}`],
    ['Admin UI', `http://localhost:${PORTS.admin}`],
    ...sites.map(({ tenant }) => [`${tenant.name} (${tenant.host})`, `http://localhost:${tenant.local_port}`]),
  ];
  const width = Math.max(...rows.map(([a]) => a.length));
  const out = ['', 'Loomwork showcase (local review)', ''];
  for (const [a, b] of rows) out.push(`  ${a.padEnd(width)}  ${b}`);
  for (const { tenant, reason } of skipped) out.push(`  ${`${tenant.name} (${tenant.host})`.padEnd(width)}  skipped: ${reason}`);
  out.push(
    '',
    `  Super admin:  ${ADMIN_EMAIL} (password: LOOMWORK_ADMIN_PASSWORD in .showcase/local-stack.env)`,
    `  Demo visitor: ${manifest.visitor.email} (password: SHOWCASE_VISITOR_PASSWORD in .showcase/local-stack.env)`,
    '',
    '  Smoke checks: pnpm showcase:check --local',
    '  Stop:         pnpm showcase:local down   (add --volumes to delete its data)',
    ''
  );
  return out.join('\n');
}

function writeSecretFile(file, text) {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, text, { mode: 0o600 });
  chmodSync(file, 0o600);
}

const envText = (vars, header) => `${header ? `# ${header}\n` : ''}${Object.entries(vars).map(([k, v]) => `${k}=${v}`).join('\n')}\n`;

function run(cmd, args, env, opts = {}) {
  const res = spawnSync(cmd, args, { cwd: ROOT, env: { ...process.env, ...env }, stdio: opts.capture ? ['ignore', 'pipe', 'inherit'] : 'inherit', encoding: 'utf8' });
  if (res.status !== 0) throw new Error(`${cmd} ${args.slice(0, 3).join(' ')} … failed (exit ${res.status})`);
  return res.stdout;
}

export async function main(argv = process.argv.slice(2)) {
  const opts = parseArgs(argv);
  const dir = join(ROOT, '.showcase');
  const manifest = applyPortOverrides(JSON.parse(readFileSync(join(HERE, 'showcase.json'), 'utf8')), process.env.SHOWCASE_LOCAL_PORTS);
  const stackFile = join(dir, 'local-stack.env');
  const overrideFile = join(dir, 'compose.local.yml');
  const files = ['-f', 'docker-compose.yml', ...(existsSync(overrideFile) ? ['-f', '.showcase/compose.local.yml'] : [])];

  const secrets = ensureSecrets(existsSync(stackFile) ? parseEnv(readFileSync(stackFile, 'utf8')) : {});
  writeSecretFile(stackFile, envText(secrets, 'pnpm showcase:local: generated secrets for the LOCAL review stack only. Never commit.'));

  if (opts.command === 'down') {
    run('docker', ['compose', '-p', PROJECT, ...files, 'down', '--remove-orphans', ...(opts.volumes ? ['-v'] : [])], stackEnv(secrets));
    return;
  }

  const plan = plannedSites(manifest, {
    hasPackage: (set) => existsSync(join(ROOT, 'samples/dist', `${set}.loomwork.json`)),
    hasFile: (f) => existsSync(join(ROOT, f)),
  });
  if (!opts.sites) plan.sites.length = 0;
  if (!existsSync(join(ROOT, 'samples/dist')) || plan.sites.length + plan.skipped.length === 0) {
    throw new Error('No sample packages: run pnpm samples:build first');
  }
  const busy = await busyPorts([...Object.values(PORTS), ...plan.sites.map(({ tenant }) => tenant.local_port)], ownedPorts());
  if (busy.length) {
    throw new Error(`Port(s) ${busy.join(', ')} are in use by something else. Free them, or move sites with SHOWCASE_LOCAL_PORTS="coffee=4508".`);
  }
  // The manifest as used locally (ports may be moved): read by provisioning and showcase:check --local
  writeSecretFile(join(dir, 'showcase.local.json'), `${JSON.stringify(manifest, null, 2)}\n`);
  const pub = publicUrls(manifest, opts.public);
  if (pub) writeSecretFile(join(dir, 'ngrok.yml'), ngrokConfig(manifest, pub));
  const outboundAllowedHosts = outboundHostsFor(manifest);
  const env = stackEnv(secrets, {
    siteOrigins: plan.sites.map(({ tenant }) => `http://localhost:${tenant.local_port}`),
    public: pub,
    outboundAllowedHosts,
  });

  // 1. The CMS (API, worker, Admin UI) with the Admin's sample gallery reading samples/dist
  writeSecretFile(overrideFile, composeOverride([], { turnstile: opts.turnstile, public: pub, outboundAllowedHosts }));
  const core = ['compose', '-p', PROJECT, '-f', 'docker-compose.yml', '-f', '.showcase/compose.local.yml'];
  console.log(`Starting the CMS (API :${PORTS.api}, Admin :${PORTS.admin}) …`);
  run('docker', [...core, 'up', '-d', ...(opts.build ? ['--build'] : []), '--wait', '--wait-timeout', '600', 'api', 'worker', 'admin'], env);
  run('docker', [...core, 'up', '--no-deps', 'bootstrap'], env, { capture: true }); // output holds a password: not shown

  // 2. Provisioning inside the compose network (no database ports needed from here)
  console.log('Provisioning the showcase tenants …');
  run(
    'docker',
    [
      ...core, 'run', '--rm', '--no-deps',
      '-v', `${join(ROOT, 'samples')}:/repo/samples:ro`,
      '-v', `${join(ROOT, 'scripts/showcase')}:/repo/scripts/showcase:ro`,
      '-v', `${dir}:/repo/.showcase`,
      '-e', 'SHOWCASE_REPO=/repo',
      '-e', 'SHOWCASE_MANIFEST=/repo/.showcase/showcase.local.json',
      '-e', 'SHOWCASE_VISITOR_PASSWORD',
      '-e', 'SHOWCASE_SITE_API_URL=http://api:3800',
      '-e', 'CMS_API_URL=http://api:3800',
      'bootstrap', 'node_modules/.bin/tsx', 'scripts/showcase.ts', 'provision', '--local', ...(opts.reimport ? ['--reimport'] : []),
    ],
    { ...env, SHOWCASE_VISITOR_PASSWORD: secrets.SHOWCASE_VISITOR_PASSWORD }
  );

  // 3. Site containers, each with its tenant's key
  const blocks = existsSync(join(dir, 'local.env')) ? parseServiceBlocks(readFileSync(join(dir, 'local.env'), 'utf8')) : {};
  const ready = plan.sites.filter(({ tenant }) => {
    if (blocks[tenant.service]) return true;
    plan.skipped.push({ tenant, reason: 'not provisioned (see the provisioning output)' });
    return false;
  });
  for (const { tenant } of ready) {
    writeSecretFile(join(dir, 'sites', `${tenant.service}.env`), envText(siteEnv(tenant, blocks[tenant.service], { turnstile: opts.turnstile, posthogKey: process.env.POSTHOG_KEY, links: localLinks(manifest, pub), public: pub })));
  }
  // Keys for pnpm showcase:check --local: the first demo with commerce
  const probe = ready.find(({ tenant }) => tenant.demo && tenant.commerce)?.tenant;
  if (probe) {
    const text = readFileSync(join(dir, 'local.env'), 'utf8').replace(/\n# \[service\] showcase-check\n[\s\S]*$/, '\n');
    const key = blocks[probe.service].LOOMWORK_READ_TOKEN;
    writeSecretFile(join(dir, 'local.env'), `${text.trimEnd()}\n\n# [service] showcase-check\nSHOWCASE_CHECK_FORM_KEY=${key}\nSHOWCASE_CHECK_COMMERCE_KEY=${key}\n${opts.turnstile ? 'SHOWCASE_CHECK_TURNSTILE_TOKEN=XXXX.DUMMY.TOKEN.XXXX\n' : ''}`);
  }
  writeSecretFile(overrideFile, composeOverride(ready, { turnstile: opts.turnstile, public: pub, outboundAllowedHosts }));
  if (ready.length) {
    console.log(`Building and starting ${ready.length} site(s) …`);
    run('docker', [...core, 'up', '-d', ...(opts.build ? ['--build'] : []), ...ready.map(({ tenant }) => tenant.service)], env);
  }

  // For showcase:check --local: sites this run did not start are reported as skipped, not failed
  const checked = { ...manifest, local: { ...manifest.local, not_running: plan.skipped.map(({ tenant }) => tenant.service) } };
  writeSecretFile(join(dir, 'showcase.local.json'), `${JSON.stringify(checked, null, 2)}\n`);

  console.log(summary(manifest, { sites: ready, skipped: plan.skipped }));
  if (pub) {
    console.log('Remote preview: start the tunnels with');
    console.log('  ngrok start --config "$(ngrok config check | grep -o \'/.*ngrok.yml\')" --config .showcase/ngrok.yml \\');
    console.log(`    ${ngrokNames(manifest, pub).join(' ')}`);
    console.log(['', `  Admin UI  ${pub.admin}`, `  API       ${pub.api}/docs`, ...ready.map(({ tenant }) => `  ${tenant.name.padEnd(20)} ${pub.sites[tenant.service]}`)].join('\n'));
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  main().catch((error) => {
    console.error(`showcase:local failed: ${error instanceof Error ? error.message : error}`);
    process.exit(1);
  });
}
