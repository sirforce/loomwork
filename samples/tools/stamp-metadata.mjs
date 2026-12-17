#!/usr/bin/env node
/**
 * (Re)stamp embedded metadata (spec 063) into every sample set's media and www's own images, from credits.json and
 * generated.json (and website/src/lib/*.generated.json for www). Idempotent: files that are already current are
 * left untouched.
 *
 *   pnpm media:metadata                   every sample set and www
 *   pnpm media:metadata volta www         some of them
 *   pnpm media:metadata --check           report problems, change nothing (exit 1 when there are any)
 *   pnpm media:metadata --force           rewrite even when current
 */
import { listSets } from './lib/pack.mjs';
import { checkSet, checkWebsite, closeExiftool, stampSet, stampWebsite } from './lib/metadata.mjs';

const args = process.argv.slice(2);
const named = args.filter((a) => !a.startsWith('--'));
const targets = named.length ? named : [...listSets(), 'www'];
const force = args.includes('--force');

try {
  if (args.includes('--check')) {
    const problems = [];
    for (const t of targets) problems.push(...(t === 'www' ? await checkWebsite() : await checkSet(t)));
    for (const p of problems) console.error(`  ✗ ${p}`);
    console.log(problems.length ? `${problems.length} metadata problems` : '✓ every media file carries its metadata');
    process.exitCode = problems.length ? 1 : 0;
  } else {
    for (const t of targets) {
      if (t === 'www') await stampWebsite({ force });
      else await stampSet(t, { force });
    }
  }
} finally {
  await closeExiftool();
}
