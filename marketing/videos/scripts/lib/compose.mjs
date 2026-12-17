/**
 * Turns a recording (frames + timeline.json) into the published files:
 *   <topic>-16x9.mp4, <topic>-1x1.mp4, <topic>-9x16.mp4, poster.jpg, captions.srt
 * H.264 (High, yuv420p), silent AAC track, +faststart, capped bitrate so a 90 s video stays well under 25 MB.
 */
import { spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { FPS } from './config.mjs';
import { FORMATS, VIDEO_BOX, captionHtml, endCardHtml, frameHtml, renderPng, titleCardHtml } from './cards.mjs';

export const TITLE_SECONDS = 3.5;
export const END_SECONDS = 4;
const FADE = 0.35;
/** The poster is taken this long after the marked moment, once that moment's caption has faded in. */
export const POSTER_DELAY = 1.5;

function ffmpeg(args, label) {
  const r = spawnSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', ...args], { stdio: ['ignore', 'inherit', 'inherit'] });
  if (r.status !== 0) throw new Error(`ffmpeg failed: ${label}`);
}

export function probeDuration(file) {
  const r = spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file]);
  return Number(String(r.stdout).trim());
}

/** Frames (variable timing) → a constant-frame-rate 1920×1080 master, near-lossless. */
export function buildMaster(timeline, workDir) {
  const list = resolve(workDir, 'frames.ffconcat');
  const f = timeline.frames;
  if (!f.length) throw new Error('no frames recorded');
  const lines = ['ffconcat version 1.0'];
  for (let i = 0; i < f.length; i++) {
    const start = i === 0 ? 0 : f[i].t;
    const end = i + 1 < f.length ? f[i + 1].t : timeline.duration;
    lines.push(`file '${f[i].file}'`, `duration ${Math.max(0.001, end - start).toFixed(4)}`);
  }
  lines.push(`file '${f.at(-1).file}'`);
  writeFileSync(list, lines.join('\n'));
  const out = resolve(workDir, 'master.mp4');
  ffmpeg(
    [
      '-f',
      'concat',
      '-safe',
      '0',
      '-i',
      list,
      '-vf',
      `fps=${FPS},scale=1920:1080:flags=lanczos,format=yuv420p`,
      '-c:v',
      'libx264',
      '-preset',
      'fast',
      '-crf',
      '12',
      '-t',
      timeline.duration.toFixed(3),
      out,
    ],
    'master',
  );
  return out;
}

/** Cut segments out of masters and join them into one master (the overview reel). */
export function joinMasters(segments, out) {
  const args = [];
  segments.forEach((s) => args.push('-ss', s.start.toFixed(3), '-t', (s.end - s.start).toFixed(3), '-i', s.master));
  const chains = segments.map((_, i) => `[${i}:v]fps=${FPS},setpts=PTS-STARTPTS,format=yuv420p[s${i}]`).join(';');
  const filter = `${chains};${segments.map((_, i) => `[s${i}]`).join('')}concat=n=${segments.length}:v=1:a=0[v]`;
  ffmpeg([...args, '-filter_complex', filter, '-map', '[v]', '-c:v', 'libx264', '-preset', 'fast', '-crf', '12', out], 'join');
  return out;
}

const srtTime = (t) => {
  const ms = Math.max(0, Math.round(t * 1000));
  const h = Math.floor(ms / 3600000),
    m = Math.floor((ms % 3600000) / 60000),
    s = Math.floor((ms % 60000) / 1000);
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')},${String(ms % 1000).padStart(3, '0')}`;
};

export function srt(video, captions, mainDuration) {
  const cues = [{ start: 0, end: TITLE_SECONDS, text: `${video.title}\n${video.subtitle}` }];
  for (const c of captions) cues.push({ start: TITLE_SECONDS + c.start, end: TITLE_SECONDS + c.end, text: c.text.replace(' — ', '\n') });
  const t = TITLE_SECONDS + mainDuration;
  cues.push({ start: t, end: t + END_SECONDS, text: 'Loomwork — open-source headless CMS\nloomwork.link' });
  return cues.map((c, i) => `${i + 1}\n${srtTime(c.start)} --> ${srtTime(c.end)}\n${c.text}\n`).join('\n');
}

/**
 * @param video { id, slug, kicker, title, subtitle, formats? }
 * @param captions [{ start, end, text, step? }] on the master's clock
 */
/**
 * The vertical cut shows a 1280×1080 window of the 1920×1080 recording that pans to follow the cursor (with a
 * dead zone, so it only moves when the cursor nears an edge). Written as ffmpeg sendcmd commands for crop.
 */
function cropCommands(cursor = [], duration, cw, file) {
  const scale = 1920 / 1280; // CSS px → master px
  const step = 1 / 15;
  let left = (1920 - cw) / 2;
  let i = 0;
  let cx = 960;
  const lines = [];
  for (let t = 0; t <= duration + step; t += step) {
    while (i < cursor.length && cursor[i].t <= t) cx = cursor[i++].x * scale;
    let want = left;
    if (cx < left + cw * 0.2) want = cx - cw * 0.2;
    else if (cx > left + cw * 0.8) want = cx - cw * 0.8;
    want = Math.min(1920 - cw, Math.max(0, want));
    left += (want - left) * 0.1;
    lines.push(`${t.toFixed(3)} crop x ${Math.round(left)};`);
  }
  writeFileSync(file, lines.join('\n'));
}

export async function compose(browser, video, master, captions, { outDir, workDir, posterAt, cursor }) {
  mkdirSync(outDir, { recursive: true });
  const cardsDir = resolve(workDir, 'cards');
  mkdirSync(cardsDir, { recursive: true });
  const D = probeDuration(master);
  const total = TITLE_SECONDS + D + END_SECONDS;
  const caps = captions.filter((c) => c.end - c.start > 0.3 && c.start < D).map((c) => ({ ...c, end: Math.min(c.end, D) }));
  const results = [];

  for (const format of video.formats ?? ['16x9', '1x1', '9x16']) {
    const { width: W, height: H } = FORMATS[format];
    const png = (name) => resolve(cardsDir, `${format}-${name}.png`);
    await renderPng(browser, format, titleCardHtml(format, video), png('title'));
    await renderPng(browser, format, endCardHtml(format), png('end'));
    if (format !== '16x9') await renderPng(browser, format, frameHtml(format, video), png('frame'));
    for (let i = 0; i < caps.length; i++) await renderPng(browser, format, captionHtml(format, caps[i].text, caps[i]), png(`cap${i}`));

    const inputs = [
      '-loop',
      '1',
      '-framerate',
      String(FPS),
      '-t',
      String(TITLE_SECONDS),
      '-i',
      png('title'),
      '-i',
      master,
      '-loop',
      '1',
      '-framerate',
      String(FPS),
      '-t',
      String(END_SECONDS),
      '-i',
      png('end'),
    ];
    let n = 3;
    const parts = [];
    let cur;
    if (format === '16x9') {
      parts.push(`[1:v]setpts=PTS-STARTPTS,format=yuv420p[m0]`);
      cur = 'm0';
    } else {
      const box = VIDEO_BOX[format];
      inputs.push('-loop', '1', '-framerate', String(FPS), '-t', D.toFixed(3), '-i', png('frame'));
      const bg = n++;
      let crop = '';
      if (box.crop) {
        const cmds = resolve(workDir, `crop-${format}.txt`);
        cropCommands(cursor, D, box.crop.width, cmds);
        crop = `sendcmd=f='${cmds}',crop=${box.crop.width}:${box.crop.height}:x=${(1920 - box.crop.width) / 2}:y=0,`;
      }
      parts.push(
        `[1:v]setpts=PTS-STARTPTS,${crop}scale=${box.width}:${box.height}:flags=lanczos[sv]`,
        `[${bg}:v][sv]overlay=${box.x}:${box.y}:shortest=1,format=yuv420p[m0]`,
      );
      cur = 'm0';
    }
    caps.forEach((c, i) => {
      inputs.push('-loop', '1', '-framerate', String(FPS), '-t', (c.end + FADE).toFixed(3), '-i', png(`cap${i}`));
      const k = n++;
      const fin = Math.max(0, c.start);
      parts.push(
        `[${k}:v]format=rgba,fade=in:st=${fin.toFixed(3)}:d=${FADE}:alpha=1,fade=out:st=${Math.max(fin + FADE, c.end - FADE).toFixed(3)}:d=${FADE}:alpha=1[c${i}]`,
      );
      parts.push(`[${cur}][c${i}]overlay=0:0:eof_action=pass:enable='between(t,${fin.toFixed(3)},${c.end.toFixed(3)})'[m${i + 1}]`);
      cur = `m${i + 1}`;
    });
    parts.push(`[0:v]format=yuv420p,fade=out:st=${(TITLE_SECONDS - FADE).toFixed(2)}:d=${FADE}[t]`);
    parts.push(`[2:v]format=yuv420p,fade=in:st=0:d=${FADE}[e]`);
    parts.push(`[${cur}]fade=in:st=0:d=${FADE},format=yuv420p[mm]`);
    parts.push(`[t][mm][e]concat=n=3:v=1:a=0,setsar=1[v]`);
    inputs.push('-f', 'lavfi', '-t', total.toFixed(3), '-i', 'anullsrc=r=48000:cl=stereo');
    const audio = n++;
    const file = resolve(outDir, `${video.slug}-${format}.mp4`);
    const rate = format === '16x9' ? ['-maxrate', '2400k', '-bufsize', '4800k'] : ['-maxrate', '1800k', '-bufsize', '3600k'];
    ffmpeg(
      [
        ...inputs,
        '-filter_complex',
        parts.join(';'),
        '-map',
        '[v]',
        '-map',
        `${audio}:a`,
        '-c:v',
        'libx264',
        '-preset',
        'slow',
        '-crf',
        '23',
        ...rate,
        '-profile:v',
        'high',
        '-pix_fmt',
        'yuv420p',
        '-r',
        String(FPS),
        '-c:a',
        'aac',
        '-b:a',
        '48k',
        '-shortest',
        '-movflags',
        '+faststart',
        '-metadata',
        `title=${video.title} · Loomwork`,
        '-metadata',
        'artist=Loomwork',
        '-metadata',
        'comment=Open-source headless CMS · https://loomwork.link',
        file,
      ],
      `${video.slug} ${format}`,
    );
    results.push({ format, file, width: W, height: H, duration: probeDuration(file), bytes: statSync(file).size });
  }

  const main = results.find((r) => r.format === '16x9');
  if (main)
    ffmpeg(
      [
        '-ss',
        (TITLE_SECONDS + Math.min(D - 0.5, (posterAt ?? D / 2) + POSTER_DELAY)).toFixed(2),
        '-i',
        main.file,
        '-frames:v',
        '1',
        '-q:v',
        '3',
        resolve(outDir, 'poster.jpg'),
      ],
      'poster',
    );
  writeFileSync(resolve(outDir, 'captions.srt'), srt(video, caps, D));
  return results;
}
