#!/usr/bin/env node
/**
 * The website's copies of the marketing videos (www.loomwork.link serves them as CMS media from the loomwork-site
 * sample set): the 16:9 cut of each video re-encoded for the web, and its poster.
 *
 *   pnpm marketing:web-cuts            all thirteen
 *   pnpm marketing:web-cuts 03 08      some of them
 *
 * Video: 1280×720 H.264 High, CRF 27, no audio track (the cuts are silent), +faststart, each within the samples'
 * 4 MB video budget. Poster: 1280×720 progressive JPEG. Writes samples/loomwork-site/media/video-<topic>.mp4 and
 * video-<topic>-poster.jpg and records duration and size in that folder's generated.json (then run
 * `pnpm media:metadata loomwork-site` to stamp the embedded metadata). The 1:1 and 9:16 cuts stay out.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const VIDEOS = path.join(ROOT, 'marketing/videos');
const OUT = path.join(ROOT, 'samples/loomwork-site/media');
const BUDGET = 4 * 1024 * 1024;
const SOURCE = 'marketing/videos (pnpm marketing:videos), web cut by pnpm marketing:web-cuts';

/** Alt text of each video and poster: what is on screen, for the media library and the embedded metadata. */
export const WEB_CUTS = [
  { dir: '01-edit-page', topic: 'edit-page', title: 'Change a page, see the site update', alt: 'Screen recording: editing a page in the Loomwork Admin UI, its SEO preview, and the Next.js site updating after Save (silent, captioned)' },
  { dir: '02-blogging', topic: 'blogging', title: 'Write, illustrate, publish, share', alt: 'Screen recording: editing a blog post and its featured image in the Loomwork Admin UI, then the post on the site with its share bar and lightbox (silent, captioned)' },
  { dir: '03-forms', topic: 'forms', title: 'Forms with logic, and a pipeline behind them', alt: 'Screen recording: building a catering form with steps and a live estimate, its processing pipeline, a submission on the Nuxt site and the entry in the inbox (silent, captioned)' },
  { dir: '04-shopping', topic: 'shopping', title: 'A catalog, a cart and hosted checkout', alt: 'Screen recording: a product with variants in the Loomwork catalog, the commerce settings, and the cart on a demo store site (silent, captioned)' },
  { dir: '05-site-settings', topic: 'site-settings', title: 'Theme, banners and social, without a developer', alt: 'Screen recording: theme presets with a live light and dark preview and a contrast fix, a scheduled banner, and social links in the Loomwork Admin UI (silent, captioned)' },
  { dir: '06-media', topic: 'media', title: 'A media library that feeds every site', alt: 'Screen recording: uploading to the Loomwork media library, then a gallery and its lightbox on the Astro demo site (silent, captioned)' },
  { dir: '07-trust-operations', topic: 'trust-operations', title: 'Audit, roles, backups and a safe demo login', alt: 'Screen recording: the Loomwork audit log, roles per environment, backups and export, a sample import dry run and the read-only demo login (silent, captioned)' },
  { dir: '08-overview-reel', topic: 'overview-reel', title: 'One CMS behind seven very different sites', alt: 'Screen recording: highlights of the Loomwork Admin UI and seven demo sites, from page editing to forms, shopping, theming, media and the audit log (silent, captioned)' },
  { dir: '09-content-model', topic: 'content-model', title: 'Shape your content model without losing content', alt: 'Screen recording: the content model in the Loomwork Admin UI: adding a field, removing one that pages use, the review of the save, putting it back, and history compared and restored (silent, captioned)' },
  { dir: '10-form-endings-uploads', topic: 'form-endings-uploads', title: 'Forms that take files, and end with something useful', alt: 'Screen recording: a form with a file field and an ending that uses the visitor’s answers, a PDF uploaded on a site, and the entry with its file in the Loomwork inbox (silent, captioned)' },
  { dir: '11-version-history', topic: 'version-history', title: 'Version history: compare and restore', alt: 'Screen recording: the History tab of a page in the Loomwork Admin UI: the list of versions, one read in full, two compared in words, and a version restored as a draft (silent, captioned)' },
  { dir: '12-schedule-publish', topic: 'schedule-publish', title: 'Schedule a publish', alt: 'Screen recording: scheduling a page in the Loomwork Admin UI with a date, a time and a time zone, the list of everything scheduled, and the schedule after the job worker ran it (silent, captioned)' },
  { dir: '13-preview-links', topic: 'preview-links', title: 'Preview links for reviewers', alt: 'Screen recording: making preview links in the Loomwork Admin UI, the preview page a reviewer opens with the draft as text, a response sent, and the response shown in the editor (silent, captioned)' },
];

const probe = (file) => {
  const out = execFileSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height:format=duration', '-of', 'json', file], { encoding: 'utf8' });
  const j = JSON.parse(out);
  return { width: j.streams[0].width, height: j.streams[0].height, duration: Math.round(Number(j.format.duration)) };
};

function encode(cut) {
  const src = path.join(VIDEOS, cut.dir, `${cut.topic}-16x9.mp4`);
  const video = path.join(OUT, `video-${cut.topic}.mp4`);
  const poster = path.join(OUT, `video-${cut.topic}-poster.jpg`);
  for (const crf of [27, 29, 31]) {
    execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', src, '-vf', 'scale=1280:720:flags=lanczos', '-c:v', 'libx264', '-preset', 'slower', '-crf', String(crf), '-profile:v', 'high', '-pix_fmt', 'yuv420p', '-an', '-movflags', '+faststart', video]);
    if (fs.statSync(video).size <= BUDGET) break;
  }
  if (fs.statSync(video).size > BUDGET) throw new Error(`${path.basename(video)} is over 4 MB`);
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', path.join(VIDEOS, cut.dir, 'poster.jpg'), '-vf', 'scale=1280:720:flags=lanczos', '-q:v', '5', poster]);
  return { video: path.basename(video), poster: path.basename(poster), ...probe(video) };
}

function main(only) {
  const file = path.join(OUT, 'generated.json');
  const generated = JSON.parse(fs.readFileSync(file, 'utf8'));
  for (const cut of WEB_CUTS.filter((c) => !only.length || only.includes(c.dir.slice(0, 2)))) {
    const r = encode(cut);
    const entries = [
      { file: r.video, kind: 'video', title: cut.title, alt: cut.alt, duration: r.duration, width: r.width, height: r.height, source: SOURCE },
      { file: r.poster, kind: 'video-poster', title: cut.title, alt: `Still from the video “${cut.title}”, with its on-screen caption`, width: r.width, height: r.height, source: SOURCE },
    ];
    for (const e of entries) {
      const i = generated.findIndex((g) => g.file === e.file);
      if (i >= 0) generated[i] = e;
      else generated.push(e);
    }
    const mb = (fs.statSync(path.join(OUT, r.video)).size / 1048576).toFixed(1);
    console.log(`✓ ${r.video}: ${r.width}×${r.height}, ${r.duration} s, ${mb} MB; ${r.poster}`);
  }
  fs.writeFileSync(file, `${JSON.stringify(generated, null, 2)}\n`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) main(process.argv.slice(2));
