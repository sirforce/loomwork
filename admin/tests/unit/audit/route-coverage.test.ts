/**
 * Spec 056: every mutating Admin route records an audit entry. Scans
 * src/app/api/**\/route.ts for POST, PUT, PATCH and DELETE handlers and fails
 * when one has no audit call.
 */
import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync, statSync, existsSync } from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(__dirname, '../../..');
const API_DIR = path.join(ROOT, 'src/app/api');

/** Routes whose events are recorded elsewhere, with the reason. */
const RECORDED_ELSEWHERE: Record<string, string> = {
  'src/app/api/cms/[...path]/route.ts':
    'Content proxy: the CMS API records every mutation, naming the person from X-Loomwork-Actor; refusals for another environment are recorded by lib/proxy-environment (admin.environment_mismatch)',
  'src/app/api/forms/[[...path]]/route.ts':
    'Forms proxy: the CMS API records every forms mutation (spec 053 routes are in its audit route map), naming the person from X-Loomwork-Actor; refusals for another environment are recorded by lib/proxy-environment (admin.environment_mismatch)',
  'src/app/api/commerce/[[...path]]/route.ts':
    'Commerce proxy: the CMS API records every commerce mutation, naming the person from X-Loomwork-Actor; refusals for another environment are recorded by lib/proxy-environment (admin.environment_mismatch)',
  'src/app/api/sync/route.ts':
    'Copy and sync between environments (spec 078): each environment\'s CMS API records its side (environment.synced, environment.sync.sent), naming the person; comparing and previewing change nothing',
  'src/app/api/internal/reviewers/route.ts': 'A signed, read-only question from the CMS API (spec 068): which reviewers can decide. It changes nothing.',
  'src/app/api/internal/members/route.ts': 'A signed, read-only question from the CMS API (spec 071): who the members of an environment are. It changes nothing.',
  'src/app/api/reviewers/route.ts': 'A read-only question from the pipeline designer (spec 068): which reviewers can decide. POST so that addresses are not in a URL; it changes nothing.',
  'src/app/api/auth/[...all]/route.ts': 'BetterAuth: sign-in, sign-out, passwords and verification are recorded by the hooks in src/lib/auth.ts',
};

const AUDIT_CALL = /\b(audit|auditSync|logAuditEvent|recordAudit)\(/;
const HANDLER = /export\s+(?:async\s+function|const)\s+(POST|PUT|PATCH|DELETE)\b/g;

function routeFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) return routeFiles(full);
    return name === 'route.ts' ? [full] : [];
  });
}

/** Each mutating handler's source, up to the next export. */
function handlers(source: string): Array<{ method: string; body: string }> {
  const found: Array<{ method: string; body: string }> = [];
  for (const match of source.matchAll(HANDLER)) {
    const start = match.index!;
    const next = source.slice(start + 1).search(/\nexport\s/);
    found.push({ method: match[1]!, body: next === -1 ? source.slice(start) : source.slice(start, start + 1 + next) });
  }
  return found;
}

describe('Admin route audit coverage (spec 056)', () => {
  const files = routeFiles(API_DIR);

  it('finds the route files', () => {
    expect(files.length).toBeGreaterThan(30);
  });

  it('records an audit entry in every POST, PUT, PATCH and DELETE handler', () => {
    const missing: string[] = [];
    for (const file of files) {
      const rel = path.relative(ROOT, file);
      if (RECORDED_ELSEWHERE[rel]) continue;
      for (const handler of handlers(readFileSync(file, 'utf8'))) {
        if (!AUDIT_CALL.test(handler.body)) missing.push(`${handler.method} ${rel}`);
      }
    }
    expect(missing).toEqual([]);
  });

  it('lists only routes that exist as recorded elsewhere', () => {
    for (const rel of Object.keys(RECORDED_ELSEWHERE)) expect(existsSync(path.join(ROOT, rel))).toBe(true);
  });

  it('parses handlers one by one', () => {
    const src = `export async function GET() {}\nexport async function POST() { audit({}) }\nexport async function DELETE() { return 1 }\n`;
    expect(handlers(src).map((h) => [h.method, AUDIT_CALL.test(h.body)])).toEqual([
      ['POST', true],
      ['DELETE', false],
    ]);
  });
});
