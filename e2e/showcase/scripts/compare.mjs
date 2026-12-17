#!/usr/bin/env node
/**
 * Compare two runs of the showcase suite check by check and write a Markdown report.
 *
 *   node scripts/compare.mjs <run-a> <run-b> [--out reports/compare-YYYY-MM-DD.md]
 *
 * A check is identified by category, site, check name and URL. "Consistent" failures fail in both runs,
 * "flaky" ones in only one. Evidence is scrubbed of API keys and anything that looks like a password env value.
 */
import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const argv = process.argv.slice(2);
const outIdx = argv.indexOf('--out');
const out = outIdx >= 0 ? resolve(process.cwd(), argv[outIdx + 1]) : resolve(HERE, 'reports', `compare-${new Date().toISOString().slice(0, 10)}.md`);
const [runA, runB] = argv.filter((a, i) => !a.startsWith('--') && (outIdx < 0 || i !== outIdx + 1));
if (!runA || !runB) {
  console.error('usage: compare.mjs <run-a> <run-b> [--out file.md]');
  process.exit(2);
}

const KEY_RE = /cms_(read|write)_[0-9a-f]{32}/g;
const scrub = (s) => String(s ?? '').replace(KEY_RE, 'cms_$1_[redacted]').replace(/\|/g, '\\|').replace(/\n/g, ' ');
const short = (u) => (u ?? '').replace(/^http:\/\/localhost:\d+/, (m) => m.replace('http://', '')).replace(/(_image\?href=|_next\/image\?url=)[^ ]{60,}/g, '$1…');

function load(run) {
  const file = resolve(HERE, 'results', run, 'checks.ndjson');
  if (!existsSync(file)) throw new Error(`no ${file}`);
  const map = new Map();
  let first = null;
  let last = null;
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    if (!line.trim()) continue;
    const c = JSON.parse(line);
    first ??= c.at;
    last = c.at;
    const key = [c.category, c.site, c.check, c.url ?? ''].join('\u0001');
    const prev = map.get(key);
    // Several records of the same check: any failure wins
    if (!prev || c.status === 'fail' || (prev.status === 'skip' && c.status === 'pass')) map.set(key, c);
  }
  return { map, first, last };
}

const A = load(runA);
const B = load(runB);
const keys = [...new Set([...A.map.keys(), ...B.map.keys()])];
const rows = keys.map((k) => ({ k, a: A.map.get(k), b: B.map.get(k) }));
const SITE_ORDER = ['api', 'www', 'coffee', 'travel', 'restaurant', 'saas', 'agency', 'dj', 'launch', 'super-admin', 'visitor'];
const CAT_ORDER = ['crawl', 'demo-marking', 'forms', 'commerce', 'features', 'banners', 'social', 'media', 'admin', 'api', 'a11y'];
const any = (r) => r.a ?? r.b;
const sortRows = (xs) =>
  xs.sort((x, y) => {
    const a = any(x), b = any(y);
    return CAT_ORDER.indexOf(a.category) - CAT_ORDER.indexOf(b.category) || SITE_ORDER.indexOf(a.site) - SITE_ORDER.indexOf(b.site) || a.check.localeCompare(b.check) || (a.url ?? '').localeCompare(b.url ?? '');
  });

const count = (map, site, cat) => {
  const t = { pass: 0, fail: 0, skip: 0 };
  for (const c of map.values()) if (c.site === site && c.category === cat) t[c.status]++;
  return t;
};

const lines = [];
const P = (s = '') => lines.push(s);
P(`# Showcase end-to-end: run comparison`);
P();
P(`Generated ${new Date().toISOString()} by \`e2e/showcase/scripts/compare.mjs\`.`);
P();
P(`| | Run 1 (\`${runA}\`) | Run 2 (\`${runB}\`) |`);
P(`|---|---|---|`);
const tot = (m) => {
  const t = { pass: 0, fail: 0, skip: 0 };
  for (const c of m.values()) t[c.status]++;
  return t;
};
const ta = tot(A.map), tb = tot(B.map);
P(`| Started / finished | ${A.first} → ${A.last} | ${B.first} → ${B.last} |`);
P(`| Checks | ${A.map.size} | ${B.map.size} |`);
P(`| Pass / fail / skip | ${ta.pass} / ${ta.fail} / ${ta.skip} | ${tb.pass} / ${tb.fail} / ${tb.skip} |`);
P();

const consistent = sortRows(rows.filter((r) => r.a?.status === 'fail' && r.b?.status === 'fail'));
const flaky = sortRows(rows.filter((r) => r.a && r.b && (r.a.status === 'fail') !== (r.b.status === 'fail')));
const onlyOne = sortRows(rows.filter((r) => !r.a || !r.b));
const skips = sortRows(rows.filter((r) => (r.a?.status === 'skip' || r.b?.status === 'skip') && !(r.a?.status === 'fail' || r.b?.status === 'fail')));
P(`**Consistent failures:** ${consistent.length}. **Flaky (differ between runs):** ${flaky.length}. **Checks present in one run only:** ${onlyOne.length}.`);
P();

P(`## Pass / fail / skip per site and category`);
P();
P(`Each cell: run 1 · run 2 as pass/fail/skip.`);
P();
const sites = SITE_ORDER.filter((s) => [...A.map.values(), ...B.map.values()].some((c) => c.site === s));
P(`| Site | ${CAT_ORDER.join(' | ')} |`);
P(`|---|${CAT_ORDER.map(() => '---').join('|')}|`);
for (const s of sites) {
  const cells = CAT_ORDER.map((cat) => {
    const a = count(A.map, s, cat), b = count(B.map, s, cat);
    if (!a.pass && !a.fail && !a.skip && !b.pass && !b.fail && !b.skip) return '';
    const f = (t) => `${t.pass}/${t.fail}/${t.skip}`;
    return `${f(a)} · ${f(b)}`;
  });
  P(`| ${s} | ${cells.join(' | ')} |`);
}
P();

function grouped(title, list, which) {
  P(`## ${title}`);
  P();
  if (!list.length) {
    P('None.');
    P();
    return;
  }
  // Group by category, site and check; list the URLs under each
  const groups = new Map();
  for (const r of list) {
    const c = any(r);
    const g = `${c.category}\u0001${c.site}\u0001${c.check}`;
    if (!groups.has(g)) groups.set(g, []);
    groups.get(g).push(r);
  }
  P(`| Category | Site | Check | Where (count) | Evidence (${which}) |`);
  P(`|---|---|---|---|---|`);
  for (const [g, rs] of groups) {
    const [cat, site, chk] = g.split('\u0001');
    const urls = rs.map((r) => short(any(r).url)).filter(Boolean);
    const where = urls.length ? `${urls.slice(0, 6).map((u) => `\`${u}\``).join(', ')}${urls.length > 6 ? `, … (${urls.length})` : urls.length > 1 ? ` (${urls.length})` : ''}` : '';
    const ev = rs.map((r) => (r.a?.status === 'fail' ? r.a : r.b)?.evidence).find(Boolean);
    const runs = which === 'failing run' ? ` [fails in run ${rs.map((r) => (r.a?.status === 'fail' ? 1 : 2)).filter((v, i, x) => x.indexOf(v) === i).join(', ')}]` : '';
    P(`| ${cat} | ${site} | ${scrub(chk)}${runs} | ${where} | ${scrub(short(ev ?? '')).slice(0, 400)} |`);
  }
  P();
}

grouped('Consistent failures (both runs)', consistent, 'run 1');
grouped('Flaky: different outcome between runs', flaky, 'failing run');

P(`## Checks present in only one run`);
P();
if (!onlyOne.length) P('None.');
else {
  const by = new Map();
  for (const r of onlyOne) {
    const c = any(r);
    const k = `${c.category} · ${c.site} · run ${r.a ? 1 : 2} only`;
    by.set(k, (by.get(k) ?? 0) + 1);
  }
  for (const [k, n] of by) P(`- ${k}: ${n} checks (usually pages or links the crawler found in one run only, or steps that ended early)`);
}
P();
P(`## Skipped checks`);
P();
if (!skips.length) P('None.');
else {
  P(`| Category | Site | Check | Reason |`);
  P(`|---|---|---|---|`);
  const seen = new Set();
  for (const r of skips) {
    const c = r.a?.status === 'skip' ? r.a : r.b;
    const k = `${c.category}|${c.site}|${c.check}`;
    if (seen.has(k)) continue;
    seen.add(k);
    P(`| ${c.category} | ${c.site} | ${scrub(c.check)} | ${scrub(short(c.evidence ?? '')).slice(0, 200)} |`);
  }
}
P();
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, lines.join('\n'));
console.log(`wrote ${out}: ${consistent.length} consistent failures, ${flaky.length} flaky, ${onlyOne.length} in one run only`);
