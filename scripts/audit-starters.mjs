#!/usr/bin/env node
/**
 * Audit each JavaScript starter kit the way a person gets it: installed on its own, without this repository's
 * root overrides. Inside the repo the root package pins patched versions of what the starters' dependencies
 * bring in; a project made from a starter has only what the starter's own package.json carries
 * (`loomwork.overrides`, which create-loomwork-site turns into the package manager's overrides).
 *
 *   pnpm starters:audit            fails on a high or critical advisory, or when npm cannot install a starter
 *   pnpm starters:audit --all      fails on any advisory
 *
 * Needs the network (it resolves versions and asks the registry's advisory database). The ASP.NET starter is
 * checked with `dotnet list package --vulnerable --include-transitive` in starters/aspnetcore.
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const STARTERS = ['nextjs', 'astro', 'nuxt', 'sveltekit'];
const failOn = process.argv.includes('--all') ? ['critical', 'high', 'moderate', 'low'] : ['critical', 'high'];

/** The starter's package.json as it stands alone: no workspace links, its patched versions as overrides. */
export function standalonePackage(pkg) {
  const out = structuredClone(pkg);
  for (const key of ['dependencies', 'devDependencies']) {
    for (const [name, range] of Object.entries(out[key] ?? {})) if (String(range).startsWith('workspace:')) delete out[key][name];
  }
  const patched = out.loomwork?.overrides;
  delete out.loomwork;
  if (patched && Object.keys(patched).length) out.pnpm = { ...out.pnpm, overrides: { ...out.pnpm?.overrides, ...patched } };
  delete out.scripts;
  return out;
}

function audit(starter) {
  const dir = mkdtempSync(join(tmpdir(), `loomwork-audit-${starter}-`));
  try {
    const pkg = JSON.parse(readFileSync(join(root, 'starters', starter, 'package.json'), 'utf8'));
    writeFileSync(join(dir, 'package.json'), JSON.stringify(standalonePackage(pkg), null, 2));
    // npm is what most new users run, and its resolver is the strictest: a dependency set it cannot resolve
    // (vitest 4.1 crashed npm 10 this way) fails a new project on its first command
    let npm = 'ok';
    try {
      execFileSync('npm', ['install', '--package-lock-only', '--ignore-scripts', '--no-audit', '--no-fund'], { cwd: dir, stdio: 'pipe' });
    } catch (e) {
      npm = (e.stderr?.toString() ?? '').split('\n').find((l) => l.startsWith('npm error') && !l.includes('complete log')) ?? 'npm install failed';
    }
    rmSync(join(dir, 'package-lock.json'), { force: true });
    execFileSync('pnpm', ['install', '--lockfile-only', '--ignore-workspace', '--ignore-scripts'], { cwd: dir, stdio: 'pipe' });
    let text;
    try {
      text = execFileSync('pnpm', ['audit', '--ignore-workspace', '--json'], { cwd: dir, stdio: 'pipe' }).toString();
    } catch (e) {
      // pnpm audit exits non-zero when it finds something; the report is still on stdout
      text = e.stdout?.toString() ?? '';
    }
    const report = JSON.parse(text);
    const counts = report.metadata?.vulnerabilities ?? {};
    const seen = new Set();
    const lines = [];
    for (const a of Object.values(report.advisories ?? {})) {
      const key = `${a.severity} ${a.module_name}`;
      if (seen.has(key)) continue;
      seen.add(key);
      lines.push(`    ${a.severity.padEnd(8)} ${a.module_name} ${a.vulnerable_versions} (patched ${a.patched_versions}): ${a.title}`);
    }
    return { starter, counts, lines, npm, packages: report.metadata?.totalDependencies ?? 0 };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  let failed = false;
  for (const starter of STARTERS) {
    const r = audit(starter);
    const summary = ['critical', 'high', 'moderate', 'low'].map((s) => `${r.counts[s] ?? 0} ${s}`).join(', ');
    console.log(`${starter}: ${summary} (${r.packages} packages)`);
    for (const line of r.lines) console.log(line);
    if (r.npm !== 'ok') {
      console.log(`    npm cannot install it: ${r.npm}`);
      failed = true;
    }
    if (failOn.some((s) => (r.counts[s] ?? 0) > 0)) failed = true;
  }
  if (failed) {
    console.error(`\nA starter has ${failOn.join(' or ')} advisories when installed on its own. Add a patched version to "loomwork.overrides" in its package.json (and to the root overrides, so this repo tests it).`);
    process.exit(1);
  }
}
