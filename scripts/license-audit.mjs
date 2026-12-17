#!/usr/bin/env node
/**
 * Dependency license audit.
 *
 * Loomwork's server is AGPL-3.0-only and its clients, starters and samples are
 * MIT (see LICENSING.md). Both depend only on permissively licensed open source:
 * a copyleft dependency would reach into the MIT packages and would stop the
 * project offering a commercial license (COMMERCIAL.md). This fails on any
 * production dependency whose license is not on the allowlist, unless the
 * package is a reviewed exception (license-exceptions.json).
 *
 * Usage: node scripts/license-audit.mjs   (from the repo root)
 */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

export const ALLOWED = new Set([
  'MIT', 'MIT-0', 'ISC', '0BSD', 'BSD-2-Clause', 'BSD-3-Clause', 'Apache-2.0',
  'BlueOak-1.0.0', 'Unlicense', 'CC0-1.0', 'Python-2.0', 'Zlib', 'BSL-1.0',
]);

/**
 * Is an SPDX expression satisfiable with allowed licenses only? "A OR B" needs one allowed option;
 * "A AND B" needs every part allowed (AND binds tighter than OR); parentheses group.
 */
export function allowedExpression(expression) {
  const tokens = expression.replace(/\(/g, ' ( ').replace(/\)/g, ' ) ').trim().split(/\s+/);
  let i = 0;
  const or = () => {
    let ok = and();
    while (tokens[i]?.toUpperCase() === 'OR') { i++; const right = and(); ok = ok || right; }
    return ok;
  };
  const and = () => {
    let ok = atom();
    while (tokens[i]?.toUpperCase() === 'AND') { i++; const right = atom(); ok = ok && right; }
    return ok;
  };
  const atom = () => {
    const t = tokens[i++];
    if (t === '(') { const ok = or(); i++; return ok; }
    return ALLOWED.has(t);
  };
  return or();
}

/**
 * @param {Record<string, {name: string, versions: string[]}[]>} byLicense  pnpm licenses list --json
 * @param {Record<string, {license: string, reason: string}>} exceptions
 */
export function auditLicenses(byLicense, exceptions = {}) {
  const violations = [];
  const exceptionsUsed = [];
  for (const [license, pkgs] of Object.entries(byLicense)) {
    const allowed = allowedExpression(license);
    for (const pkg of pkgs) {
      if (allowed) continue;
      const exception =
        exceptions[pkg.name] ??
        Object.entries(exceptions).find(([key]) => key.endsWith('*') && pkg.name.startsWith(key.slice(0, -1)))?.[1];
      if (exception && exception.license === license) {
        exceptionsUsed.push({ name: pkg.name, license, reason: exception.reason });
      } else {
        violations.push({ name: pkg.name, versions: pkg.versions, license });
      }
    }
  }
  return { violations, exceptionsUsed };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const here = dirname(fileURLToPath(import.meta.url));
  const exceptions = JSON.parse(readFileSync(join(here, 'license-exceptions.json'), 'utf8'));
  const json = execFileSync('pnpm', ['licenses', 'list', '--json', '--prod'], {
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
  const { violations, exceptionsUsed } = auditLicenses(JSON.parse(json), exceptions);
  for (const e of exceptionsUsed) console.log(`reviewed  ${e.name} (${e.license}): ${e.reason}`);
  if (violations.length) {
    console.error('\nLicense audit FAILED. Not allowed:');
    for (const v of violations) console.error(`  ${v.name}@${v.versions.join(',')}  ${v.license}`);
    process.exit(1);
  }
  console.log(`\nLicense audit passed (${exceptionsUsed.length} reviewed exceptions).`);
}
