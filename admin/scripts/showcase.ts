/**
 * The loomwork.link showcase (spec 058 §1):
 *
 *   pnpm showcase:provision [--local] [--reimport | --merge] [--only <set>,<set>]
 *   pnpm showcase:reset [set] [--own-site]
 *                              A backup with the media is made in each environment first. --own-site with the
 *                              set's name also resets the installation's own site (www), which is not a demo
 *   pnpm showcase:update-media [set] [--only <file>,<file>] [--previous <dir>] [--dry-run]
 *                              Refresh the demos' media files from the sample packages (import mode update_media):
 *                              changed files get new URLs everywhere they're used; content and form entries stay.
 *                              --previous: a folder of <set>.loomwork.json built before the change; text that
 *                              changed since (alt text, captions) is replaced in place too
 *
 * Production content is imported once and then kept. --reimport replaces it with the package (everything else in
 * the environment is deleted); --merge imports the package over it (items created or updated with a new version,
 * nothing deleted, media files already there reused), e.g. to ship new www content.
 *
 * Runs against the Admin database and the CMS API, like the bootstrap:
 *   DATABASE_URL               Admin database (for Railway: the Postgres public URL of cms_admin)
 *   CMS_API_URL                CMS API base URL (https://api.loomwork.link, or http://localhost:3970 locally)
 *   PROVISIONING_SECRET        Shared with the API
 *   KEY_ENCRYPTION_SECRET      As set on the Admin service (keys are sealed with it)
 *   SHOWCASE_VISITOR_PASSWORD  The read-only visitor's password (only needed to create it)
 *   SHOWCASE_STRIPE_SECRET_KEY, SHOWCASE_STRIPE_WEBHOOK_SECRET
 *                              Optional Stripe test credentials for the commerce demos
 *   SHOWCASE_SITE_API_URL      --local: the API URL the site containers use (default http://api:3800)
 *   SHOWCASE_REPO              Repository root holding samples/ and scripts/showcase/ (default: found from the cwd)
 *   SHOWCASE_MANIFEST          Manifest file (default scripts/showcase/showcase.json)
 *   SHOWCASE_OUT               Where to write the variables (default .showcase/railway-vars.env,
 *                              or .showcase/local.env with --local), relative to the repository root
 *
 * Keys and secrets go only to that gitignored file (mode 600); they are never printed.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync, chmodSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import path from 'node:path';

for (const file of ['.env.local', '.env']) {
  if (existsSync(file)) process.loadEnvFile(file);
}

const REPO = process.env.SHOWCASE_REPO || path.resolve(process.cwd(), path.basename(process.cwd()) === 'admin' ? '..' : '.');

function parseArgs(argv: string[]) {
  const out = { command: argv[0], local: false, reimport: false, merge: false, dryRun: false, ownSite: false, only: [] as string[], previous: undefined as string | undefined, set: undefined as string | undefined };
  for (let i = 1; i < argv.length; i++) {
    const a = argv[i]!;
    if (a === '--local') out.local = true;
    else if (a === '--reimport') out.reimport = true;
    else if (a === '--merge') out.merge = true;
    else if (a === '--dry-run') out.dryRun = true;
    else if (a === '--own-site') out.ownSite = true;
    else if (a === '--previous') out.previous = argv[++i];
    else if (a === '--only') out.only = (argv[++i] ?? '').split(',').filter(Boolean);
    else if (!a.startsWith('--') && !out.set) out.set = a;
  }
  return out;
}

async function main() {
  const { command, local, reimport, merge, dryRun, ownSite, only, previous: previousDir, set } = parseArgs(process.argv.slice(2));
  if ((command !== 'provision' && command !== 'reset' && command !== 'update-media') || (reimport && merge)) {
    console.error('Usage: showcase provision [--local] [--reimport | --merge] [--only <set>,...] | showcase reset [set] | showcase update-media [set] [--only <file>,...] [--previous <dir>] [--dry-run]');
    process.exit(2);
  }
  for (const name of ['DATABASE_URL', 'PROVISIONING_SECRET', 'KEY_ENCRYPTION_SECRET']) {
    if (!process.env[name]) {
      console.error(`${name} is not set`);
      process.exit(1);
    }
  }

  const { prisma } = await import('../src/lib/db');
  const { auth } = await import('../src/lib/auth');
  const { createTenant } = await import('../src/lib/tenant');
  const { provisionEnvironment, getProxyKey, issueEnvironmentKey } = await import('../src/lib/environment-keys');
  const { open } = await import('../src/lib/secret-box');
  const { setEnvironmentRetention, setFormsNotifyTo } = await import('../src/lib/cms-provisioning');
  const { waitForApi } = await import('../src/lib/bootstrap');
  const sc = await import('../src/lib/showcase/provision');
  type Deps = import('../src/lib/showcase/provision').ProvisionDeps;
  type Report = import('../src/lib/showcase/provision').ImportReport;

  const manifestFile = process.env.SHOWCASE_MANIFEST || path.join(REPO, 'scripts/showcase/showcase.json');
  const manifest = JSON.parse(readFileSync(manifestFile, 'utf8')) as import('../src/lib/showcase/provision').ShowcaseManifest;
  const apiUrl = (process.env.CMS_API_URL || 'http://localhost:3800').replace(/\/+$/, '');
  const log = (m: string) => console.log(`[showcase] ${m}`);

  async function api(environmentId: string, method: string, route: string, body?: unknown): Promise<unknown> {
    const key = await getProxyKey(environmentId, 'WRITE');
    if (!key) throw new Error(`Environment ${environmentId} has no usable write key`);
    const res = await fetch(`${apiUrl}${route}`, {
      method,
      headers: {
        Authorization: `Bearer ${key}`,
        'X-Loomwork-Actor': 'showcase-provisioning',
        ...(body !== undefined && { 'Content-Type': 'application/json' }),
      },
      ...(body !== undefined && { body: JSON.stringify(body) }),
    });
    const text = await res.text();
    if (!res.ok) throw new Error(`${method} ${route} failed: ${res.status} ${text.slice(0, 300)}`);
    return text ? JSON.parse(text) : undefined;
  }

  const deps: Deps = {
    log,
    findSuperAdmin: () =>
      prisma.user.findFirst({ where: { isSuperAdmin: true }, orderBy: { createdAt: 'asc' }, select: { id: true, email: true } }),
    findTenant: async (slug) => {
      const t = await prisma.tenant.findUnique({ where: { slug }, select: { id: true, environments: { select: { id: true, type: true } } } });
      return t ? { id: t.id, environments: t.environments.map((e) => ({ id: e.id, type: e.type })) } : null;
    },
    createTenant: async (name, slug, ownerId) => {
      const t = await createTenant(name, slug, ownerId, 'loomwork.link showcase');
      return { id: t.id, environments: t.environments.map((e) => ({ id: e.id, type: e.type })) };
    },
    setBranding: async (tenantId, brand) => {
      const tenant = await prisma.tenant.findUniqueOrThrow({ where: { id: tenantId }, select: { branding: true } });
      const current = (tenant.branding ?? {}) as Record<string, unknown>;
      await prisma.tenant.update({
        where: { id: tenantId },
        data: { branding: { ...current, colors: { primary: brand.primary, primaryForeground: '#ffffff', accent: brand.accent, accentForeground: '#ffffff' } } },
      });
    },
    provisionEnvironment,
    loadPackage: async (s) => {
      const file = path.join(REPO, 'samples/dist', `${s}.loomwork.json`);
      return existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : null;
    },
    loadBrand: async (s) => {
      const file = path.join(REPO, 'samples', s, 'content/brand.json');
      if (!existsSync(file)) return null;
      const colors = (JSON.parse(readFileSync(file, 'utf8')) as { colors?: { primary?: string; accent?: string } }).colors;
      return colors ? { primary: colors.primary, accent: colors.accent } : null;
    },
    cms: {
      // Imported samples always bring page types; a fresh environment has none
      hasContent: async (env) => {
        const body = (await api(env, 'GET', '/v2/admin/page-types')) as { data?: unknown[]; meta?: { count?: number } };
        return (body.meta?.count ?? body.data?.length ?? 0) > 0;
      },
      importPackage: async (env, pkg, o) =>
        ((await api(env, 'POST', '/v2/admin/import/', { mode: o.mode, dry_run: o.dryRun, ...(o.replaceText && { replace_text: o.replaceText }), package: pkg })) as { data: Report }).data,
      getSite: async (env) => ((await api(env, 'GET', '/v2/admin/seo/site/')) as { data?: Record<string, unknown> }).data ?? {},
      putSite: async (env, site) => void (await api(env, 'PUT', '/v2/admin/seo/site/', site)),
      listWebhooks: async (env) => ((await api(env, 'GET', '/v2/admin/webhooks')) as { data?: Array<{ id: string; url: string }> }).data ?? [],
      createWebhook: async (env, w) => void (await api(env, 'POST', '/v2/admin/webhooks', w)),
      updateWebhook: async (env, id, w) => void (await api(env, 'PATCH', `/v2/admin/webhooks/${encodeURIComponent(id)}`, w)),
      configureStripe: async (env, credentials) =>
        void (await api(env, 'PATCH', '/v2/admin/commerce/providers/stripe/', { enabled: true, mode: 'test', credentials })),
      createBackup: async (env, label) => api(env, 'POST', '/v2/admin/backups/', { label, include_media: true }),
      listMedia: async (env) => {
        const out: Array<{ filename: string; size: number; url: string }> = [];
        for (let page = 1; page <= 100; page++) {
          const body = (await api(env, 'GET', `/v2/media/?page=${page}&page_size=100`)) as {
            data?: Array<{ filename: string; size: number; url: string }>;
            meta?: { next_page?: number | null };
          };
          out.push(...(body.data ?? []).map((m) => ({ filename: m.filename, size: m.size, url: m.url })));
          if (!body.meta?.next_page) break;
        }
        return out;
      },
    },
    internal: { setRetention: setEnvironmentRetention, setFormsNotifyTo },
    ensureSiteKey: async (environmentId, name) => {
      const existing = await prisma.apiKey.findFirst({
        where: { environmentId, name, type: 'READ', status: 'ACTIVE', keyEncrypted: { not: null } },
        select: { keyEncrypted: true },
      });
      if (existing?.keyEncrypted) return open(existing.keyEncrypted);
      return (await issueEnvironmentKey({ environmentId, type: 'READ', name })).key;
    },
    ensureVisitor: async ({ email, name, password }) => {
      let user = await prisma.user.findUnique({ where: { email }, select: { id: true } });
      const created = !user;
      if (!user) {
        if (!password || password.length < 12) {
          throw new Error(`Set ${manifest.visitor.password_env} (12+ characters) to create the visitor ${email}`);
        }
        const signupHeaders = new Headers();
        const provisioningSecret = process.env.PROVISIONING_SECRET?.trim();
        if (provisioningSecret) {
          const { BOOTSTRAP_SIGNUP_HEADER } = await import('../src/lib/signup-mode');
          signupHeaders.set(BOOTSTRAP_SIGNUP_HEADER, provisioningSecret);
        }
        const signed = await auth.api.signUpEmail({ body: { email, password, name }, headers: signupHeaders });
        user = { id: signed.user.id };
      }
      await prisma.user.update({ where: { id: user.id }, data: { isDemoVisitor: true, emailVerified: true, isSuperAdmin: false } });
      return { id: user.id, created };
    },
    setVisitorMemberships: async (userId, viewerOn, removeFrom) => {
      for (const tenantId of viewerOn) {
        const m = await prisma.tenantMember.upsert({
          where: { userId_tenantId: { userId, tenantId } },
          create: { userId, tenantId, role: 'VIEWER' },
          update: { role: 'VIEWER' },
        });
        await prisma.environmentAccess.deleteMany({ where: { memberId: m.id } });
      }
      if (removeFrom.length) await prisma.tenantMember.deleteMany({ where: { userId, tenantId: { in: removeFrom } } });
    },
    generateSecret: () => randomBytes(32).toString('hex'),
  };

  try {
    log(`Waiting for the CMS API at ${apiUrl} ...`);
    await waitForApi(apiUrl);

    if (command === 'reset') {
      await sc.runShowcaseReset(manifest, deps, set, { ownSite });
      return;
    }
    if (command === 'update-media') {
      const loadPrevious = previousDir
        ? async (s: string) => {
            const file = path.resolve(previousDir, `${s}.loomwork.json`);
            return existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : null;
          }
        : undefined;
      await sc.runShowcaseUpdateMedia(manifest, deps, { set, only, dryRun, loadPrevious });
      return;
    }

    const out = path.resolve(REPO, process.env.SHOWCASE_OUT || (local ? '.showcase/local.env' : '.showcase/railway-vars.env'));
    const previous = existsSync(out) ? sc.parseVarsFile(readFileSync(out, 'utf8')) : {};
    const target = local
      ? sc.localTarget(manifest, { apiUrl: process.env.SHOWCASE_SITE_API_URL || 'http://api:3800' })
      : sc.productionTarget(manifest);
    const stripe =
      process.env.SHOWCASE_STRIPE_SECRET_KEY && process.env.SHOWCASE_STRIPE_WEBHOOK_SECRET
        ? { secret_key: process.env.SHOWCASE_STRIPE_SECRET_KEY, webhook_secret: process.env.SHOWCASE_STRIPE_WEBHOOK_SECRET }
        : undefined;

    const result = await sc.runShowcaseProvision(manifest, target, deps, {
      reimport,
      merge,
      only,
      visitorPassword: process.env[manifest.visitor.password_env],
      previous,
      stripe,
    });

    mkdirSync(path.dirname(out), { recursive: true });
    const note = local ? 'Local review stack (pnpm showcase:local)' : 'Production (Railway)';
    writeFileSync(out, sc.formatVarsFile({ ...previous, ...result.services }, note), { mode: 0o600 });
    chmodSync(out, 0o600);

    console.log('');
    for (const t of result.tenants) {
      console.log(`  ${t.status === 'provisioned' ? 'ok  ' : 'skip'}  ${t.service.padEnd(16)} ${t.slug}${t.imported ? ' (content imported)' : ''}`);
    }
    console.log('');
    console.log(`Variables for ${Object.keys(result.services).length} service(s) written to ${path.relative(REPO, out)} (secret; not printed).`);
    if (result.visitor) console.log(`Read-only visitor: ${result.visitor.email}${result.visitor.created ? ' (created)' : ''}`);
    for (const n of result.notes) console.log(`Note: ${n}`);
  } finally {
    await prisma.$disconnect();
  }
}

main()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error('[showcase] failed:', error instanceof Error ? error.message : error);
    process.exit(1);
  });
