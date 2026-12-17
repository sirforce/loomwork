#!/usr/bin/env node
/**
 * Lighthouse for every showcase site (spec 058): home page, mobile and desktop.
 *
 *   pnpm showcase:lighthouse            # the public hosts (https://<host>/), after deployment
 *   pnpm showcase:lighthouse --local    # the local showcase (SHOWCASE_LOCAL_PORTS overrides apply)
 *   pnpm showcase:lighthouse --local --only=www,dj
 *
 * Runs Lighthouse 12 with `npx` (Apache-2.0, fetched on demand, not a project dependency) against the installed
 * Chrome, writes HTML and JSON reports to `.showcase/lighthouse/<date>/` (gitignored) and prints a summary table
 * plus the failing audits. Local runs over plain HTTP without a CDN: performance there is indicative only.
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { applyPortOverrides } from './local.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const CATEGORIES = ['performance', 'accessibility', 'best-practices', 'seo'];

/** One target per site in the manifest: { site, name, url }. */
export function lighthouseTargets(manifest, { local = false, ports = '', only = '' } = {}) {
  const m = local && ports ? applyPortOverrides(manifest, ports) : manifest;
  const wanted = new Set(String(only).split(',').map((s) => s.trim()).filter(Boolean));
  return m.tenants
    .filter((t) => !wanted.size || wanted.has(t.site_id))
    .map((t) => ({ site: t.site_id, name: t.name ?? t.site_id, url: local ? `http://localhost:${t.local_port}/` : `https://${t.host}/` }));
}

/** Rounded category scores and the three key metrics from a Lighthouse JSON report. */
export function summarise(report) {
  const out = {};
  for (const c of CATEGORIES) out[c] = Math.round((report.categories[c]?.score ?? 0) * 100);
  const a = report.audits;
  out.lcp = a['largest-contentful-paint']?.displayValue ?? '-';
  out.cls = a['cumulative-layout-shift']?.displayValue ?? '-';
  out.tbt = a['total-blocking-time']?.displayValue ?? '-';
  return out;
}

/** Weighted audits scoring under 0.9, in category order. */
export function failingAudits(report) {
  const out = [];
  for (const category of CATEGORIES) {
    for (const ref of report.categories[category]?.auditRefs ?? []) {
      const a = report.audits[ref.id];
      if (!ref.weight || !a || a.score === null || a.score === undefined || a.score >= 0.9) continue;
      out.push({ category, id: ref.id, title: a.title, value: a.displayValue ?? '' });
    }
  }
  return out;
}

function main(argv) {
  const local = argv.includes('--local');
  const only = (argv.find((a) => a.startsWith('--only=')) ?? '').slice(7);
  const manifest = JSON.parse(readFileSync(join(here, 'showcase.json'), 'utf8'));
  const targets = lighthouseTargets(manifest, { local, only, ports: local ? process.env.SHOWCASE_LOCAL_PORTS ?? '' : '' });
  const dir = join(here, '..', '..', '.showcase', 'lighthouse', new Date().toISOString().slice(0, 16).replace(':', ''));
  mkdirSync(dir, { recursive: true });
  const rows = [];
  for (const t of targets) {
    for (const form of ['mobile', 'desktop']) {
      const out = join(dir, `${t.site}-${form}`);
      try {
        execFileSync('npx', ['-y', 'lighthouse@12', t.url, ...(form === 'desktop' ? ['--preset=desktop'] : []), '--quiet',
          '--chrome-flags=--headless=new --no-sandbox', '--output=json', '--output=html', `--output-path=${out}`], { stdio: 'ignore' });
        const report = JSON.parse(readFileSync(`${out}.report.json`, 'utf8'));
        rows.push({ site: t.site, form, ...summarise(report), failing: failingAudits(report) });
      } catch (e) {
        rows.push({ site: t.site, form, error: e.message.split('\n')[0] });
      }
    }
  }
  writeFileSync(join(dir, 'summary.json'), JSON.stringify(rows, null, 2));
  console.log('site / form            perf a11y  bp  seo | LCP      CLS    TBT');
  for (const r of rows) {
    if (r.error) { console.log(`${`${r.site} ${r.form}`.padEnd(22)} failed: ${r.error}`); continue; }
    console.log(`${`${r.site} ${r.form}`.padEnd(22)} ${String(r.performance).padStart(4)} ${String(r.accessibility).padStart(4)} ${String(r['best-practices']).padStart(3)} ${String(r.seo).padStart(4)} | ${String(r.lcp).padEnd(8)} ${String(r.cls).padEnd(6)} ${r.tbt}`);
  }
  for (const r of rows.filter((x) => x.failing?.length)) {
    console.log(`\n${r.site} ${r.form}:`);
    for (const f of r.failing) console.log(`  - [${f.category}] ${f.title}${f.value ? ` (${f.value})` : ''}`);
  }
  console.log(`\nReports: ${dir}`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main(process.argv.slice(2));
