#!/usr/bin/env node
/**
 * Record and compose the marketing videos. See README.md.
 *
 *   node run.mjs                 # record + compose every video (01–07, then the 08 reel)
 *   node run.mjs 02 05           # just these
 *   node run.mjs --compose-only  # rebuild the published files from the last recordings in .work/
 *   node run.mjs --record-only
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { SCRIPTS_DIR, VIDEOS_DIR, WORK_DIR } from './lib/config.mjs';
import { newBrowser, newContext } from './lib/browser.mjs';
import { session, endSessions } from './lib/session.mjs';
import { Recorder } from './lib/recorder.mjs';
import { buildMaster, compose, joinMasters } from './lib/compose.mjs';
import { scrub } from './lib/secrets.mjs';

const args = process.argv.slice(2);
const only = args.filter((a) => /^\d\d$/.test(a));
const composeOnly = args.includes('--compose-only');
const recordOnly = args.includes('--record-only');

const flowFiles = readdirSync(resolve(SCRIPTS_DIR, 'flows'))
  .filter((f) => /^\d\d-.*\.mjs$/.test(f))
  .sort();
const flows = [];
for (const f of flowFiles) flows.push(await import(pathToFileURL(resolve(SCRIPTS_DIR, 'flows', f)).href));
const selected = flows.filter((f) => !only.length || only.includes(f.video.id));

const browser = await newBrowser();
const summary = [];
let failed = false;
try {
  for (const flow of selected) {
    const v = flow.video;
    const work = resolve(WORK_DIR, v.dir);
    mkdirSync(work, { recursive: true });
    const out = resolve(VIDEOS_DIR, v.dir);
    try {
      if (flow.reel) {
        if (recordOnly) continue;
        // The overview reel is cut from the other videos' highlights
        const { segments, captions, cursor } = flow.reel(WORK_DIR);
        const master = joinMasters(segments, resolve(work, 'master.mp4'));
        const res = await compose(browser, v, master, captions, {
          outDir: out,
          workDir: work,
          posterAt: flow.posterAt?.(captions),
          cursor,
        });
        summary.push({ v, res });
        continue;
      }
      let timeline;
      if (!composeOnly) {
        console.log(`● recording ${v.dir}`);
        const s = await session(flow.who ?? 'admin');
        const ctx = await newContext(browser, { storageState: s.state, ...(flow.contextOptions ?? {}) });
        await Recorder.prepare(ctx);
        const page = await ctx.newPage();
        const rec = new Recorder(page, work, { id: v.id, dir: v.dir });
        try {
          await flow.record({ rec, page, ctx, api: s.api, browser });
        } catch (e) {
          await page.screenshot({ path: resolve(work, 'error.png') }).catch(() => {});
          throw e;
        } finally {
          if (rec.cdp) timeline = await rec.stop();
          await ctx.close();
        }
        if (timeline) buildMaster(timeline, work);
      }
      if (recordOnly) continue;
      timeline ??= JSON.parse(readFileSync(resolve(work, 'timeline.json'), 'utf8'));
      const master = resolve(work, 'master.mp4');
      if (!existsSync(master)) buildMaster(timeline, work);
      console.log(`● composing ${v.dir}`);
      const res = await compose(browser, v, master, timeline.captions, {
        outDir: out,
        workDir: work,
        posterAt: timeline.poster,
        cursor: timeline.cursor,
      });
      summary.push({ v, res });
    } catch (e) {
      failed = true;
      console.error(`✗ ${v.dir}: ${scrub(e?.stack ?? e)}`);
    }
  }
} finally {
  await endSessions();
  await browser.close();
}

for (const { v, res } of summary) {
  for (const r of res) console.log(`${v.dir}  ${r.format.padEnd(5)} ${r.duration.toFixed(1)} s  ${(r.bytes / 1e6).toFixed(1)} MB`);
}
writeFileSync(
  resolve(WORK_DIR, 'last-run.json'),
  JSON.stringify(
    summary.map(({ v, res }) => ({ dir: v.dir, res: res.map((r) => ({ format: r.format, duration: r.duration, bytes: r.bytes })) })),
    null,
    1,
  ),
);
process.exit(failed ? 1 : 0);
