import { randomBytes } from 'node:crypto';
import { superAdminsMustEnrol } from './two-factor/standing';

/**
 * First-run bootstrap for a fresh Loomwork install (used by `docker compose up`
 * and `pnpm --filter admin bootstrap`). Idempotent: safe to run on every start.
 *
 *  1. Make sure a super admin exists (created with a generated password, or
 *     LOOMWORK_ADMIN_PASSWORD, the first time).
 *  2. On a fresh install (no tenants yet), create the "Demo" tenant with its
 *     Development / Staging / Production environments, each provisioned in the
 *     CMS API with working keys (spec 049). If the demo tenant already exists,
 *     re-provision its environments so a half-finished earlier run is repaired.
 *
 * The decision logic lives here with its I/O injected, so it can be unit tested;
 * scripts/bootstrap.ts wires in Prisma, BetterAuth and the CMS API.
 */

export const MIN_PASSWORD_LENGTH = 12;

export interface BootstrapUser {
  id: string;
  email: string;
  emailVerified?: boolean | Date | null;
}

export interface BootstrapTenant {
  id: string;
  environments: { id: string }[];
}

export interface BootstrapDeps {
  findSuperAdmin(): Promise<BootstrapUser | null>;
  findUserByEmail(email: string): Promise<BootstrapUser | null>;
  signUp(input: { email: string; password: string; name: string }): Promise<BootstrapUser>;
  promoteToSuperAdmin(userId: string): Promise<void>;
  countTenants(): Promise<number>;
  findTenantBySlug(slug: string): Promise<BootstrapTenant | null>;
  createTenant(name: string, slug: string, ownerId: string): Promise<BootstrapTenant>;
  provisionEnvironment(environmentId: string): Promise<void>;
  waitForApi(): Promise<void>;
  generatePassword(): string;
  log(message: string): void;
}

export interface BootstrapOptions {
  adminEmail: string;
  /** Explicit password; a random one is generated when omitted. */
  adminPassword?: string | undefined;
  adminName: string;
  tenantName: string;
  tenantSlug: string;
  createDemoTenant: boolean;
}

export type AdminOutcome =
  | { status: 'created'; email: string; password: string; passwordSource: 'generated' }
  | { status: 'created'; email: string; passwordSource: 'configured' }
  | { status: 'promoted'; email: string }
  | { status: 'existing'; email: string };

export type TenantOutcome =
  | { status: 'created' | 'provisioned'; slug: string; environments: number }
  | { status: 'skipped'; slug: string };

export interface BootstrapResult {
  admin: AdminOutcome;
  tenant: TenantOutcome;
}

async function ensureSuperAdmin(
  deps: BootstrapDeps,
  options: BootstrapOptions
): Promise<{ outcome: AdminOutcome; userId: string }> {
  const existing = await deps.findSuperAdmin();
  if (existing) {
    deps.log(`Super admin already exists (${existing.email}); leaving it as is.`);
    return { outcome: { status: 'existing', email: existing.email }, userId: existing.id };
  }

  const sameEmail = await deps.findUserByEmail(options.adminEmail);
  if (sameEmail) {
    // Do not promote a pre-registered, unverified account: that is the bootstrap race from the review.
    // A verified account (or one created by a previous half-finished bootstrap) may be promoted.
    if (!sameEmail.emailVerified) {
      throw new Error(
        `Refusing to promote unverified user ${sameEmail.email} to super admin. ` +
          `Verify the email, delete the user, or set LOOMWORK_ADMIN_EMAIL to a different address.`
      );
    }
    await deps.promoteToSuperAdmin(sameEmail.id);
    deps.log(`Promoted existing user ${sameEmail.email} to super admin.`);
    return { outcome: { status: 'promoted', email: sameEmail.email }, userId: sameEmail.id };
  }

  if (options.adminPassword !== undefined && options.adminPassword.length < MIN_PASSWORD_LENGTH) {
    throw new Error(`LOOMWORK_ADMIN_PASSWORD must be at least ${MIN_PASSWORD_LENGTH} characters`);
  }
  const password = options.adminPassword ?? deps.generatePassword();
  const user = await deps.signUp({ email: options.adminEmail, password, name: options.adminName });
  await deps.promoteToSuperAdmin(user.id);
  deps.log(`Created super admin ${user.email}.`);

  const outcome: AdminOutcome =
    options.adminPassword === undefined
      ? { status: 'created', email: user.email, password, passwordSource: 'generated' }
      : { status: 'created', email: user.email, passwordSource: 'configured' };
  return { outcome, userId: user.id };
}

async function ensureDemoTenant(
  deps: BootstrapDeps,
  options: BootstrapOptions,
  ownerId: string
): Promise<TenantOutcome> {
  const slug = options.tenantSlug;
  if (!options.createDemoTenant) return { status: 'skipped', slug };

  const demo = await deps.findTenantBySlug(slug);
  if (demo) {
    await deps.waitForApi();
    for (const environment of demo.environments) {
      await deps.provisionEnvironment(environment.id);
    }
    deps.log(`Demo tenant "${slug}" exists; checked ${demo.environments.length} environment(s).`);
    return { status: 'provisioned', slug, environments: demo.environments.length };
  }

  // Only a fresh install gets the demo tenant: if other tenants exist, the
  // demo was deleted on purpose and should stay deleted.
  if ((await deps.countTenants()) > 0) return { status: 'skipped', slug };

  await deps.waitForApi();
  const tenant = await deps.createTenant(options.tenantName, slug, ownerId);
  deps.log(`Created tenant "${options.tenantName}" with ${tenant.environments.length} environment(s).`);
  return { status: 'created', slug, environments: tenant.environments.length };
}

export async function runBootstrap(
  deps: BootstrapDeps,
  options: BootstrapOptions
): Promise<BootstrapResult> {
  const { outcome, userId } = await ensureSuperAdmin(deps, options);
  const tenant = await ensureDemoTenant(deps, options, userId);
  return { admin: outcome, tenant };
}

export interface WaitForApiOptions {
  fetchFn?: (url: string) => Promise<{ ok: boolean; status: number }>;
  sleep?: (ms: number) => Promise<void>;
  attempts?: number;
  intervalMs?: number;
}

/** Poll the CMS API's liveness endpoint until it answers 200. */
export async function waitForApi(apiUrl: string, options: WaitForApiOptions = {}): Promise<void> {
  const fetchFn = options.fetchFn ?? ((url: string) => fetch(url));
  const sleep = options.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const attempts = options.attempts ?? 60;
  const intervalMs = options.intervalMs ?? 2000;
  const url = `${apiUrl.replace(/\/+$/, '')}/health`;

  let lastError = '';
  for (let attempt = 1; attempt <= attempts; attempt++) {
    try {
      const res = await fetchFn(url);
      if (res.ok) return;
      lastError = `HTTP ${res.status}`;
    } catch (error) {
      lastError = error instanceof Error ? error.message : String(error);
    }
    if (attempt < attempts) await sleep(intervalMs);
  }
  throw new Error(`CMS API not reachable at ${url} after ${attempts} attempts (${lastError})`);
}

/** 24 URL-safe random characters (144 bits). */
export function generatePassword(): string {
  return randomBytes(18).toString('base64url');
}

export function formatCredentialsBanner(adminUrl: string, admin: AdminOutcome, env: Record<string, string | undefined> = process.env): string {
  const line = '='.repeat(64);
  const rows = [line, '  Loomwork is ready', '', `  Admin UI:  ${adminUrl}`, `  Email:     ${admin.email}`];
  if (admin.status === 'created' && admin.passwordSource === 'generated') {
    rows.push(`  Password:  ${admin.password}`);
    rows.push('');
    rows.push('  This password is shown once. Change it after signing in.');
  } else if (admin.status === 'created') {
    rows.push('  Password:  (the value of LOOMWORK_ADMIN_PASSWORD)');
  } else if (admin.status === 'promoted') {
    rows.push("  Password:  (that user's existing password)");
  } else {
    rows.push('  Password:  (unchanged; the super admin already exists)');
  }
  // Spec 069: say what the first sign-in will ask for
  rows.push('');
  if (superAdminsMustEnrol(env)) {
    rows.push('  At the first sign-in you set up two-factor sign-in: have an');
    rows.push('  authenticator app ready. Super admins must use it.');
  } else {
    rows.push('  Two-factor sign-in is not required of the super admin on this');
    rows.push('  local install (REQUIRE_SUPER_ADMIN_TWO_FACTOR=false). Turn it on');
    rows.push('  under Profile → Security.');
  }
  rows.push(line);
  return rows.join('\n');
}
