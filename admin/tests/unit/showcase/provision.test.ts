import { describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import {
  runShowcaseProvision,
  runShowcaseReset,
  runShowcaseUpdateMedia,
  productionTarget,
  formatVarsFile,
  parseVarsFile,
  REVALIDATE_EVENTS,
  reuseExistingMedia,
  type ProvisionDeps,
  type ShowcaseManifest,
  type ProvisionTenant,
} from '@/lib/showcase/provision';

const manifest = JSON.parse(
  readFileSync(path.resolve(__dirname, '../../../../scripts/showcase/showcase.json'), 'utf8')
) as ShowcaseManifest;

/** A stateful fake of the Admin database and the CMS API. */
function world(opts: { packages?: string[] } = {}) {
  const packages = new Set(opts.packages ?? ['ember-and-oak', 'wayfarer-journal', 'harbor-table', 'relay', 'northlight-studio']);
  const tenants = new Map<string, ProvisionTenant>();
  const content = new Set<string>();
  const sites = new Map<string, Record<string, unknown>>();
  const webhooks = new Map<string, Array<{ id: string; url: string; secret: string; events: string[] }>>();
  const keys = new Map<string, string>();
  const retention = new Map<string, unknown>();
  const notify = new Map<string, string>();
  const memberships = { viewerOn: [] as string[], removeFrom: [] as string[] };
  let visitor: { id: string } | null = null;
  let n = 0;
  const logs: string[] = [];

  const deps: ProvisionDeps = {
    log: (m) => void logs.push(m),
    findSuperAdmin: async () => ({ id: 'admin', email: 'owner@example.com' }),
    findTenant: async (slug) => tenants.get(slug) ?? null,
    createTenant: vi.fn(async (_name: string, slug: string) => {
      const t: ProvisionTenant = { id: `t-${slug}`, environments: (['DEVELOPMENT', 'STAGING', 'PRODUCTION'] as const).map((type) => ({ id: `${slug}-${type.toLowerCase()}`, type })) };
      tenants.set(slug, t);
      return t;
    }),
    setBranding: vi.fn(async () => {}),
    provisionEnvironment: vi.fn(async () => {}),
    loadPackage: async (set) => (packages.has(set) ? { format: 'loomwork-package', set } : null),
    loadBrand: async (set) => (set === 'relay' ? { primary: '#3A3FD4', accent: '#21C29E' } : null),
    cms: {
      hasContent: async (env) => content.has(env),
      importPackage: vi.fn(async (env: string, _pkg: unknown, o: { dryRun: boolean }) => {
        if (!o.dryRun) content.add(env);
        return { created: { pages: 3 }, updated: {}, deleted: {}, warnings: [] };
      }),
      getSite: async (env) => sites.get(env) ?? { name: 'From package' },
      putSite: vi.fn(async (env: string, site: Record<string, unknown>) => void sites.set(env, site)),
      listWebhooks: async (env) => webhooks.get(env) ?? [],
      createWebhook: vi.fn(async (env: string, w: { url: string; secret: string; events: string[] }) => {
        webhooks.set(env, [...(webhooks.get(env) ?? []), { id: `w${++n}`, ...w }]);
      }),
      updateWebhook: vi.fn(async (env: string, id: string, w: { secret: string }) => {
        const hook = webhooks.get(env)!.find((h) => h.id === id)!;
        hook.secret = w.secret;
      }),
      configureStripe: vi.fn(async () => {}),
      createBackup: vi.fn(async () => ({ id: 'b1' })),
      listMedia: vi.fn(async () => [{ filename: 'hero.webp', size: 10, url: 'https://media.example/org/imported/1-hero.webp' }]),
    },
    internal: {
      setRetention: vi.fn(async (env: string, r: unknown) => void retention.set(env, r)),
      setFormsNotifyTo: vi.fn(async (env: string, e: string) => void notify.set(env, e)),
    },
    ensureSiteKey: vi.fn(async (env: string, name: string) => {
      const k = `${env}:${name}`;
      if (!keys.has(k)) keys.set(k, `cms_read_${String(keys.size).padStart(32, '0')}`);
      return keys.get(k)!;
    }),
    ensureVisitor: vi.fn(async () => {
      const created = !visitor;
      visitor ??= { id: 'visitor' };
      return { id: visitor.id, created };
    }),
    setVisitorMemberships: vi.fn(async (_id: string, viewerOn: string[], removeFrom: string[]) => {
      memberships.viewerOn = viewerOn;
      memberships.removeFrom = removeFrom;
    }),
    generateSecret: () => `secret-${++n}`,
  };
  return { deps, tenants, content, sites, webhooks, retention, notify, memberships, logs };
}

const target = productionTarget(manifest);

describe('showcase provisioning (spec 058 §1)', () => {
  it('lists eight tenants, six demos plus the optional DJ and launch sets', () => {
    expect(manifest.tenants.map((t) => t.host)).toEqual([
      'www.loomwork.link', 'coffee.loomwork.link', 'travel.loomwork.link', 'restaurant.loomwork.link',
      'saas.loomwork.link', 'agency.loomwork.link', 'dj.loomwork.link', 'launch.loomwork.link',
    ]);
    expect(manifest.tenants.filter((t) => !t.demo).map((t) => t.slug)).toEqual(['loomwork']);
    expect(new Set(manifest.tenants.map((t) => t.service)).size).toBe(8);
    expect(new Set(manifest.tenants.map((t) => t.local_port)).size).toBe(8);
  });

  it('provisions every tenant with a package and skips optional ones without, with a note', async () => {
    const w = world();
    const result = await runShowcaseProvision(manifest, target, w.deps, { visitorPassword: 'a-long-visitor-password' });
    expect(result.tenants.filter((t) => t.status === 'provisioned').map((t) => t.slug)).toEqual([
      'ember-and-oak', 'wayfarer-journal', 'harbor-table', 'relay', 'northlight-studio',
    ]);
    expect(result.tenants.filter((t) => t.status === 'skipped').map((t) => t.slug)).toEqual(['loomwork', 'halcyon-hart', 'volta']);
    expect(result.notes.join('\n')).toMatch(/halcyon-hart\.loomwork\.json/);
    expect(w.tenants.size).toBe(5);
  });

  it('imports into Production (dry run first, replace), sets base URL, notifications and 7-day retention', async () => {
    const w = world();
    await runShowcaseProvision(manifest, target, w.deps);
    const calls = vi.mocked(w.deps.cms.importPackage).mock.calls.filter(([env]) => env === 'ember-and-oak-production');
    expect(calls.map(([, , o]) => o)).toEqual([{ mode: 'replace', dryRun: true }, { mode: 'replace', dryRun: false }]);
    expect(w.sites.get('ember-and-oak-production')).toEqual({ name: 'From package', base_url: 'https://coffee.loomwork.link' });
    expect(w.notify.get('relay-production')).toBe('info@loomwork.link');
    for (const env of ['relay-development', 'relay-staging', 'relay-production']) {
      expect(w.retention.get(env)).toEqual({ form_submissions_days: 7, test_orders_days: 7 });
    }
    expect(w.deps.setBranding).toHaveBeenCalledWith('t-relay', { primary: '#3A3FD4', accent: '#21C29E' });
  });

  it('never sets demo retention on the Loomwork tenant', async () => {
    const w = world({ packages: ['loomwork-site'] });
    await runShowcaseProvision(manifest, target, w.deps, { only: ['loomwork-site'] });
    expect(w.retention.size).toBe(0);
    expect(w.notify.get('loomwork-production')).toBe('info@loomwork.link');
  });

  it('creates a read key and a revalidation webhook per site, and returns their variables', async () => {
    const w = world();
    const result = await runShowcaseProvision(manifest, target, w.deps);
    expect(w.webhooks.get('relay-production')).toEqual([
      expect.objectContaining({ url: 'https://saas.loomwork.link/api/revalidate', events: REVALIDATE_EVENTS }),
    ]);
    expect(result.services['site-saas']).toEqual({
      LOOMWORK_API_URL: 'https://api.loomwork.link',
      LOOMWORK_READ_TOKEN: expect.stringMatching(/^cms_read_/),
      LOOMWORK_WEBHOOK_SECRET: w.webhooks.get('relay-production')![0]!.secret,
      LOOMWORK_PREVIEW_SECRET: expect.any(String),
      SITE_URL: 'https://saas.loomwork.link',
      LOOMWORK_SITE_ID: 'saas',
      LOOMWORK_DEMO: 'true',
    });
  });

  it('is idempotent: a second run changes nothing and keeps keys and secrets', async () => {
    const w = world();
    const first = await runShowcaseProvision(manifest, target, w.deps);
    vi.mocked(w.deps.cms.importPackage).mockClear();
    vi.mocked(w.deps.cms.createWebhook).mockClear();
    vi.mocked(w.deps.createTenant).mockClear();
    const second = await runShowcaseProvision(manifest, target, w.deps, { previous: parseVarsFile(formatVarsFile(first.services, 'test')) });
    expect(w.deps.createTenant).not.toHaveBeenCalled();
    expect(w.deps.cms.importPackage).not.toHaveBeenCalled(); // content kept
    expect(w.deps.cms.createWebhook).not.toHaveBeenCalled();
    expect(second.services).toEqual(first.services);
    expect(w.webhooks.get('relay-production')).toHaveLength(1);
    expect(second.visitor).toEqual({ email: 'demo@loomwork.link', created: false });
  });

  it('re-imports with reimport', async () => {
    const w = world();
    await runShowcaseProvision(manifest, target, w.deps);
    vi.mocked(w.deps.cms.importPackage).mockClear();
    await runShowcaseProvision(manifest, target, w.deps, { reimport: true, only: ['relay'] });
    expect(vi.mocked(w.deps.cms.importPackage).mock.calls).toHaveLength(2);
  });

  it('merges with merge: dry run then a merge import over existing content, nothing replaced', async () => {
    const w = world();
    await runShowcaseProvision(manifest, target, w.deps);
    vi.mocked(w.deps.cms.importPackage).mockClear();
    await runShowcaseProvision(manifest, target, w.deps, { merge: true, only: ['relay'] });
    const calls = vi.mocked(w.deps.cms.importPackage).mock.calls;
    expect(calls.map((c) => c[2])).toEqual([
      { mode: 'merge', dryRun: true },
      { mode: 'merge', dryRun: false },
    ]);
    expect(w.deps.cms.listMedia).toHaveBeenCalledWith('relay-production');
    expect(w.logs.some((l) => /merge/.test(l))).toBe(true);
  });

  it('an environment without content gets a full import even with merge', async () => {
    const w = world();
    await runShowcaseProvision(manifest, target, w.deps, { merge: true, only: ['relay'] });
    expect(vi.mocked(w.deps.cms.importPackage).mock.calls.map((c) => c[2].mode)).toEqual(['replace', 'replace']);
  });

  it('merge reuses media files already in the environment (same name and size) instead of uploading copies', () => {
    const pkg = {
      format: 'loomwork-package',
      media: [
        { ref: 'hero.webp', filename: 'hero.webp', size: 10, url: 'https://samples.loomwork.local/s/hero.webp', data: 'AAA' },
        { ref: 'new.mp4', filename: 'new.mp4', size: 99, url: 'https://samples.loomwork.local/s/new.mp4', data: 'BBB' },
        { ref: 'logo.png', filename: 'logo.png', size: 7, url: 'https://samples.loomwork.local/s/logo.png', data: 'CCC' },
      ],
      pages: [{ slug: 'home', versions: [{ fields: { hero: 'https://samples.loomwork.local/s/hero.webp', video: 'https://samples.loomwork.local/s/new.mp4', logo: 'https://samples.loomwork.local/s/logo.png' } }] }],
    };
    const existing = [
      { filename: 'hero.webp', size: 10, url: 'https://media.example/org/1-hero.webp' },
      { filename: 'logo.png', size: 8, url: 'https://media.example/org/2-logo.png' }, // changed since: uploaded again
    ];
    const { pkg: out, reused } = reuseExistingMedia(pkg, existing);
    expect(reused).toBe(1);
    expect((out.media as Array<{ filename: string }>).map((m) => m.filename)).toEqual(['new.mp4', 'logo.png']);
    expect(out.pages).toEqual([{ slug: 'home', versions: [{ fields: { hero: 'https://media.example/org/1-hero.webp', video: 'https://samples.loomwork.local/s/new.mp4', logo: 'https://samples.loomwork.local/s/logo.png' } }] }]);
    expect(pkg.media).toHaveLength(3); // the input is untouched
  });

  it('makes the visitor a Viewer on the demo tenants only', async () => {
    const w = world({ packages: ['loomwork-site', 'relay', 'ember-and-oak'] });
    const result = await runShowcaseProvision(manifest, target, w.deps, { visitorPassword: 'pw' });
    expect(w.memberships).toEqual({ viewerOn: ['t-ember-and-oak', 't-wayfarer-journal', 't-harbor-table', 't-relay', 't-northlight-studio'], removeFrom: ['t-loomwork'] });
    expect(result.visitor).toEqual({ email: 'demo@loomwork.link', created: true });
    expect(w.deps.ensureVisitor).toHaveBeenCalledWith({ email: 'demo@loomwork.link', name: 'Demo visitor', password: 'pw' });
  });

  it('enables Stripe test mode on commerce demos only when credentials are given', async () => {
    const w = world();
    await runShowcaseProvision(manifest, target, w.deps);
    expect(w.deps.cms.configureStripe).not.toHaveBeenCalled();
    await runShowcaseProvision(manifest, target, w.deps, { stripe: { secret_key: 'sk_test_x', webhook_secret: 'whsec_x' } });
    expect(w.deps.cms.configureStripe).toHaveBeenCalledWith('relay-production', { secret_key: 'sk_test_x', webhook_secret: 'whsec_x' });
  });

  it('never logs secrets', async () => {
    const w = world();
    const result = await runShowcaseProvision(manifest, target, w.deps);
    const logged = w.logs.join('\n');
    for (const vars of Object.values(result.services)) {
      expect(logged).not.toContain(vars.LOOMWORK_READ_TOKEN);
      expect(logged).not.toContain(vars.LOOMWORK_WEBHOOK_SECRET);
    }
  });

  it('refuses to run without a super admin', async () => {
    const w = world();
    w.deps.findSuperAdmin = async () => null;
    await expect(runShowcaseProvision(manifest, target, w.deps)).rejects.toThrow(/bootstrap/);
  });
});

describe('showcase reset', () => {
  it('re-imports one demo set (replace), or all of them', async () => {
    const w = world();
    await runShowcaseProvision(manifest, target, w.deps);
    vi.mocked(w.deps.cms.importPackage).mockClear();
    const one = await runShowcaseReset(manifest, w.deps, 'relay');
    expect(one).toEqual([{ slug: 'relay', service: 'site-saas', status: 'provisioned', imported: true }]);
    expect(vi.mocked(w.deps.cms.importPackage).mock.calls.map(([env, , o]) => [env, o])).toEqual([
      ['relay-production', { mode: 'replace', dryRun: true }],
      ['relay-production', { mode: 'replace', dryRun: false }],
    ]);
    // A replace deletes what the package does not hold: a backup with the media is made first
    expect(vi.mocked(w.deps.cms.createBackup).mock.calls).toEqual([['relay-production', expect.stringMatching(/^Before showcase reset/)]]);
    expect(vi.mocked(w.deps.cms.createBackup).mock.invocationCallOrder[0]).toBeLessThan(vi.mocked(w.deps.cms.importPackage).mock.invocationCallOrder[1]!);
    const all = await runShowcaseReset(manifest, w.deps);
    expect(all.filter((t) => t.status === 'provisioned')).toHaveLength(5);
    expect(all.filter((t) => t.status === 'skipped').map((t) => t.slug)).toEqual(['halcyon-hart', 'volta']);
  });

  it('resets the Loomwork tenant only when asked for by name with ownSite, and rejects unknown sets', async () => {
    const w = world({ packages: ['loomwork-site', 'relay'] });
    await runShowcaseProvision(manifest, target, w.deps);
    await expect(runShowcaseReset(manifest, w.deps, 'loomwork-site')).rejects.toThrow(/No demo tenant/);
    await expect(runShowcaseReset(manifest, w.deps, undefined, { ownSite: true })).rejects.toThrow(/by name/);
    await expect(runShowcaseReset(manifest, w.deps, 'nope', { ownSite: true })).rejects.toThrow(/No demo tenant/);
    vi.mocked(w.deps.cms.importPackage).mockClear();
    const own = await runShowcaseReset(manifest, w.deps, 'loomwork-site', { ownSite: true });
    expect(own).toEqual([{ slug: 'loomwork', service: 'website', status: 'provisioned', imported: true }]);
    expect(vi.mocked(w.deps.cms.importPackage).mock.calls.map(([env, , o]) => [env, o])).toEqual([
      ['loomwork-production', { mode: 'replace', dryRun: true }],
      ['loomwork-production', { mode: 'replace', dryRun: false }],
    ]);
  });

  it('resets nothing when the backup fails', async () => {
    const w = world();
    await runShowcaseProvision(manifest, target, w.deps);
    vi.mocked(w.deps.cms.importPackage).mockClear();
    vi.mocked(w.deps.cms.createBackup).mockRejectedValueOnce(new Error('no room'));
    await expect(runShowcaseReset(manifest, w.deps, 'relay')).rejects.toThrow(/no room/);
    expect(vi.mocked(w.deps.cms.importPackage).mock.calls.filter(([, , o]) => !o.dryRun)).toEqual([]);
  });
});

describe('showcase update-media', () => {
  const pkgWith = (set: string) => ({
    format: 'loomwork-package', set, pages: [{ slug: 'home' }], posts: [{ slug: 'p' }], collection_items: [{ ref: 1 }],
    media: [{ filename: 'a.jpg', data: 'QQ==' }, { filename: 'b.jpg', data: 'Qg==' }, { filename: 'c.png', data: 'Qw==' }],
  });

  it('sends only the media (optionally only some files) with mode update_media, dry run first', async () => {
    const w = world();
    await runShowcaseProvision(manifest, target, w.deps);
    w.deps.loadPackage = async (set) => pkgWith(set);
    const importPackage = vi.mocked(w.deps.cms.importPackage);
    importPackage.mockClear();

    const out = await runShowcaseUpdateMedia(manifest, w.deps, { set: 'harbor-table', only: ['a.jpg', 'c.png'] });
    expect(out).toEqual([{ slug: 'harbor-table', service: 'site-restaurant', status: 'provisioned' }]);
    expect(importPackage.mock.calls.map(([env, , o]) => [env, o])).toEqual([
      ['harbor-table-production', { mode: 'update_media', dryRun: true }],
      ['harbor-table-production', { mode: 'update_media', dryRun: false }],
    ]);
    const sent = importPackage.mock.calls[1]![1] as { media: Array<{ filename: string }>; pages: unknown[]; posts: unknown[]; collection_items: unknown[] };
    expect(sent.media.map((m) => m.filename)).toEqual(['a.jpg', 'c.png']);
    expect([sent.pages, sent.posts, sent.collection_items]).toEqual([[], [], []]);
  });

  it('stops after the dry run with dryRun, and covers every demo with no set', async () => {
    const w = world();
    await runShowcaseProvision(manifest, target, w.deps);
    w.deps.loadPackage = async (set) => (set === 'volta' || set === 'halcyon-hart' ? null : pkgWith(set));
    const importPackage = vi.mocked(w.deps.cms.importPackage);
    importPackage.mockClear();
    const out = await runShowcaseUpdateMedia(manifest, w.deps, { dryRun: true });
    expect(importPackage.mock.calls.every(([, , o]) => o.dryRun && o.mode === 'update_media')).toBe(true);
    expect(out.filter((t) => t.status === 'provisioned')).toHaveLength(5);
  });

  it('sends the text that changed since the previous package as replacements', async () => {
    const w = world();
    await runShowcaseProvision(manifest, target, w.deps);
    const withAlt = (alt: string) => ({ ...pkgWith('harbor-table'), collection_items: [{ collection: 'dishes', ref: 1, versions: [{ locale: 'en', is_draft: false, fields: { image_alt: alt } }] }] });
    w.deps.loadPackage = async () => withAlt('Two golden crab cakes with remoulade');
    const importPackage = vi.mocked(w.deps.cms.importPackage);
    importPackage.mockClear();
    await runShowcaseUpdateMedia(manifest, w.deps, { set: 'harbor-table', loadPrevious: async () => withAlt('Crab cakes benedict with an orange slice') });
    expect(importPackage.mock.calls[1]![2]).toEqual({
      mode: 'update_media', dryRun: false,
      replaceText: [{ from: 'Crab cakes benedict with an orange slice', to: 'Two golden crab cakes with remoulade' }],
    });
  });

  it('rejects files that are not in the package and unknown sets', async () => {
    const w = world();
    await runShowcaseProvision(manifest, target, w.deps);
    w.deps.loadPackage = async (set) => pkgWith(set);
    await expect(runShowcaseUpdateMedia(manifest, w.deps, { set: 'harbor-table', only: ['nope.jpg'] })).rejects.toThrow(/nope\.jpg/);
    await expect(runShowcaseUpdateMedia(manifest, w.deps, { set: 'loomwork-site' })).rejects.toThrow(/No demo tenant/);
  });
});

describe('variables file', () => {
  it('round-trips one block per service', () => {
    const vars = { 'site-coffee': { A: '1', B: 'x=y' }, website: { C: '2' } };
    const text = formatVarsFile(vars, 'note');
    expect(text).toMatch(/never commit/);
    expect(parseVarsFile(text)).toEqual(vars);
  });
});

describe('local target', () => {
  it('points sites at localhost ports and webhooks at the compose service names', async () => {
    const { localTarget } = await import('@/lib/showcase/provision');
    const t = localTarget(manifest);
    const coffee = manifest.tenants.find((x) => x.slug === 'ember-and-oak')!;
    expect(t.apiUrl).toBe('http://api:3800');
    expect(t.siteUrl(coffee)).toBe('http://localhost:4501');
    expect(t.webhookUrl(coffee)).toBe('http://site-coffee:4501/api/revalidate');
  });
});
