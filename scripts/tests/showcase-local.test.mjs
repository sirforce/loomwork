import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  PROJECT, PORTS, TURNSTILE_TEST, parseArgs, localLinks, publicUrls, ngrokConfig, ngrokNames, ensureSecrets, stackEnv, outboundHostsFor, plannedSites, siteEnv, composeOverride, summary, parseServiceBlocks,
} from '../showcase/local.mjs';

const manifest = JSON.parse(readFileSync(new URL('../showcase/showcase.json', import.meta.url), 'utf8'));
const five = new Set(['ember-and-oak', 'wayfarer-journal', 'harbor-table', 'relay', 'northlight-studio']);
const plan = () => plannedSites(manifest, { hasPackage: (s) => five.has(s), hasFile: (f) => f.startsWith('starters/') });

test('uses its own project and ports, away from the demo and dev stacks', () => {
  assert.equal(PROJECT, 'loomwork-showcase');
  const env = stackEnv(ensureSecrets({}));
  assert.equal(env.COMPOSE_PROJECT_NAME, 'loomwork-showcase');
  assert.equal(env.LOOMWORK_TAG, 'showcase');
  const ports = [env.API_PORT, env.ADMIN_PORT, env.CONTENT_DB_PORT, env.ADMIN_DB_PORT, env.REDIS_PORT, env.AZURITE_BLOB_PORT].map(Number);
  assert.deepEqual(ports, [3970, 3971, 3972, 3973, 3974, 10170]);
  for (const busy of [3800, 3801, 3960, 3961, 10160, 10000, 5480, 5481]) assert.ok(!ports.includes(busy));
  assert.equal(env.COMMERCE_TEST_ONLY, 'true');
  assert.equal(env.LOOMWORK_DEMO_TENANT, 'false');
  assert.equal(env.SHOWCASE_VISITOR_PASSWORD, undefined);
  // Generated secrets, not the compose defaults: the insecure-default opt-in stays off
  assert.equal(env.ALLOW_INSECURE_DEFAULT_SECRETS, 'false');
  assert.equal(env.ADMIN_SIGNUP, 'invite');
  assert.equal(env.BIND_ADDRESS, '127.0.0.1');
});

test('outbound allow list is the showcase site service names (private-network webhooks)', () => {
  const hosts = outboundHostsFor(manifest);
  assert.match(hosts, /site-coffee/);
  assert.match(hosts, /website/);
  assert.equal(hosts.split(',').length, manifest.tenants.length);
  const env = stackEnv(ensureSecrets({}), { outboundAllowedHosts: hosts });
  assert.equal(env.OUTBOUND_ALLOWED_HOSTS, hosts);
});

test('generates secrets once and keeps them', () => {
  let n = 0;
  const first = ensureSecrets({}, () => `s${++n}`);
  assert.equal(Object.keys(first).length, 7);
  assert.deepEqual(ensureSecrets(first, () => 'other'), first);
});

test('plans a site per manifest tenant with a package and a Dockerfile, and says why others are skipped', () => {
  const { sites, skipped } = plan();
  assert.deepEqual(sites.map((s) => s.tenant.service), ['site-coffee', 'site-travel', 'site-restaurant', 'site-saas', 'site-agency']);
  assert.deepEqual(sites.map((s) => s.tenant.local_port), [4501, 4502, 4503, 4504, 4505]);
  assert.deepEqual(skipped.map((s) => s.tenant.slug), ['loomwork', 'halcyon-hart', 'volta']);
  assert.match(skipped[1].reason, /halcyon-hart\.loomwork\.json/);
  const all = plannedSites(manifest, { hasPackage: () => true, hasFile: (f) => f !== 'website/Dockerfile' });
  assert.deepEqual(all.skipped.map((s) => [s.tenant.slug, /website\/Dockerfile/.test(s.reason)]), [['loomwork', true]]);
});

test('site variables: the tenant key, its port, demo mode, Turnstile test key, no PostHog by default', () => {
  const coffee = manifest.tenants.find((t) => t.slug === 'ember-and-oak');
  const env = siteEnv(coffee, { LOOMWORK_READ_TOKEN: 'cms_read_x', LOOMWORK_API_URL: 'http://api:3800' }, { turnstile: true });
  assert.equal(env.LOOMWORK_READ_TOKEN, 'cms_read_x');
  assert.equal(env.PORT, '4501');
  assert.equal(env.LOOMWORK_DEMO, 'true');
  assert.equal(env.LOOMWORK_SITE_ID, coffee.site_id);
  assert.ok(coffee.site_id);
  assert.equal(env.COMMERCE_TEST_ONLY, 'true');
  assert.equal(env.TURNSTILE_SITE_KEY, TURNSTILE_TEST.siteKey);
  assert.equal(env.POSTHOG_KEY, undefined);
  assert.equal(env.RESEND_API_KEY, undefined);
  assert.equal(siteEnv(coffee, {}, { turnstile: false }).TURNSTILE_SITE_KEY, undefined);
  assert.equal(siteEnv(coffee, {}, { posthogKey: 'phc_x' }).POSTHOG_KEY, 'phc_x');
});

test('local links: www sends demo links to local ports; demos list the other demos locally', () => {
  const coffee = manifest.tenants.find((t) => t.slug === 'ember-and-oak');
  const dj = manifest.tenants.find((t) => t.site_id === 'dj');
  const links = localLinks(manifest);
  assert.match(links.origins, new RegExp(`(^|,)${coffee.host.replace(/\./g, '\\.')}=http://localhost:${coffee.local_port}(,|$)`));
  assert.match(links.demos, new RegExp(`(^|,)[^|,]+\\|http://localhost:${dj.local_port}(,|$)`));
  assert.ok(!links.demos.includes(`localhost:${manifest.tenants.find((t) => t.site_id === 'www').local_port}`), 'www is not a demo');
  const env = siteEnv(coffee, {}, { links });
  assert.equal(env.LOOMWORK_LINK_ORIGINS, links.origins);
  assert.equal(env.LOOMWORK_DEMO_LINKS, links.demos);
});

test('compose override: gallery from samples/dist, Turnstile test secret, one service per site', () => {
  const yml = composeOverride(plan().sites, { turnstile: true });
  assert.match(yml, /SAMPLES_DIR: \/samples/);
  assert.match(yml, /- \.\/samples\/dist:\/samples:ro/);
  assert.match(yml, new RegExp(`TURNSTILE_SECRET_KEY: "${TURNSTILE_TEST.secretKey}"`));
  assert.match(yml, /  site-coffee:\n    build:\n      context: \.\n      dockerfile: starters\/nextjs\/Dockerfile/);
  assert.match(yml, /env_file: \["\.showcase\/sites\/site-agency\.env"\]/);
  assert.match(yml, /ports: \["\$\{BIND_ADDRESS:-127\.0\.0\.1\}:4505:4505"\]/);
  assert.doesNotMatch(composeOverride([], { turnstile: false }), /TURNSTILE/);
  const withHosts = composeOverride([], { turnstile: false, outboundAllowedHosts: 'site-coffee,website' });
  assert.match(withHosts, /OUTBOUND_ALLOWED_HOSTS: "site-coffee,website"/);
});

test('summary lists URLs and the visitor email, never a secret', () => {
  const secrets = ensureSecrets({});
  const text = summary(manifest, plan());
  assert.match(text, /http:\/\/localhost:3971/);
  assert.match(text, /Ember & Oak \(coffee\.loomwork\.link\)\s+http:\/\/localhost:4501/);
  assert.match(text, /demo@loomwork\.link/);
  assert.match(text, /Volta .* skipped/);
  for (const v of Object.values(secrets)) assert.ok(!text.includes(v));
});

test('reads provisioning blocks and arguments', () => {
  assert.deepEqual(parseServiceBlocks('# x\n# [service] site-coffee\nA=1\nB=a=b\n\n# [service] website\nC=2\n'), { 'site-coffee': { A: '1', B: 'a=b' }, website: { C: '2' } });
  assert.deepEqual(parseArgs(['down', '--volumes']), { command: 'down', volumes: true, turnstile: true, sites: true, build: true, reimport: false, public: null });
  assert.equal(parseArgs(['--reimport']).reimport, true);
  assert.throws(() => parseArgs(['--bogus']));
  assert.equal(PORTS.azurite, 10170);
});

test('moves sites to free ports and refuses clashes', async () => {
  const { applyPortOverrides, busyPorts } = await import('../showcase/local.mjs');
  const moved = applyPortOverrides(manifest, 'coffee=4508, halcyon-hart=4509');
  assert.equal(moved.tenants.find((t) => t.slug === 'ember-and-oak').local_port, 4508);
  assert.equal(moved.tenants.find((t) => t.slug === 'halcyon-hart').local_port, 4509);
  assert.equal(manifest.tenants.find((t) => t.slug === 'ember-and-oak').local_port, 4501); // original untouched
  assert.throws(() => applyPortOverrides(manifest, 'coffee=4502'), /share a port/);
  assert.throws(() => applyPortOverrides(manifest, 'nope=4508'), /bad entry/);
  assert.deepEqual(await busyPorts([1, 2, 3], new Set([2]), async (p) => p !== 1 && p !== 2), [1]);
});

test('the website is built without a CMS address (it renders on request, and build containers cannot reach the API)', () => {
  const sites = [
    { tenant: { service: 'website', local_port: 4508, demo: false }, dockerfile: 'website/Dockerfile' },
    { tenant: { service: 'site-coffee', local_port: 4509, demo: true }, dockerfile: 'starters/nextjs/Dockerfile' },
    { tenant: { service: 'site-travel', local_port: 4502, demo: true }, dockerfile: 'starters/astro/Dockerfile' },
    { tenant: { service: 'site-saas', local_port: 4504, demo: true }, dockerfile: 'starters/sveltekit/Dockerfile' },
  ];
  const yaml = composeOverride(sites);
  const block = (name) => yaml.slice(yaml.indexOf(`  ${name}:`), yaml.indexOf('restart:', yaml.indexOf(`  ${name}:`)));
  assert.doesNotMatch(block('website'), /LOOMWORK_API_URL/);
  assert.match(block('site-coffee'), /LOOMWORK_API_URL: "http:\/\/api:3800"/);
  // The Next.js optimiser can't reach media on the host's localhost from inside the container
  assert.match(block('site-coffee'), /LOOMWORK_IMAGES_UNOPTIMIZED: "true"/);
  // nor can Astro's image endpoint
  assert.match(block('site-travel'), /LOOMWORK_IMAGES_UNOPTIMIZED: "true"/);
  assert.doesNotMatch(block('site-saas'), /LOOMWORK_IMAGES_UNOPTIMIZED/);
  assert.doesNotMatch(block('website'), /LOOMWORK_IMAGES_UNOPTIMIZED/);
});

test('public mode (--public=<template>): one URL per site plus api, admin and media', () => {
  assert.equal(parseArgs(['--public=https://loomwork-{name}.ngrok.app']).public, 'https://loomwork-{name}.ngrok.app');
  assert.throws(() => parseArgs(['--public=https://fixed.example']), /\{name\}/);
  const pub = publicUrls(manifest, 'https://loomwork-{name}.ngrok.app');
  assert.equal(pub.api, 'https://loomwork-api.ngrok.app');
  assert.equal(pub.admin, 'https://loomwork-cms.ngrok.app');
  assert.equal(pub.media, 'https://loomwork-media.ngrok.app');
  const coffee = manifest.tenants.find((t) => t.slug === 'ember-and-oak');
  assert.equal(pub.sites[coffee.service], `https://loomwork-${coffee.site_id}.ngrok.app`);
  assert.equal(publicUrls(manifest, null), null);
});

test('public mode: media, admin origin, CORS, site URLs and links use the public URLs', () => {
  const pub = publicUrls(manifest, 'https://loomwork-{name}.ngrok.app');
  const env = stackEnv({ BETTER_AUTH_SECRET: 'x' }, { siteOrigins: ['http://localhost:4501'], public: pub });
  assert.equal(env.AZURE_STORAGE_PUBLIC_URL, 'https://loomwork-media.ngrok.app/devstoreaccount1/media');
  assert.equal(env.ADMIN_PUBLIC_URL, pub.admin);
  for (const o of [pub.admin, ...Object.values(pub.sites)]) assert.ok(env.CORS_ORIGINS.split(',').includes(o), o);
  assert.equal(stackEnv({}, {}).AZURE_STORAGE_PUBLIC_URL, undefined);

  const coffee = manifest.tenants.find((t) => t.slug === 'ember-and-oak');
  const www = manifest.tenants.find((t) => t.site_id === 'www');
  const links = localLinks(manifest, pub);
  assert.ok(links.origins.split(',').includes(`${coffee.host}=${pub.sites[coffee.service]}`));
  assert.ok(links.demos.includes(`|${pub.sites[coffee.service]}`));
  const site = siteEnv(coffee, {}, { links, public: pub });
  assert.equal(site.SITE_URL, pub.sites[coffee.service]);
  assert.ok(site.LOOMWORK_MEDIA_ORIGINS.split(',').includes(pub.media));
  assert.equal(siteEnv(www, {}, { public: pub }).LOOMWORK_ADMIN_URL, pub.admin);

  const yml = composeOverride([{ tenant: coffee, dockerfile: 'starters/nextjs/Dockerfile' }], { public: pub });
  assert.match(yml, new RegExp(`SITE_URL: "${pub.sites[coffee.service]}"`));
  assert.match(yml, /LOOMWORK_MEDIA_ORIGINS: "[^"]*https:\/\/loomwork-media\.ngrok\.app/);
});

test('public mode: an ngrok config with one endpoint per public URL, on the local ports', () => {
  const pub = publicUrls(manifest, 'https://loomwork-{name}.ngrok.app');
  const coffee = manifest.tenants.find((t) => t.slug === 'ember-and-oak');
  const yml = ngrokConfig(manifest, pub);
  assert.match(yml, /^version: "3"/m);
  assert.match(yml, new RegExp(`url: https://loomwork-${coffee.site_id}\\.ngrok\\.app\\n\\s+upstream:\\n\\s+url: ${coffee.local_port}`));
  // Azurite reads the storage account from the Host header, so the media tunnel rewrites it to the local address
  assert.match(yml, new RegExp(`loomwork-media:\\n\\s+proto: http\\n\\s+addr: ${PORTS.azurite}\\n\\s+domain: loomwork-media\\.ngrok\\.app\\n\\s+host_header: rewrite`));
  assert.deepEqual(ngrokNames(manifest, pub).slice(0, 3), ['loomwork-api', 'loomwork-cms', 'loomwork-media']);
  assert.ok(!/authtoken|api_key/.test(yml), 'no credentials in the generated config');
});
