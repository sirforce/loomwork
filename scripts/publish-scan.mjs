#!/usr/bin/env node
/**
 * Scan a directory (the tree about to be published) for likely secrets.
 * Exits 1 and lists findings when anything matches; exits 0 when clean.
 *
 *   node scripts/publish-scan.mjs <dir>
 *
 * Used by scripts/publish-public.sh before it commits and pushes.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { pathToFileURL } from 'node:url';

/** Filenames that look like env files or key material (examples are fine). */
const ENV_NAME = /^\.env(?:\..+)?$|\.env$|\.pem$|\.key$/i;
const ENV_ALLOW = /\.env\.example$/i;

/**
 * cms_read_ / cms_write_ + 32 hex. Obvious fixtures (all one digit, short repeating
 * blocks used in tests) are allowed; everything else is refused.
 */
const API_KEY = /\bcms_(?:read|write)_([0-9a-f]{32})\b/gi;

/** Patterns that are never fixtures. */
const ALWAYS_SECRET = [
  // Header at the start of a line (not a UI placeholder string mid-line)
  { id: 'private-key', re: /^-----BEGIN (?:RSA |EC |OPENSSH |DSA )?PRIVATE KEY-----$/m },
  { id: 'aws-access-key', re: /\bAKIA[0-9A-Z]{16}\b/ },
  { id: 'github-pat', re: /\bghp_[A-Za-z0-9]{36,}\b/ },
  { id: 'github-fine-grained', re: /\bgithub_pat_[A-Za-z0-9_]{20,}\b/ },
  // Real Stripe live keys are long; short `sk_live_…` strings in tests and docs are left alone
  { id: 'stripe-live', re: /\bsk_live_[A-Za-z0-9]{24,}\b/ },
  { id: 'slack-bot', re: /\bxox[baprs]-[A-Za-z0-9-]{20,}\b/ },
];

const SKIP_DIRS = new Set(['.git', 'node_modules', 'dist', '.next', 'coverage', 'test-results', 'playwright-report']);

/** True when a 32-hex CMS key looks like a deliberate test fixture, not a real key. */
export function isFixtureApiKey(hex) {
  const h = hex.toLowerCase();
  if (/^(.)\1{31}$/.test(h)) return true; // all the same digit
  // Common sequential / mirrored blocks used in tests (16 hex, repeated to 32)
  if (/^(0123456789abcdef|abcdef0123456789|fedcba9876543210|1234567890abcdef|abcdef1234567890){2}$/.test(h)) {
    return true;
  }
  // Digits only, climbing from 1 (cms_read_1234… in feeds tests)
  if (/^12345678901234567890123456789012$/.test(h)) return true;
  // Short repeating blocks used throughout the test suite (…aaaa, …01234567, …abcdef)
  if (/^([0-9a-f]{1,16})\1+$/.test(h)) return true;
  return false;
}

/**
 * Scan one file's text. Returns findings as `{ path, id, excerpt }`.
 * `path` is the path the caller passes (usually relative to the tree root).
 */
export function scanText(path, text) {
  const findings = [];
  const base = path.split(/[/\\]/).pop() ?? path;
  if (ENV_NAME.test(base) && !ENV_ALLOW.test(base)) {
    findings.push({ path, id: 'env-file', excerpt: base });
  }
  for (const { id, re } of ALWAYS_SECRET) {
    re.lastIndex = 0;
    const m = re.exec(text);
    if (m) findings.push({ path, id, excerpt: m[0].slice(0, 24) + (m[0].length > 24 ? '…' : '') });
  }
  API_KEY.lastIndex = 0;
  for (const m of text.matchAll(API_KEY)) {
    if (!isFixtureApiKey(m[1])) {
      findings.push({ path, id: 'api-key', excerpt: `cms_…_${m[1].slice(0, 8)}…` });
    }
  }
  return findings;
}

/** Walk a directory; skip binaries and known generated folders. */
export function scanTree(root) {
  const findings = [];
  const walk = (dir) => {
    for (const name of readdirSync(dir)) {
      if (SKIP_DIRS.has(name)) continue;
      const full = join(dir, name);
      const st = statSync(full);
      if (st.isDirectory()) {
        walk(full);
        continue;
      }
      if (!st.isFile() || st.size > 2_000_000) continue;
      let text;
      try {
        const buf = readFileSync(full);
        if (buf.includes(0)) continue; // binary
        text = buf.toString('utf8');
      } catch {
        continue;
      }
      findings.push(...scanText(relative(root, full) || name, text));
    }
  };
  walk(root);
  return findings;
}

export function formatFindings(findings) {
  if (!findings.length) return 'publish-scan: clean\n';
  const lines = ['publish-scan: refused — likely secrets in the tree to publish:', ''];
  for (const f of findings) lines.push(`  [${f.id}] ${f.path}: ${f.excerpt}`);
  lines.push('', 'Remove or replace them, or add the path to scripts/public-exclude.txt if it must stay private.');
  return `${lines.join('\n')}\n`;
}

export function main(argv = process.argv.slice(2), io = { write: (s) => process.stdout.write(s), exit: (c) => process.exit(c) }) {
  const root = argv[0];
  if (!root) {
    io.write('usage: node scripts/publish-scan.mjs <dir>\n');
    return io.exit(2);
  }
  const findings = scanTree(root);
  io.write(formatFindings(findings));
  return io.exit(findings.length ? 1 : 0);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  main();
}
