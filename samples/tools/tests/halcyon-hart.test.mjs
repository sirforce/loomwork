/**
 * The event-DJ set (spec 059): booking rules in step with the availability collection, media budgets for video,
 * audio and downloads, a seamless hero loop, and the generators' building blocks (PDF, ZIP, synth).
 */
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { SAMPLES_DIR } from '../lib/pack.mjs';
import { MEDIA_BUDGETS, mediaKind } from '../lib/media.mjs';
import { PdfDoc, textWidth } from '../lib/pdf.mjs';
import { zip } from '../lib/zip.mjs';
import { clubScene, LOOP_SECONDS } from '../sets/halcyon-hart/scene.mjs';
import { renderMix, wavBuffer, waveform, chord } from '../sets/halcyon-hart/synth.mjs';

const dir = path.join(SAMPLES_DIR, 'halcyon-hart');
const read = (p) => JSON.parse(fs.readFileSync(path.join(dir, p), 'utf8'));
const media = (f) => path.join(dir, 'media', f);

describe('halcyon-hart: booking form and calendar', () => {
  const booking = read('content/forms/booking.json');
  const availability = read('content/items/availability.json');
  const taken = availability.filter((a) => a.fields.status !== 'hold').map((a) => a.fields.date).sort();

  test('the "check your date" jump lists exactly the booked dates and public events in the CMS', () => {
    const rule = booking.definition.steps[0].next[0];
    assert.equal(rule.goto, 'already_booked');
    assert.deepEqual([...rule.when.value].sort(), taken);
    const branch = booking.settings.pipeline.steps[0].config.paths[0];
    assert.deepEqual([...branch.when.value].sort(), taken);
  });

  test('every public event has its date in the availability list as a gig', () => {
    for (const e of read('content/items/events.json').filter((x) => x.fields.start_date >= '2027')) {
      assert.ok(availability.some((a) => a.fields.date === e.fields.start_date.slice(0, 10) && a.fields.status === 'gig'), e.id);
    }
  });

  test('package prices in the form match the packages collection, add-on prices the add-ons', () => {
    const pkgs = read('content/items/packages.json').map((p) => String(p.fields.price_from)).sort();
    assert.deepEqual(booking.definition.fields.find((f) => f.key === 'package').options.map((o) => o.value).sort(), pkgs);
    const formula = booking.definition.fields.find((f) => f.key === 'estimate').formula;
    for (const a of read('content/items/add-ons.json')) assert.ok(formula.includes(`* ${a.fields.price}`), a.id);
  });
});

describe('halcyon-hart: media', () => {
  const generated = read('media/generated.json');

  test('hero loop: WebM and MP4 at 1080p and 720p, each within 4 MB, with a poster', () => {
    for (const f of ['hero-loop-1080.webm', 'hero-loop-1080.mp4', 'hero-loop-720.webm', 'hero-loop-720.mp4']) {
      const size = fs.statSync(media(f)).size;
      assert.ok(size <= MEDIA_BUDGETS.video, `${f} ${size}`);
      assert.equal(generated.find((g) => g.file === f)?.duration, LOOP_SECONDS);
    }
    assert.ok(fs.existsSync(media('hero-poster.jpg')));
    const webm = fs.readFileSync(media('hero-loop-1080.webm'));
    assert.equal(webm.readUInt32BE(0), 0x1a45dfa3, 'WebM (EBML) header');
    assert.equal(fs.readFileSync(media('hero-loop-1080.mp4')).toString('latin1', 4, 8), 'ftyp');
  });

  test('the hero loop is seamless: the scene at 16 s is the scene at 0 s', () => {
    assert.equal(LOOP_SECONDS >= 12 && LOOP_SECONDS <= 20, true);
    for (const t of [0, 0.25, 3.7]) assert.equal(clubScene(t), clubScene(t + LOOP_SECONDS));
  });

  test('mix previews: AAC in .m4a, 30-90 s, within 1.5 MB, each with a waveform', () => {
    for (const m of read('content/items/mixes.json')) {
      const file = m.fields.audio.replace('media:', '');
      assert.equal(mediaKind(file), 'audio');
      assert.ok(fs.statSync(media(file)).size <= MEDIA_BUDGETS.audio, file);
      assert.ok(m.fields.duration_seconds >= 30 && m.fields.duration_seconds <= 90);
      const levels = m.fields.waveform.split(',').map(Number);
      assert.equal(levels.length, 120);
      assert.ok(levels.every((n) => n >= 0 && n <= 100));
    }
  });

  test('press kit: a PDF and a ZIP of the press photos, listed as generated', () => {
    assert.equal(fs.readFileSync(media('halcyon-hart-press-kit.pdf')).toString('latin1', 0, 5), '%PDF-');
    const z = fs.readFileSync(media('halcyon-hart-press-photos.zip'));
    assert.equal(z.readUInt32LE(0), 0x04034b50);
    for (const f of ['halcyon-hart-press-kit.pdf', 'halcyon-hart-press-photos.zip']) assert.ok(generated.some((g) => g.file === f));
  });
});

describe('sample tools: PDF, ZIP and synth', () => {
  test('PdfDoc writes a valid xref with one object per entry', () => {
    const doc = new PdfDoc({ title: 'T' });
    doc.page().text(40, 40, 'Hello (world) – “quotes”');
    const pdf = doc.build().toString('latin1');
    assert.match(pdf, /^%PDF-1\.4/);
    assert.match(pdf, /\(Hello \\\(world\\\) \\226 \\223quotes\\224\) Tj/);
    const start = Number(/startxref\n(\d+)/.exec(pdf)[1]);
    assert.ok(pdf.slice(start).startsWith('xref'));
    assert.ok(textWidth('WWW', 10) > textWidth('iii', 10));
  });

  test('zip() stores entries with their CRC-32', () => {
    const data = Buffer.from('hello');
    const out = zip([{ name: 'a.txt', data }]);
    assert.equal(out.readUInt32LE(14), zlib.crc32(data));
    assert.equal(out.readUInt32LE(out.length - 22), 0x06054b50);
  });

  test('the synth renders a deterministic, normalised stereo mix', () => {
    const spec = { seconds: 2, bpm: 120, seed: 3, progression: [['A2', 'm7']], parts: { kick: {}, bass: {}, pad: {} } };
    const a = renderMix(spec);
    const b = renderMix(spec);
    assert.deepEqual(a.left.slice(0, 2000), b.left.slice(0, 2000));
    const peak = [...a.left, ...a.right].reduce((m, x) => Math.max(m, Math.abs(x)), 0);
    assert.ok(peak > 0.5 && peak <= 0.9);
    assert.equal(wavBuffer(a).toString('ascii', 0, 4), 'RIFF');
    assert.equal(waveform(a, 10).length, 10);
    assert.deepEqual(chord('A2', 'm7'), [45, 48, 52, 55]);
  });
});
