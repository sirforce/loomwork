#!/usr/bin/env node
/**
 * Generate a set's video, audio and downloads (spec 059): `samples/tools/sets/<slug>.av.mjs` renders them and
 * this runner records each file in media/generated.json (kind video, audio, document or archive), next to the
 * graphics from generate-graphics.mjs. Run the graphics first: the press kit uses the generated photos.
 *
 *   pnpm samples:graphics halcyon-hart && pnpm samples:av halcyon-hart
 *   pnpm samples:av halcyon-hart --only audio      (video | clips | audio | press)
 *
 * Needs `ffmpeg` with libx264, libvpx-vp9 and the native AAC encoder on the PATH (or FFMPEG=/path/to/ffmpeg).
 * FFmpeg is a build tool here, not a dependency: nothing from it is shipped except the encoded files.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawn } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { SAMPLES_DIR } from './lib/pack.mjs';
import { loadSharp } from './lib/media.mjs';
import { closeExiftool, stampSet } from './lib/metadata.mjs';

const FFMPEG = process.env.FFMPEG || 'ffmpeg';
const AV_FILE = /\.(mp4|webm|m4a|pdf|jpg|png)$/i;

function checkFfmpeg() {
  try {
    const encoders = execFileSync(FFMPEG, ['-hide_banner', '-encoders'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
    const missing = ['libx264', 'libvpx-vp9', ' aac '].filter((e) => !encoders.includes(e));
    if (missing.length) throw new Error(`ffmpeg lacks ${missing.join(', ').trim()}`);
  } catch (e) {
    throw new Error(`generate-av needs ffmpeg with libx264, libvpx-vp9 and aac (${e.message}). Install it, or set FFMPEG.`);
  }
}

/** Run ffmpeg; `input` (a Buffer stream generator) is piped to stdin when given. */
export function ffmpeg(args, { input } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-y', ...args], { stdio: [input ? 'pipe' : 'ignore', 'ignore', 'pipe'] });
    let err = '';
    child.stderr.on('data', (d) => (err += d));
    child.on('error', reject);
    child.on('close', (code) => (code === 0 ? resolve() : reject(new Error(`ffmpeg ${args.join(' ')}\n${err}`))));
    if (input) {
      (async () => {
        for await (const chunk of input()) if (!child.stdin.write(chunk)) await new Promise((r) => child.stdin.once('drain', r));
        child.stdin.end();
      })().catch(reject);
    }
  });
}

export async function generateAv(slug, { only = null, log = console.log } = {}) {
  checkFfmpeg();
  const mediaDir = path.join(SAMPLES_DIR, slug, 'media');
  const file = path.join(SAMPLES_DIR, 'tools', 'sets', `${slug}.av.mjs`);
  if (!fs.existsSync(file)) throw new Error(`No ${path.relative(process.cwd(), file)}`);
  const listFile = path.join(mediaDir, 'generated.json');
  const list = fs.existsSync(listFile) ? JSON.parse(fs.readFileSync(listFile, 'utf8')) : [];
  const register = (entry) => {
    const i = list.findIndex((g) => g.file === entry.file);
    if (i >= 0) list[i] = entry;
    else list.push(entry);
    const size = fs.statSync(path.join(mediaDir, entry.file)).size;
    log(`  ${entry.file} ${(size / 1024).toFixed(0)} KB`);
  };
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), `loomwork-av-${slug}-`));
  try {
    const { default: run } = await import(pathToFileURL(file).href);
    await run({ sharp: await loadSharp(), mediaDir, contentDir: path.join(SAMPLES_DIR, slug, 'content'), tmp, ffmpeg, register, only, log });
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
    fs.writeFileSync(listFile, JSON.stringify(list, null, 2) + '\n');
  }
  log(`✓ ${slug}: audio, video and downloads generated`);
  // Embedded metadata (spec 063): title, comment and copyright atoms (MP4, M4A, WebM), PDF info
  await stampSet(slug, { only: list.filter((g) => AV_FILE.test(g.file)).map((g) => g.file), log });
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const args = process.argv.slice(2);
  const only = args.includes('--only') ? args[args.indexOf('--only') + 1] : null;
  const slugs = args.filter((a, i) => !a.startsWith('--') && args[i - 1] !== '--only');
  if (!slugs.length) {
    console.error('Usage: generate-av.mjs <slug> [--only video|clips|audio|press]');
    process.exit(2);
  }
  for (const slug of slugs) await generateAv(slug, { only });
  await closeExiftool();
}
