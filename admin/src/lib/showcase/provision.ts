/**
 * Showcase provisioning (spec 058 §1, spec 059 §3): one tenant per loomwork.link
 * site, each site reading its tenant's Production environment. Idempotent:
 * every run converges on the manifest (scripts/showcase/showcase.json).
 *
 * The logic lives here with its I/O injected, so it can be unit tested;
 * scripts/showcase.ts wires in Prisma, BetterAuth and the CMS API.
 *
 * Secrets (read keys, webhook and preview secrets) are returned in `services`
 * for the caller to write to a gitignored file; they are never logged.
 */

export interface ShowcaseTenant {
  slug: string;
  name: string;
  set: string;
  host: string;
  service: string;
  starter: string;
  site_id: string;
  local_port?: number;
  demo: boolean;
  optional?: boolean;
  commerce?: boolean;
  brand?: { primary?: string; accent?: string };
}

export interface ShowcaseManifest {
  domain: string;
  hosts: { website: string; api: string; admin: string; media?: string };
  forms_notify_to: string;
  visitor: { email: string; name: string; password_env: string };
  retention_days: { form_submissions_days: number | null; test_orders_days: number | null };
  tenants: ShowcaseTenant[];
  local?: { project: string; api_port: number; admin_port: number; azurite_port?: number };
}

/** Where things live: production hosts or the local stack. */
export interface ShowcaseTarget {
  /** The API URL the sites use */
  apiUrl: string;
  /** A site's public URL (base_url, SITE_URL) */
  siteUrl(tenant: ShowcaseTenant): string;
  /** Where the API delivers a site's revalidation webhook */
  webhookUrl(tenant: ShowcaseTenant): string;
}

export function productionTarget(manifest: ShowcaseManifest): ShowcaseTarget {
  return {
    apiUrl: `https://${manifest.hosts.api}`,
    siteUrl: (t) => `https://${t.host}`,
    webhookUrl: (t) => `https://${t.host}/api/revalidate`,
  };
}

/**
 * The local review stack (pnpm showcase:local): sites on fixed localhost ports, reached by the
 * API inside the compose network by service name, and reading the API at `apiUrl` (default
 * http://api:3800 inside the network).
 */
export function localTarget(_manifest: ShowcaseManifest, opts: { apiUrl?: string } = {}): ShowcaseTarget {
  const port = (t: ShowcaseTenant) => {
    if (!t.local_port) throw new Error(`${t.slug} has no local_port in the showcase manifest`);
    return t.local_port;
  };
  return {
    apiUrl: opts.apiUrl ?? 'http://api:3800',
    siteUrl: (t) => `http://localhost:${port(t)}`,
    webhookUrl: (t) => `http://${t.service}:${port(t)}/api/revalidate`,
  };
}

export type EnvType = 'DEVELOPMENT' | 'STAGING' | 'PRODUCTION';
export interface ProvisionTenant {
  id: string;
  environments: Array<{ id: string; type: EnvType }>;
}
export interface ImportReport {
  created?: Record<string, number>;
  updated?: Record<string, number>;
  deleted?: Record<string, number>;
  warnings?: string[];
  [key: string]: unknown;
}
export interface WebhookInput {
  name: string;
  url: string;
  events: string[];
  secret: string;
}

export interface ProvisionDeps {
  log(message: string): void;
  findSuperAdmin(): Promise<{ id: string; email: string } | null>;
  findTenant(slug: string): Promise<ProvisionTenant | null>;
  createTenant(name: string, slug: string, ownerId: string): Promise<ProvisionTenant>;
  setBranding(tenantId: string, brand: { primary: string; accent: string }): Promise<void>;
  provisionEnvironment(environmentId: string): Promise<void>;
  /** The built sample package (samples/dist/<set>.loomwork.json), or null when it isn't there */
  loadPackage(set: string): Promise<unknown | null>;
  /** The sample's brand colours (samples/<set>/content/brand.json), or null */
  loadBrand(set: string): Promise<{ primary?: string; accent?: string } | null>;
  /** CMS API calls with the environment's write key */
  cms: {
    hasContent(environmentId: string): Promise<boolean>;
    importPackage(environmentId: string, pkg: unknown, opts: { mode: 'merge' | 'replace'; dryRun: boolean }): Promise<ImportReport>;
    getSite(environmentId: string): Promise<Record<string, unknown>>;
    putSite(environmentId: string, site: Record<string, unknown>): Promise<void>;
    listWebhooks(environmentId: string): Promise<Array<{ id: string; url: string }>>;
    createWebhook(environmentId: string, webhook: WebhookInput): Promise<void>;
    updateWebhook(environmentId: string, id: string, webhook: WebhookInput): Promise<void>;
    configureStripe(environmentId: string, credentials: { secret_key: string; webhook_secret: string }): Promise<void>;
    /** Every media file of the environment (for merge imports) */
    listMedia(environmentId: string): Promise<ExistingMedia[]>;
  };
  /** Internal provisioning routes (provisioning secret) */
  internal: {
    setRetention(environmentId: string, retention: ShowcaseManifest['retention_days']): Promise<void>;
    setFormsNotifyTo(environmentId: string, email: string): Promise<void>;
  };
  /** A named read key for a site (created once, then reused); returns its value */
  ensureSiteKey(environmentId: string, name: string): Promise<string>;
  ensureVisitor(input: { email: string; name: string; password: string | undefined }): Promise<{ id: string; created: boolean }>;
  /** Viewer on these tenants, no membership on the others */
  setVisitorMemberships(userId: string, viewerOn: string[], removeFrom: string[]): Promise<void>;
  generateSecret(): string;
}

export interface ExistingMedia {
  filename: string;
  size: number;
  url: string;
}

export interface ProvisionOptions {
  /** Re-import samples even where the environment already has content (replace: the environment becomes the package) */
  reimport?: boolean;
  /**
   * Import samples over existing content in merge mode: the package's schemas and items are created or updated (a new
   * version each), nothing else is deleted, and media files already there are reused. For shipping new content (such
   * as www's videos) without wiping what the environment already holds.
   */
  merge?: boolean;
  /** Only these sets (default: all) */
  only?: string[];
  visitorPassword?: string | undefined;
  /** Variables written by an earlier run: secrets are kept stable */
  previous?: ServiceVars;
  stripe?: { secret_key: string; webhook_secret: string } | undefined;
}

export type ServiceVars = Record<string, Record<string, string>>;

export interface TenantOutcome {
  slug: string;
  service: string;
  status: 'provisioned' | 'skipped';
  imported?: boolean;
  note?: string;
}

export interface ProvisionResult {
  tenants: TenantOutcome[];
  services: ServiceVars;
  visitor: { email: string; created: boolean } | null;
  notes: string[];
}

export const REVALIDATE_EVENTS = ['page.all', 'post.all', 'collection_item.all'];

function production(tenant: ProvisionTenant) {
  const env = tenant.environments.find((e) => e.type === 'PRODUCTION');
  if (!env) throw new Error('tenant has no Production environment');
  return env;
}

/**
 * For a merge import: media files the environment already has (same file name and size) are left out of the package
 * and its references point at the existing copies, so a merge doesn't upload duplicates. A file that changed (other
 * size) is uploaded again. Returns a new package; the input is untouched.
 */
export function reuseExistingMedia(pkg: unknown, existing: ExistingMedia[]): { pkg: Record<string, unknown>; reused: number } {
  const p = (pkg ?? {}) as Record<string, unknown>;
  const have = new Map(existing.map((m) => [`${m.filename}\u0000${m.size}`, m.url]));
  const map = new Map<string, string>();
  const media = (Array.isArray(p.media) ? p.media : []) as Array<{ filename: string; size: number; url: string }>;
  const kept = media.filter((m) => {
    const url = have.get(`${m.filename}\u0000${m.size}`);
    if (url) map.set(m.url, url);
    return !url;
  });
  const rewrite = (v: unknown): unknown => {
    if (typeof v === 'string') return map.get(v) ?? v;
    if (Array.isArray(v)) return v.map(rewrite);
    if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, rewrite(x)]));
    return v;
  };
  const { media: _media, ...rest } = p;
  return { pkg: { ...(rewrite(rest) as Record<string, unknown>), media: kept }, reused: map.size };
}

async function importSample(deps: ProvisionDeps, set: string, envId: string, pkg: unknown, mode: 'merge' | 'replace') {
  const dry = await deps.cms.importPackage(envId, pkg, { mode, dryRun: true });
  if (dry.warnings?.length) deps.log(`  ${set}: dry run warnings: ${dry.warnings.length}`);
  return deps.cms.importPackage(envId, pkg, { mode, dryRun: false });
}

export async function runShowcaseProvision(
  manifest: ShowcaseManifest,
  target: ShowcaseTarget,
  deps: ProvisionDeps,
  options: ProvisionOptions = {}
): Promise<ProvisionResult> {
  const result: ProvisionResult = { tenants: [], services: {}, visitor: null, notes: [] };
  const owner = await deps.findSuperAdmin();
  if (!owner) throw new Error('No super admin: run the bootstrap first (pnpm --filter admin bootstrap)');

  const selected = manifest.tenants.filter((t) => !options.only?.length || options.only.includes(t.set) || options.only.includes(t.slug));
  const demoTenantIds: string[] = [];
  const otherTenantIds: string[] = [];

  for (const t of selected) {
    const pkg = await deps.loadPackage(t.set);
    if (!pkg && t.optional) {
      const note = `${t.name}: no sample package samples/dist/${t.set}.loomwork.json yet (optional); skipped. Build it with pnpm samples:build ${t.set} and run again.`;
      deps.log(note);
      result.notes.push(note);
      result.tenants.push({ slug: t.slug, service: t.service, status: 'skipped', note });
      // Keep variables from an earlier run of this service
      if (options.previous?.[t.service]) result.services[t.service] = options.previous[t.service]!;
      continue;
    }

    deps.log(`${t.name} (${t.host})`);
    let tenant = await deps.findTenant(t.slug);
    if (!tenant) {
      tenant = await deps.createTenant(t.name, t.slug, owner.id);
      deps.log('  created the tenant and its three environments');
    } else {
      for (const env of tenant.environments) await deps.provisionEnvironment(env.id);
    }
    (t.demo ? demoTenantIds : otherTenantIds).push(tenant.id);

    const brand = { ...t.brand, ...((await deps.loadBrand(t.set)) ?? {}) };
    if (brand.primary && brand.accent) await deps.setBranding(tenant.id, { primary: brand.primary, accent: brand.accent });

    const prod = production(tenant);
    const outcome: TenantOutcome = { slug: t.slug, service: t.service, status: 'provisioned' };
    if (!pkg) {
      const note = `${t.name}: no sample package samples/dist/${t.set}.loomwork.json; build it with pnpm samples:build ${t.set}. Content not imported.`;
      deps.log(`  ${note}`);
      result.notes.push(note);
      outcome.note = note;
    } else if (options.merge && (await deps.cms.hasContent(prod.id))) {
      const { pkg: merged, reused } = reuseExistingMedia(pkg, await deps.cms.listMedia(prod.id));
      const report = await importSample(deps, t.set, prod.id, merged, 'merge');
      outcome.imported = true;
      deps.log(`  imported ${t.set} into Production (merge, ${reused} media files already there reused): ${summarize(report)}`);
    } else if (options.reimport || !(await deps.cms.hasContent(prod.id))) {
      const report = await importSample(deps, t.set, prod.id, pkg, 'replace');
      outcome.imported = true;
      deps.log(`  imported ${t.set} into Production (replace): ${summarize(report)}`);
    } else {
      deps.log('  Production already has content; kept (use --reimport or pnpm showcase:reset to replace it)');
    }

    // Site settings: base URL (others from the package are kept), notifications, retention, commerce
    const siteUrl = target.siteUrl(t);
    const site = await deps.cms.getSite(prod.id);
    if (site.base_url !== siteUrl) await deps.cms.putSite(prod.id, { ...site, base_url: siteUrl });
    await deps.internal.setFormsNotifyTo(prod.id, manifest.forms_notify_to);
    if (t.demo) {
      for (const env of tenant.environments) await deps.internal.setRetention(env.id, manifest.retention_days);
    }
    if (t.commerce && options.stripe) await deps.cms.configureStripe(prod.id, options.stripe);

    // The site's own read key and revalidation webhook
    const previous = options.previous?.[t.service] ?? {};
    const readKey = await deps.ensureSiteKey(prod.id, `Site: ${t.service}`);
    const webhookSecret = previous.LOOMWORK_WEBHOOK_SECRET || deps.generateSecret();
    const previewSecret = previous.LOOMWORK_PREVIEW_SECRET || deps.generateSecret();
    const hook: WebhookInput = { name: `Revalidate ${t.host}`, url: target.webhookUrl(t), events: REVALIDATE_EVENTS, secret: webhookSecret };
    const existing = (await deps.cms.listWebhooks(prod.id)).find((w) => w.url === hook.url);
    if (existing) await deps.cms.updateWebhook(prod.id, existing.id, hook);
    else await deps.cms.createWebhook(prod.id, hook);

    result.services[t.service] = {
      LOOMWORK_API_URL: target.apiUrl,
      LOOMWORK_READ_TOKEN: readKey,
      LOOMWORK_WEBHOOK_SECRET: webhookSecret,
      LOOMWORK_PREVIEW_SECRET: previewSecret,
      SITE_URL: siteUrl,
      LOOMWORK_SITE_ID: t.site_id,
      ...(t.demo && { LOOMWORK_DEMO: 'true' }),
    };
    result.tenants.push(outcome);
  }

  // The read-only visitor: Viewer on the demo tenants only, never on Loomwork's own
  const password = options.visitorPassword;
  const visitor = await deps.ensureVisitor({ email: manifest.visitor.email, name: manifest.visitor.name, password });
  if (visitor.created) deps.log(`Created the demo visitor ${manifest.visitor.email}`);
  await deps.setVisitorMemberships(visitor.id, demoTenantIds, otherTenantIds);
  result.visitor = { email: manifest.visitor.email, created: visitor.created };

  return result;
}

/** pnpm showcase:reset [set]: re-import sample content into the demo tenants (replace), keeping keys, webhooks and settings. */
export async function runShowcaseReset(
  manifest: ShowcaseManifest,
  deps: Pick<ProvisionDeps, 'log' | 'findTenant' | 'loadPackage' | 'cms'>,
  set?: string
): Promise<TenantOutcome[]> {
  const tenants = manifest.tenants.filter((t) => t.demo && (!set || t.set === set || t.slug === set));
  if (set && tenants.length === 0) throw new Error(`No demo tenant uses the sample set "${set}"`);
  const out: TenantOutcome[] = [];
  for (const t of tenants) {
    const tenant = await deps.findTenant(t.slug);
    const pkg = tenant ? await deps.loadPackage(t.set) : null;
    if (!tenant || !pkg) {
      const note = !tenant ? `${t.name}: not provisioned yet (run pnpm showcase:provision)` : `${t.name}: no sample package samples/dist/${t.set}.loomwork.json`;
      deps.log(note);
      out.push({ slug: t.slug, service: t.service, status: 'skipped', note });
      continue;
    }
    const prod = production(tenant);
    const dry = await deps.cms.importPackage(prod.id, pkg, { mode: 'replace', dryRun: true });
    const report = await deps.cms.importPackage(prod.id, pkg, { mode: 'replace', dryRun: false });
    deps.log(`${t.name}: reset (${summarize(report)})${dry.warnings?.length ? `, ${dry.warnings.length} warning(s)` : ''}`);
    out.push({ slug: t.slug, service: t.service, status: 'provisioned', imported: true });
  }
  return out;
}

function summarize(report: ImportReport): string {
  const count = (r?: Record<string, number>) => Object.values(r ?? {}).reduce((a, b) => a + b, 0);
  return `${count(report.created)} created, ${count(report.updated)} updated, ${count(report.deleted)} deleted`;
}

// ---------------------------------------------------------------------------
// The variables file: one block per Railway service, for `railway variables`
// ---------------------------------------------------------------------------

const HEADER = /^#\s*\[service\]\s+(\S+)/;

export function formatVarsFile(services: ServiceVars, note: string): string {
  const lines = [
    '# Loomwork showcase variables (spec 058). SECRET: never commit, paste or share this file.',
    `# ${note}`,
    '# One block per Railway service. Apply a block with:',
    '#   railway variables --service <service> --set "KEY=value" ...',
    '',
  ];
  for (const [service, vars] of Object.entries(services)) {
    lines.push(`# [service] ${service}`);
    for (const [k, v] of Object.entries(vars)) lines.push(`${k}=${v}`);
    lines.push('');
  }
  return lines.join('\n');
}

export function parseVarsFile(text: string): ServiceVars {
  const out: ServiceVars = {};
  let current: string | null = null;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    const header = HEADER.exec(line);
    if (header) {
      current = header[1]!;
      out[current] = {};
      continue;
    }
    if (!current || !line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq > 0) out[current]![line.slice(0, eq)] = line.slice(eq + 1);
  }
  return out;
}
