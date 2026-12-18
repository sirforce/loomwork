#!/usr/bin/env node
/**
 * Render the loomwork.link marketing graphics: hero, feature illustrations,
 * architecture and forms-pipeline diagrams, "how it works" steps and framework
 * badges. Light and dark variants. Text is drawn as paths from the self-hosted
 * brand fonts (Space Grotesk, Inter), so the output is the same on every machine.
 *
 *   pnpm --filter website graphics            → website/public/images/**
 *   node website/scripts/render-graphics.mjs --list   print the manifest only
 *
 * Writes for each graphic: <name>-<theme>.svg (text as paths) and <name>-<theme>.webp,
 * and copies the diagrams and hero as PNG into marketing/assets/diagrams/.
 * Also writes website/src/lib/images.generated.json, read by src/lib/images.ts.
 */
import { mkdirSync, writeFileSync, copyFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { WEBSITE, ROOT, THEMES, need, text, paragraph, measure, rect, circle, card, pill, pillWidth, arrow, elbow, mark, weave, threads, svg, wrap } from './lib/draw.mjs';

const OUT = join(WEBSITE, 'public', 'images');
const MARKETING = join(ROOT, 'marketing', 'assets', 'diagrams');

// ---------------------------------------------------------------------------------------------
// Small building blocks
// ---------------------------------------------------------------------------------------------

/** A window frame (browser or app) with three dots and an optional address. */
function windowFrame(th, x, y, w, h, { title, url } = {}) {
  let s = card(th, x, y, w, h, { r: 16 });
  s += `<path d="M${x} ${y + 44}h${w}" stroke="${th.border}" stroke-width="1.5"/>`;
  s += [0, 1, 2].map((i) => circle(x + 24 + i * 18, y + 22, 5.5, [th.red, th.amber, th.green][i], 'opacity="0.85"')).join('');
  if (url) {
    s += rect(x + 90, y + 11, w - 120, 22, { r: 11, fill: th.sunken });
    s += text(url, x + 104, y + 27, 13, th.muted, { font: 'medium' });
  }
  if (title) s += text(title, x + 90, y + 28, 15, th.text, { font: 'bold' });
  return s;
}

/** Lines of placeholder text (rounded bars). */
const bars = (th, x, y, widths, { gap = 16, h = 8, color } = {}) =>
  widths.map((w, i) => rect(x, y + i * gap, w, h, { r: h / 2, fill: color ?? th.border })).join('');

/** A field row: label on the left, a typed chip on the right. */
function fieldRow(th, x, y, w, label, type, color) {
  return rect(x, y, w, 40, { r: 10, fill: th.sunken }) +
    text(label, x + 16, y + 26, 16, th.text, { font: 'medium' }) +
    pill(th, type, x + w - pillWidth(type, 13, 'bold', 10) / 2 - 10, y + 20, { size: 13, padX: 10, fill: color === 'saffron' ? th.saffronSoft : th.indigoSoft, color: color === 'saffron' ? (th.name === 'dark' ? th.saffron : '#8A5A12') : th.indigo });
}

/** A titled caption at the bottom-left of a feature illustration. */
const kicker = (th, label, x, y) => text(label.toUpperCase(), x, y, 14, th.muted, { font: 'bold', spacing: 1.5 });
const kickerWidth = (label) => measure(label.toUpperCase(), 14, 'bold') + 1.5 * label.length;
/** Caption under a feature illustration: KICKER, then a sentence. */
const caption = (th, label, sub, x, y) => kicker(th, label, x, y) + text(sub, x + kickerWidth(label) + 28, y, 16, th.muted, { font: 'medium' });

/** Code block: lines of [text, color] tokens. */
function code(th, x, y, w, lines, { size = 15, title } = {}) {
  const lh = size * 1.65;
  const h = lines.length * lh + (title ? 64 : 36);
  let s = rect(x, y, w, h, { r: 14, fill: th.name === 'dark' ? '#0F1124' : '#1B1E36' });
  let yy = y + 30;
  if (title) {
    s += text(title, x + 20, y + 30, 13, '#B4B8CC', { font: 'bold', spacing: 1 });
    yy += 28;
  }
  for (const line of lines) {
    let xx = x + 20;
    for (const [t, c] of line) {
      const col = { k: '#8A97FF', s: '#F2B654', p: '#E4E6F2', m: '#7D83A6', g: '#4ACB83' }[c] ?? c;
      s += text(t, xx, yy, size, col, { font: 'medium' });
      xx += measure(t, size, 'medium');
    }
    yy += lh;
  }
  return { s, h };
}

// ---------------------------------------------------------------------------------------------
// Hero: threads woven into structured content, delivered to every screen
// ---------------------------------------------------------------------------------------------
function hero(th) {
  const W = 1600, H = 1000;
  let s = threads(th, W, H, { opacity: 0.05 });
  // The loom: a woven panel whose weft threads are entries
  const lx = 120, ly = 220, lw = 620, lh = 560;
  s += card(th, lx - 40, ly - 80, lw + 80, lh + 160, { r: 28 });
  s += text('Content model', lx, ly - 34, 22, th.text, { font: 'display' });
  s += text('warp', lx + lw, ly - 34, 16, th.indigo, { font: 'bold', anchor: 'end' });
  s += weave(th, lx, ly, lw, lh, { cols: 8, rows: 7, thread: 30, weftColors: [th.saffron, th.saffron, th.indigo === '#3B4CCA' ? '#F0C07A' : '#C99543'], gapColor: th.surface });
  s += text('Entries', lx, ly + lh + 52, 22, th.text, { font: 'display' });
  s += text('weft', lx + lw, ly + lh + 52, 16, th.name === 'dark' ? th.saffron : '#8A5A12', { font: 'bold', anchor: 'end' });

  // Threads leaving the loom towards the channels
  const outs = [
    { y: 190, label: 'Website', sub: 'Next.js, Astro, Nuxt, SvelteKit, .NET' },
    { y: 420, label: 'App', sub: 'Any HTTP client' },
    { y: 650, label: 'AI agents', sub: 'MCP server' },
  ];
  const sx = lx + lw + 40;
  outs.forEach((o, i) => {
    const ty = o.y + 80;
    const from = ly + 70 + i * 200;
    void 0;
    const c = i === 1 ? th.indigo : th.saffron;
    s += `<path d="M${sx} ${from}C${sx + 150} ${from}, ${1000 - 150} ${ty}, ${1000} ${ty}" fill="none" stroke="${c}" stroke-width="10" stroke-linecap="round" opacity="0.9"/>`;
    s += circle(1000, ty, 12, c);
  });

  // Channel cards
  // 1. Website
  let x = 1030, y = outs[0].y;
  s += windowFrame(th, x, y, 460, 170, { url: 'coffee.loomwork.link' });
  s += rect(x + 20, y + 62, 170, 90, { r: 10, fill: th.saffronSoft });
  s += mark(th, x + 80, y + 82, 50);
  s += text('Small-batch coffee', x + 210, y + 84, 18, th.text, { font: 'display' });
  s += bars(th, x + 210, y + 100, [210, 180, 120], { gap: 16 });
  // 2. App (phone)
  y = outs[1].y;
  s += card(th, x, y, 460, 170, { r: 16 });
  s += rect(x + 24, y + 18, 80, 134, { r: 16, fill: th.sunken, stroke: th.border, sw: 1.5 });
  s += rect(x + 36, y + 36, 56, 34, { r: 6, fill: th.indigoSoft });
  s += bars(th, x + 36, y + 84, [56, 44, 50, 30], { gap: 14, h: 6 });
  s += text('GET /v2/pages/home/home/', x + 130, y + 58, 17, th.indigo, { font: 'bold' });
  s += paragraph('JSON for every page, post and collection, cached at the edge.', x + 130, y + 90, 16, 300, th.muted, { lineHeight: 24 });
  // 3. Agents
  y = outs[2].y;
  s += card(th, x, y, 460, 170, { r: 16 });
  s += rect(x + 24, y + 24, 300, 46, { r: 14, fill: th.sunken });
  s += text('Draft a post about cold brew', x + 42, y + 53, 16, th.text, { font: 'medium' });
  s += rect(x + 136, y + 86, 300, 60, { r: 14, fill: th.indigoSoft });
  s += text('create_draft: post saved', x + 154, y + 112, 15, th.indigo, { font: 'bold' });
  s += text('Waiting for your review', x + 154, y + 133, 14, th.muted, { font: 'medium' });

  // Labels
  outs.forEach((o, i) => {
    const yy = o.y;
    s += text(o.label, 1030, yy - 16, 20, th.text, { font: 'display' });
    s += text(o.sub, 1490, yy - 16, 15, th.muted, { font: 'medium', anchor: 'end' });
  });
  s += text('Model once. Deliver everywhere.', 1030, 892, 26, th.text, { font: 'display' });
  s += rect(1030, 912, 64, 6, { r: 3, fill: th.saffron });
  return svg(W, H, s, { title: 'Illustration: a content model woven like cloth on a loom, its threads running out to a website, an app and an AI agent', bg: th.bg });
}

// ---------------------------------------------------------------------------------------------
// Feature illustrations (1200×800)
// ---------------------------------------------------------------------------------------------
const FW = 1200, FH = 800;

function featureContentModeling(th) {
  let s = threads(th, FW, FH);
  // Schema card
  s += card(th, 80, 110, 470, 560, { accent: th.indigo });
  s += text('Page type', 112, 166, 15, th.muted, { font: 'bold', spacing: 1 });
  s += text('Product', 112, 206, 32, th.text, { font: 'display' });
  const fields = [['Name', 'short_text'], ['Hero image', 'media', 's'], ['Tasting notes', 'short_text ×n'], ['Sections', 'component_picker', 's'], ['Brew guides', 'reference'], ['Price', 'number']];
  fields.forEach(([l, t, c], i) => (s += fieldRow(th, 112, 240 + i * 62, 406, l, t, c ? 'saffron' : 'indigo')));
  // Threads from fields to entry
  fields.forEach((_, i) => {
    const y1 = 260 + i * 62;
    const y2 = 250 + i * 60;
    s += `<path d="M550 ${y1}C620 ${y1}, 600 ${y2}, 670 ${y2}" fill="none" stroke="${i % 2 ? th.indigo : th.saffron}" stroke-width="5" stroke-linecap="round" opacity="0.8"/>`;
  });
  // Entry card
  s += card(th, 670, 110, 450, 560);
  s += rect(700, 140, 390, 170, { r: 12, fill: th.saffronSoft });
  s += weave(th, 830, 165, 130, 120, { cols: 4, rows: 4, thread: 16, gapColor: th.saffronSoft });
  s += text('Guji Highlands', 700, 350, 28, th.text, { font: 'display' });
  ['jasmine', 'bergamot', 'white peach'].reduce((xx, t) => {
    const w = pillWidth(t, 14, 'bold', 12);
    s += pill(th, t, xx + w / 2, 386, { size: 14, padX: 12 });
    return xx + w + 10;
  }, 700);
  s += bars(th, 700, 420, [380, 360, 300], { gap: 20, h: 9 });
  s += rect(700, 492, 390, 56, { r: 10, fill: th.sunken });
  s += text('Pour-over  ·  Inverted press', 718, 527, 16, th.indigo, { font: 'bold' });
  s += text('$21 · 340 g', 700, 600, 24, th.text, { font: 'display' });
  s += caption(th, 'Content modeling', 'Page types, components, repeaters, references', 80, 740);
  return svg(FW, FH, s, { title: 'Illustration: a Product page type with typed fields, woven into a finished product entry', bg: th.bg });
}

function featureEnvironments(th) {
  let s = threads(th, FW, FH);
  s += card(th, 70, 90, 1060, 600, { r: 24 });
  s += mark(th, 104, 122, 44);
  s += text('Tenant', 166, 142, 14, th.muted, { font: 'bold', spacing: 1 });
  s += text('Ember & Oak Coffee', 166, 166, 24, th.text, { font: 'display' });
  ['Owner', 'Admin', 'Editor', 'Viewer'].reduce((xx, r) => {
    const w = pillWidth(r, 14, 'bold', 12);
    s += pill(th, r, xx - w / 2, 150, { size: 14, padX: 12, fill: th.sunken, color: th.muted });
    return xx - w - 8;
  }, 1096);
  const envs = [['Development', th.green, '42 pages · 18 posts'], ['Staging', th.amber, '40 pages · 18 posts'], ['Production', th.red, '38 pages · 17 posts']];
  envs.forEach(([name, tone, meta], i) => {
    const x = 104 + i * 344;
    s += card(th, x, 220, 304, 400, { r: 16, fill: th.bg, accent: tone, shadow: false });
    s += circle(x + 30, 262, 7, tone);
    s += text(name, x + 46, 269, 22, th.text, { font: 'display' });
    s += text(meta, x + 24, 304, 15, th.muted, { font: 'medium' });
    s += rect(x + 24, 330, 256, 120, { r: 10, fill: th.surface, stroke: th.border });
    s += bars(th, x + 42, 352, [200, 170, 210, 130, 180], { gap: 18, h: 7 });
    s += rect(x + 24, 470, 256, 40, { r: 8, fill: th.sunken });
    s += text('cms_read_••••••••', x + 40, 496, 15, th.muted, { font: 'medium' });
    s += rect(x + 24, 520, 256, 40, { r: 8, fill: th.sunken });
    s += text('cms_write_•••••••', x + 40, 546, 15, th.muted, { font: 'medium' });
    s += text('Own content, keys, roles', x + 24, 594, 14, th.muted, { font: 'bold' });
    if (i < 2) s += arrow(x + 308, 420, x + 340, 420, th.indigo, { sw: 3, head: 10 });
  });
  s += caption(th, 'Environments & multi-tenancy', 'Isolated content and keys per stage; promote by export and import', 80, 750);
  return svg(FW, FH, s, { title: 'Illustration: one tenant with Development, Staging and Production environments, each with its own content and read and write keys', bg: th.bg });
}

function featureSeo(th) {
  let s = threads(th, FW, FH);
  // Search result
  s += card(th, 70, 90, 560, 250);
  s += rect(98, 116, 504, 40, { r: 20, fill: th.sunken });
  s += text('how long to steep cold brew', 122, 142, 16, th.text, { font: 'medium' });
  s += text('coffee.loomwork.link › brew-guides', 98, 192, 14, th.muted, { font: 'medium' });
  s += text('Cold brew, step by step | Ember & Oak', 98, 222, 21, th.indigo, { font: 'bold' });
  s += paragraph('Steep 1:8 coarse coffee for 16 hours in the fridge, then filter. Keeps a week. 5 steps · 20 min.', 98, 254, 16, 500, th.muted, { lineHeight: 24 });
  s += pill(th, 'HowTo', 560, 306, { size: 13, padX: 10 });
  // Answer box
  s += card(th, 70, 370, 560, 210, { accent: th.saffron });
  s += text('Answer for assistants', 98, 414, 14, th.muted, { font: 'bold', spacing: 1 });
  s += paragraph('Use one part coarse coffee to eight parts cold water, steep for 16 hours in the fridge, then filter twice.', 98, 448, 18, 500, th.text, { lineHeight: 28, font: 'medium' });
  s += text('llms.txt · answer · FAQ', 98, 548, 15, th.indigo, { font: 'bold' });
  // JSON-LD
  const { s: c } = code(th, 670, 90, 460, [
    [['{', 'p']],
    [['  "@type": ', 'k'], ['"HowTo"', 's'], [',', 'p']],
    [['  "name": ', 'k'], ['"Cold brew"', 's'], [',', 'p']],
    [['  "totalTime": ', 'k'], ['"PT16H"', 's'], [',', 'p']],
    [['  "step": [', 'k']],
    [['    { "text": ', 'p'], ['"Grind coarse"', 's'], [' },', 'p']],
    [['    { "text": ', 'p'], ['"Steep 16 h"', 's'], [' }', 'p']],
    [['  ]', 'k']],
    [['}', 'p']],
  ], { title: 'JSON-LD', size: 17 });
  s += c;
  // Share card
  s += card(th, 670, 480, 460, 200, { r: 14 });
  s += rect(686, 496, 160, 168, { r: 10, fill: th.saffronSoft });
  s += mark(th, 730, 544, 72);
  s += text('og:image · 1200×630', 866, 530, 14, th.muted, { font: 'bold' });
  s += paragraph('Cold brew, step by step', 866, 570, 22, 240, th.text, { font: 'display', lineHeight: 28 });
  s += bars(th, 866, 626, [200, 150], { gap: 16 });
  s += caption(th, 'SEO, AEO & JSON-LD', 'Titles, share images, structured data, sitemaps and answers', 70, 750);
  return svg(FW, FH, s, { title: 'Illustration: a search result, an answer for AI assistants, a JSON-LD HowTo block and a share card, all from one entry', bg: th.bg });
}

function featureForms(th) {
  let s = threads(th, FW, FH);
  // Form
  s += card(th, 70, 90, 400, 590, { accent: th.indigo });
  s += text('Contact us', 100, 150, 28, th.text, { font: 'display' });
  [['Name', 'Ada Rennick'], ['Email', 'ada@example.com'], ['Topic', 'Wholesale']].forEach(([l, v], i) => {
    const y = 186 + i * 96;
    s += text(l, 100, y, 15, th.muted, { font: 'bold' });
    s += rect(100, y + 12, 340, 48, { r: 10, fill: th.surface, stroke: th.border, sw: 1.5 });
    s += text(v, 116, y + 43, 17, th.text, { font: 'medium' });
  });
  s += text('Message', 100, 474, 15, th.muted, { font: 'bold' });
  s += rect(100, 486, 340, 90, { r: 10, fill: th.surface, stroke: th.border, sw: 1.5 });
  s += bars(th, 116, 508, [280, 240, 150], { gap: 18, h: 7 });
  s += rect(100, 600, 340, 52, { r: 12, fill: th.indigo });
  s += text('Send', 270, 633, 18, th.name === 'dark' ? th.bg : '#FFFFFF', { font: 'bold', anchor: 'middle' });
  s += arrow(486, 380, 556, 380, th.saffron, { sw: 5, head: 14 });
  // Inbox board
  s += card(th, 570, 90, 560, 590, { r: 20 });
  s += text('Submissions', 600, 146, 24, th.text, { font: 'display' });
  s += pill(th, '3 new', 1070, 138, { size: 14, padX: 12, fill: th.saffronSoft, color: th.name === 'dark' ? th.saffron : '#8A5A12' });
  const cols = [['New', th.indigo], ['In review', th.amber], ['Done', th.green]];
  cols.forEach(([name, tone], i) => {
    const x = 600 + i * 174;
    s += rect(x, 176, 160, 480, { r: 12, fill: th.sunken });
    s += circle(x + 18, 200, 5, tone);
    s += text(name, x + 32, 206, 15, th.text, { font: 'bold' });
    const n = [3, 2, 2][i];
    for (let k = 0; k < n; k++) {
      const y = 226 + k * 112;
      s += rect(x + 10, y, 140, 98, { r: 10, fill: th.surface, stroke: th.border });
      s += text(['Wholesale', 'Event', 'Press', 'Catering', 'Wholesale', 'Feedback', 'Order'][i * 3 + k] ?? 'Question', x + 24, y + 28, 15, th.text, { font: 'bold' });
      s += bars(th, x + 24, y + 44, [100, 80], { gap: 14, h: 6 });
      s += circle(x + 128, y + 76, 10, [th.indigoSoft, th.saffronSoft][k % 2]);
    }
  });
  s += caption(th, 'Forms & workflow', 'Spam checks, email, webhooks, review steps and an inbox per form', 70, 750);
  return svg(FW, FH, s, { title: 'Illustration: a contact form whose submissions land in an inbox board with New, In review and Done columns', bg: th.bg });
}

function featureBackup(th) {
  let s = threads(th, FW, FH);
  // Environment
  s += card(th, 70, 170, 330, 400, { accent: th.green });
  s += circle(100, 214, 7, th.green);
  s += text('Production', 116, 221, 22, th.text, { font: 'display' });
  [['Pages', 38], ['Posts', 17], ['Collections', 5], ['Media', 142], ['Redirects', 12]].forEach(([l, n], i) => {
    const y = 256 + i * 56;
    s += rect(98, y, 274, 44, { r: 10, fill: th.sunken });
    s += text(l, 116, y + 28, 16, th.text, { font: 'medium' });
    s += text(String(n), 356, y + 28, 16, th.indigo, { font: 'bold', anchor: 'end' });
  });
  // Package
  const px = 470, py = 210;
  s += arrow(410, 300, 470, 300, th.indigo, { sw: 4 });
  s += text('Export', 440, 286, 14, th.indigo, { font: 'bold', anchor: 'middle' });
  s += `<path d="M${px} ${py}h190l60 60v250h-250z" fill="${th.surface}" stroke="${th.border}" stroke-width="1.5"/><path d="M${px + 190} ${py}v60h60" fill="${th.sunken}" stroke="${th.border}" stroke-width="1.5"/>`;
  s += weave(th, px + 40, py + 90, 170, 150, { cols: 5, rows: 4, thread: 18, gapColor: th.surface });
  s += text('site.loomwork.json', px + 125, py + 290, 16, th.text, { font: 'bold', anchor: 'middle' });
  s += arrow(730, 440, 790, 440, th.saffron, { sw: 4 });
  s += text('Import', 760, 426, 14, th.name === 'dark' ? th.saffron : '#8A5A12', { font: 'bold', anchor: 'middle' });
  // Targets
  s += card(th, 800, 170, 330, 180, { accent: th.amber });
  s += circle(830, 214, 7, th.amber);
  s += text('Staging', 846, 221, 22, th.text, { font: 'display' });
  s += paragraph('Merge: create what is missing, update the rest by slug or key.', 830, 262, 16, 270, th.muted, { lineHeight: 24 });
  s += card(th, 800, 390, 330, 180, { accent: th.indigo });
  s += text('Backups', 830, 440, 22, th.text, { font: 'display' });
  ['Daily · 03:00 UTC', 'Kept 30 days', 'Restore in one step'].forEach((l, i) => {
    s += circle(838, 472 + i * 30, 5, th.indigo);
    s += text(l, 854, 478 + i * 30, 16, th.text, { font: 'medium' });
  });
  s += caption(th, 'Export, backup & restore', 'One portable package format for moves, backups and restores', 70, 750);
  return svg(FW, FH, s, { title: 'Illustration: a production environment exported to a package file, imported into staging and kept as scheduled backups', bg: th.bg });
}

const FRAMEWORKS = [
  { name: 'Next.js', kind: 'React' },
  { name: 'Astro', kind: 'Static & server' },
  { name: 'Nuxt', kind: 'Vue' },
  { name: 'SvelteKit', kind: 'Svelte' },
  { name: 'ASP.NET Core', kind: '.NET' },
];

function featureStarters(th) {
  let s = threads(th, FW, FH);
  s += card(th, 450, 90, 300, 150, { accent: th.indigo });
  s += mark(th, 476, 128, 74);
  s += text('Content API', 566, 156, 24, th.text, { font: 'display' });
  s += text('/v2/ · JSON', 566, 186, 16, th.muted, { font: 'medium' });
  s += text('@loomwork-cms/client', 566, 212, 15, th.indigo, { font: 'bold' });
  FRAMEWORKS.forEach((f, i) => {
    const x = 70 + i * 214;
    const cx = x + 100;
    s += `<path d="M600 240C600 330, ${cx} 300, ${cx} 382" fill="none" stroke="${i % 2 ? th.indigo : th.saffron}" stroke-width="5" stroke-linecap="round" opacity="0.85"/>`;
    s += card(th, x, 390, 200, 250, { r: 16 });
    s += rect(x + 16, 406, 168, 90, { r: 10, fill: [th.saffronSoft, th.indigoSoft][i % 2] });
    s += bars(th, x + 34, 430, [110, 80, 96], { gap: 16, h: 7, color: th.name === 'dark' ? '#3A3F6A' : '#FFFFFF' });
    s += text(f.name, x + 100, 540, f.name.length > 9 ? 21 : 24, th.text, { font: 'display', anchor: 'middle' });
    s += text(f.kind, x + 100, 570, 15, th.muted, { font: 'medium', anchor: 'middle' });
    s += pill(th, 'starter', x + 100, 610, { size: 13, padX: 10 });
  });
  s += caption(th, 'Starters & frameworks', 'Five starter sites with SEO, previews, forms and webhooks built in', 70, 740);
  return svg(FW, FH, s, { title: 'Illustration: the Loomwork content API feeding five starter sites: Next.js, Astro, Nuxt, SvelteKit and ASP.NET Core', bg: th.bg });
}

function featureMcp(th) {
  let s = threads(th, FW, FH);
  // Chat
  s += card(th, 70, 100, 420, 560, { r: 20 });
  s += text('Your AI assistant', 100, 152, 22, th.text, { font: 'display' });
  s += rect(150, 180, 310, 70, { r: 16, fill: th.indigo });
  s += paragraph('Add a FAQ about gift subscriptions', 170, 210, 17, 280, th.name === 'dark' ? th.bg : '#FFFFFF', { font: 'medium', lineHeight: 24 });
  s += rect(100, 272, 330, 140, { r: 16, fill: th.sunken });
  s += text('Using loomwork', 120, 302, 14, th.muted, { font: 'bold', spacing: 1 });
  ['describe_content_model', 'search_content("gift")', 'create_draft(faqs)'].forEach((t, i) => {
    s += circle(126, 330 + i * 26, 5, th.green);
    s += text(t, 142, 336 + i * 26, 16, th.text, { font: 'medium' });
  });
  s += rect(100, 432, 330, 96, { r: 16, fill: th.sunken });
  s += paragraph('Draft saved in Development. Publish it?', 120, 470, 17, 290, th.text, { font: 'medium', lineHeight: 24 });
  s += rect(100, 548, 150, 46, { r: 12, fill: th.saffron });
  s += text('Publish', 175, 578, 16, th.name === 'dark' ? th.bg : th.text, { font: 'bold', anchor: 'middle' });
  s += rect(262, 548, 150, 46, { r: 12, fill: 'none', stroke: th.border, sw: 1.5 });
  s += text('Not yet', 337, 578, 16, th.text, { font: 'bold', anchor: 'middle' });
  // MCP server
  s += arrow(500, 380, 560, 380, th.saffron, { sw: 5, head: 14 });
  s += card(th, 570, 230, 260, 300, { accent: th.saffron });
  s += text('@loomwork-cms/mcp', 600, 282, 20, th.text, { font: 'display' });
  s += text('MCP server', 600, 308, 15, th.muted, { font: 'medium' });
  [['Tools', 'by key'], ['Resources', 'guide'], ['Prompts', 'tasks']].forEach(([a, b], i) => {
    s += rect(600, 330 + i * 60, 200, 48, { r: 10, fill: th.sunken });
    s += text(a, 616, 360 + i * 60, 16, th.text, { font: 'bold' });
    s += text(b, 784, 360 + i * 60, 13, th.muted, { font: 'medium', anchor: 'end' });
  });
  s += arrow(840, 380, 900, 380, th.indigo, { sw: 5, head: 14 });
  // API + guardrails
  s += card(th, 910, 230, 220, 300, { accent: th.indigo });
  s += mark(th, 940, 262, 50);
  s += text('Content API', 940, 350, 20, th.text, { font: 'display' });
  ['Read key: read only', 'Write key: drafts', 'Publish asks first', 'No keys or users'].forEach((l, i) => {
    s += circle(946, 384 + i * 32, 5, i < 2 ? th.indigo : th.saffron);
    s += text(l, 960, 390 + i * 32, 14, th.text, { font: 'medium' });
  });
  s += caption(th, 'MCP & AI agents', 'AGENTS.md in every repo, and an MCP server scoped by your API key', 70, 740);
  return svg(FW, FH, s, { title: 'Illustration: an AI assistant using the Loomwork MCP server to draft content through the API, asking before it publishes', bg: th.bg });
}

function featureOpenSource(th) {
  let s = threads(th, FW, FH);
  // License cards
  s += card(th, 70, 110, 480, 250, { accent: th.indigo });
  s += text('AGPL-3.0', 104, 180, 44, th.text, { font: 'display' });
  s += text('API, Admin UI, worker', 104, 220, 18, th.muted, { font: 'medium' });
  s += paragraph('Run it, change it, host it. Share your changes if you offer it as a service.', 104, 270, 17, 420, th.text, { lineHeight: 26 });
  s += card(th, 70, 400, 480, 250, { accent: th.saffron });
  s += text('MIT', 104, 470, 44, th.text, { font: 'display' });
  s += text('Clients, starters, CLI, MCP server', 104, 510, 18, th.muted, { font: 'medium' });
  s += paragraph('Build closed or open sites on top: your site code stays yours.', 104, 560, 17, 420, th.text, { lineHeight: 26 });
  // Git graph
  s += card(th, 600, 110, 530, 540, { r: 20 });
  s += text('github.com/sirforce/loomwork', 630, 160, 18, th.text, { font: 'bold' });
  const lanes = [690, 760, 830];
  s += `<path d="M${lanes[0]} 200V610" stroke="${th.indigo}" stroke-width="6" stroke-linecap="round"/>`;
  s += `<path d="M${lanes[0]} 260C${lanes[0]} 300, ${lanes[1]} 290, ${lanes[1]} 330V420C${lanes[1]} 460, ${lanes[0]} 450, ${lanes[0]} 490" fill="none" stroke="${th.saffron}" stroke-width="6" stroke-linecap="round"/>`;
  s += `<path d="M${lanes[0]} 360C${lanes[0]} 400, ${lanes[2]} 390, ${lanes[2]} 430V500C${lanes[2]} 540, ${lanes[0]} 530, ${lanes[0]} 570" fill="none" stroke="${th.green}" stroke-width="6" stroke-linecap="round"/>`;
  const commits = [[0, 220, 'v1.0.0 release'], [1, 350, 'feat: form builder'], [2, 450, 'fix: sitemap dates'], [0, 490, 'Merge pull request'], [0, 570, 'docs: AGENTS.md']];
  for (const [l, y, label] of commits) {
    s += circle(lanes[l], y, 11, th.surface, `stroke="${[th.indigo, th.saffron, th.green][l]}" stroke-width="5"`);
    s += text(label, 880, y + 6, 16, th.text, { font: 'medium' });
  }
  s += caption(th, 'Open source', 'Self-host it for free; contributions welcome', 70, 740);
  return svg(FW, FH, s, { title: 'Illustration: the AGPL-3.0 server and MIT-licensed clients and starters, beside a branching commit history', bg: th.bg });
}

// ---------------------------------------------------------------------------------------------
// Architecture diagram (1600×1000)
// ---------------------------------------------------------------------------------------------
function box(th, x, y, w, h, title, sub, { accent, icon } = {}) {
  let s = card(th, x, y, w, h, { r: 16, accent });
  s += text(title, x + 24, y + 44, 22, th.text, { font: 'display' });
  if (sub) s += paragraph(sub, x + 24, y + 74, 15, w - 48, th.muted, { font: 'medium', lineHeight: 21 });
  if (icon) s += icon;
  return s;
}

function architecture(th) {
  const W = 1600, H = 1000;
  let s = threads(th, W, H, { opacity: 0.04 });
  s += text('How Loomwork fits together', 80, 92, 36, th.text, { font: 'display' });
  s += text('Everything runs with docker compose up; each box is its own container.', 80, 128, 18, th.muted, { font: 'medium' });

  // Column labels
  const col = (x, label) => text(label.toUpperCase(), x, 190, 14, th.muted, { font: 'bold', spacing: 1.5 });
  s += col(80, 'Who uses it');
  s += col(500, 'Loomwork');
  s += col(1180, 'Data and services');

  // Left: clients
  s += box(th, 80, 210, 340, 150, 'Your sites', 'Starters (Next.js, Astro, Nuxt, SvelteKit, ASP.NET Core) or any HTTP client', { accent: th.saffron });
  s += box(th, 80, 400, 340, 150, 'Editors', 'Write, review and publish in the browser', { accent: th.saffron });
  s += box(th, 80, 590, 340, 150, 'AI agents', 'Assistants and coding agents through MCP', { accent: th.saffron });
  s += box(th, 80, 780, 340, 130, 'Integrations', 'Webhooks, form notifications, feeds', { accent: th.saffron });

  // Middle: Loomwork
  s += rect(480, 200, 640, 730, { r: 28, fill: th.indigoSoft, opacity: th.name === 'dark' ? 0.45 : 0.6 });
  s += mark(th, 1056, 220, 44);
  s += box(th, 520, 230, 520, 140, 'CMS API', 'Fastify · REST under /v2/ · read and write keys per environment · OpenAPI docs at /docs', { accent: th.indigo });
  s += box(th, 520, 410, 520, 140, 'Admin UI', 'Next.js · tenants, environments, users and roles, content, media, forms, backups', { accent: th.indigo });
  s += box(th, 520, 590, 250, 150, 'MCP server', '@loomwork-cms/mcp · tools scoped by key', { accent: th.indigo });
  s += box(th, 790, 590, 250, 150, 'Worker', 'BullMQ jobs: webhooks, email, scheduling, backups', { accent: th.indigo });
  s += box(th, 520, 780, 520, 120, '@loomwork-cms/client', 'Typed JavaScript and .NET clients used by the starters', { accent: th.indigo });

  // Right: data
  s += box(th, 1180, 230, 340, 140, 'PostgreSQL', 'Content database and admin database', { accent: th.green });
  s += box(th, 1180, 410, 340, 140, 'Valkey', 'Job queue and cache (Redis protocol)', { accent: th.green });
  s += box(th, 1180, 590, 340, 150, 'Media storage', 'Azure Blob, S3-compatible or R2 (Azurite locally)', { accent: th.green });
  s += box(th, 1180, 780, 340, 120, 'Email', 'Resend for invites, resets, form mail', { accent: th.green });

  // Connectors
  const a = th.text;
  const c = th.name === 'dark' ? '#8A97FF' : '#3B4CCA';
  s += elbow(420, 285, 520, 300, c);
  s += elbow(420, 475, 520, 480, c);
  s += elbow(420, 665, 520, 665, c);
  // MCP server to API, routed along the panel's left edge
  s += `<path d="M520 640H500V320H508" fill="none" stroke="${c}" stroke-width="3" stroke-linejoin="round"/><path d="M520 320l-12 -6.5v13z" fill="${c}"/>`;
  s += arrow(780, 410, 780, 374, c, { sw: 3, head: 11 }); // Admin → API
  s += elbow(1040, 300, 1180, 300, c);
  s += elbow(1040, 480, 1180, 480, c);
  s += elbow(1040, 665, 1180, 665, c);
  s += elbow(1040, 700, 1180, 840, c);
  s += elbow(1040, 620, 1180, 510, c);
  // Outbound webhooks back to integrations
  s += `<path d="M915 742V760H460V845H434" fill="none" stroke="${th.saffron}" stroke-width="3" stroke-dasharray="8 7" stroke-linecap="round"/><path d="M422 845l12 -7v14z" fill="${th.saffron}"/>`;
  s += text('Solid arrows: requests. Dashed: outbound webhooks.', 80, 965, 15, th.muted, { font: 'medium' });
  void a;
  return svg(W, H, s, { title: 'Architecture diagram: sites, editors, AI agents and integrations use the CMS API, Admin UI and MCP server; a worker processes jobs; data lives in PostgreSQL, Valkey and media storage', bg: th.bg });
}

// ---------------------------------------------------------------------------------------------
// Forms pipeline (1600×760)
// ---------------------------------------------------------------------------------------------
function formsPipeline(th) {
  const W = 1600, H = 760;
  let s = threads(th, W, H, { opacity: 0.04 });
  s += text('What happens when someone submits a form', 80, 86, 34, th.text, { font: 'display' });
  s += text('Every submission is stored, checked for spam, then runs through the form’s pipeline. Each step is logged.', 80, 122, 18, th.muted, { font: 'medium' });

  const stage = (x, y, w, h, n, title, lines, tone) => {
    let o = card(th, x, y, w, h, { r: 16, accent: tone });
    o += circle(x + 34, y + 40, 16, tone);
    o += text(String(n), x + 34, y + 46, 16, th.name === 'dark' ? th.bg : '#FFFFFF', { font: 'bold', anchor: 'middle' });
    o += text(title, x + 62, y + 47, 21, th.text, { font: 'display' });
    lines.forEach((l, i) => (o += text(l, x + 24, y + 88 + i * 26, 15, th.muted, { font: 'medium' })));
    return o;
  };
  const y = 180;
  s += stage(80, y, 250, 200, 1, 'Submit', ['POST /v2/forms/:key/', 'submissions/', 'from any site, read key'], th.indigo);
  s += stage(370, y, 250, 200, 2, 'Checks', ['Honeypot field', 'Turnstile token', 'Rate limit, closed form'], th.amber);
  s += stage(660, y, 250, 200, 3, 'Store', ['Answers + timeline', 'Spam is kept, flagged', 'Status: new'], th.green);
  s += arrow(334, y + 100, 366, y + 100, th.text, { sw: 3, head: 10 });
  s += arrow(624, y + 100, 656, y + 100, th.text, { sw: 3, head: 10 });
  s += arrow(914, y + 100, 966, y + 100, th.text, { sw: 3, head: 10 });

  // Pipeline graph
  s += rect(970, 160, 550, 540, { r: 24, fill: th.indigoSoft, opacity: th.name === 'dark' ? 0.45 : 0.6 });
  s += text('4  Pipeline', 1000, 204, 22, th.text, { font: 'display' });
  s += text('designed per form', 1500, 204, 15, th.muted, { font: 'medium', anchor: 'end' });
  const node = (x, yy, label, sub, tone) => {
    const w = 220;
    let o = card(th, x, yy, w, 74, { r: 14, shadow: false });
    o += rect(x, yy, 8, 74, { r: 4, fill: tone });
    o += text(label, x + 24, yy + 32, 18, th.text, { font: 'bold' });
    o += text(sub, x + 24, yy + 56, 14, th.muted, { font: 'medium' });
    return o;
  };
  s += node(1000, 230, 'Branch', 'topic = wholesale?', th.saffron);
  s += node(1000, 340, 'Email', 'notify sales@', th.indigo);
  s += node(1270, 340, 'Email', 'notify info@', th.indigo);
  s += node(1000, 450, 'Webhook', 'signed POST to CRM', th.indigo);
  s += node(1000, 560, 'Review', 'approve or reject', th.amber);
  s += node(1270, 560, 'Update', 'status, tags, due', th.green);
  s += node(1270, 450, 'End', 'done', th.muted);
  const c = th.indigo;
  s += arrow(1110, 304, 1110, 336, c, { sw: 3, head: 10 });
  s += text('yes', 1120, 326, 13, th.muted, { font: 'bold' });
  s += elbow(1220, 267, 1270, 377, c, { sw: 3, head: 10, r: 10 });
  s += text('no', 1232, 258, 13, th.muted, { font: 'bold' });
  s += arrow(1110, 414, 1110, 446, c, { sw: 3, head: 10 });
  s += arrow(1110, 524, 1110, 556, c, { sw: 3, head: 10 });
  s += arrow(1220, 597, 1266, 597, c, { sw: 3, head: 10 });
  s += arrow(1380, 414, 1380, 446, c, { sw: 3, head: 10 });
  s += arrow(1380, 560, 1380, 528, c, { sw: 3, head: 10 });

  // Inbox below the left stages
  s += card(th, 80, 430, 830, 270, { r: 18 });
  s += text('Inbox', 110, 478, 22, th.text, { font: 'display' });
  s += text('Assign, tag, set a disposition, reply, re-run a step. Export CSV.', 190, 478, 16, th.muted, { font: 'medium' });
  const rows = [['Ada R.', 'Wholesale', 'In review', th.amber], ['Sam K.', 'Event booking', 'New', th.indigo], ['(spam)', 'Free offer!!', 'Spam', th.red]];
  rows.forEach(([who, what, status, tone], i) => {
    const ry = 504 + i * 60;
    s += rect(110, ry, 770, 48, { r: 10, fill: th.sunken });
    s += text(who, 130, ry + 30, 16, th.text, { font: 'bold' });
    s += text(what, 290, ry + 30, 16, th.text, { font: 'medium' });
    s += circle(640, ry + 24, 6, tone);
    s += text(status, 656, ry + 30, 15, th.muted, { font: 'bold' });
    s += text(['2 min ago', '1 h ago', 'today'][i], 860, ry + 30, 14, th.muted, { font: 'medium', anchor: 'end' });
  });
  return svg(W, H, s, { title: 'Diagram: a form submission is checked for spam, stored, then runs through a pipeline of branch, email, webhook, review and update steps, and appears in the inbox', bg: th.bg });
}

// ---------------------------------------------------------------------------------------------
// How it works (4 steps, 800×560 each)
// ---------------------------------------------------------------------------------------------
const SW = 800, SH = 560;
function stepFrame(th, n, title, sub, body) {
  let s = threads(th, SW, SH, { step: 56, opacity: 0.05 });
  s += circle(70, 70, 28, th.indigo);
  s += text(String(n), 70, 80, 28, th.name === 'dark' ? th.bg : '#FFFFFF', { font: 'display', anchor: 'middle' });
  s += text(title, 116, 66, 28, th.text, { font: 'display' });
  s += text(sub, 116, 96, 16, th.muted, { font: 'medium' });
  s += body;
  return s;
}

function steps(th) {
  const out = [];
  let n = 0;
  const push = (name, title, sub, body, alt) => {
    n += 1;
    out.push({ name, alt, svg: svg(SW, SH, stepFrame(th, n, title, sub, body), { title: alt, bg: th.bg }) });
  };
  // 1 Run
  {
    const { s: c } = code(th, 60, 140, 680, [
      [['$ ', 'm'], ['docker compose up', 'p']],
      [['ok ', 'g'], ['content-db, admin-db, valkey, azurite', 'm']],
      [['ok ', 'g'], ['api        http://localhost:3800', 'p']],
      [['ok ', 'g'], ['admin      http://localhost:3801', 'p']],
      [['ok ', 'g'], ['bootstrap  Demo tenant ready', 'p']],
      [['  ', 'p'], ['Sign in with the password printed once.', 's']],
    ], { size: 20, title: 'TERMINAL' });
    push('step-1-run', 'Run it', 'One command, no cloud accounts', c, 'Step 1: run Loomwork locally with docker compose up; the API, Admin UI and a demo tenant start');
  }
  // 2 Model
  {
    let b = card(th, 60, 140, 680, 360, { accent: th.indigo });
    b += text('Collection · products', 90, 190, 20, th.text, { font: 'display' });
    [['name', 'short_text'], ['image', 'media', 's'], ['roast_level', 'dropdown'], ['price', 'number'], ['related', 'reference', 's']].forEach(([l, t, c], i) => (b += fieldRow(th, 90, 214 + i * 54, 620, l, t, c ? 'saffron' : 'indigo')));
    push('step-2-model', 'Model your content', 'Page types and collections, as JSON or in code', b, 'Step 2: model content as page types and collections with typed fields');
  }
  // 3 Write
  {
    let b = windowFrame(th, 60, 130, 680, 390, { url: 'localhost:3801/content/pages' });
    b += rect(60, 175, 150, 345, { fill: th.sunken });
    ['Pages', 'Posts', 'Collections', 'Media', 'Forms'].forEach((l, i) => {
      if (i === 0) b += rect(72, 192 + i * 44, 126, 34, { r: 8, fill: th.indigoSoft });
      b += text(l, 88, 215 + i * 44, 15, i === 0 ? th.indigo : th.text, { font: 'bold' });
    });
    b += text('About us', 236, 214, 24, th.text, { font: 'display' });
    b += pill(th, 'Draft', 660, 206, { size: 13, padX: 10, fill: th.saffronSoft, color: th.name === 'dark' ? th.saffron : '#8A5A12' });
    b += rect(236, 236, 480, 40, { r: 8, fill: th.surface, stroke: th.border });
    b += text('Twelve years of roasting in Cedar Falls', 250, 262, 15, th.text, { font: 'medium' });
    b += rect(236, 290, 480, 140, { r: 8, fill: th.surface, stroke: th.border });
    b += bars(th, 252, 312, [420, 400, 440, 300, 360], { gap: 22, h: 8 });
    b += rect(560, 450, 156, 46, { r: 10, fill: th.indigo });
    b += text('Publish', 638, 480, 16, th.name === 'dark' ? th.bg : '#FFFFFF', { font: 'bold', anchor: 'middle' });
    push('step-3-write', 'Write and publish', 'Drafts, review, scheduling and previews', b, 'Step 3: editors write, review and publish in the Admin UI');
  }
  // 4 Deliver
  {
    const { s: c, h } = code(th, 60, 130, 680, [
      [['import ', 'k'], ['{ createClient } ', 'p'], ['from ', 'k'], ["'@loomwork-cms/client'", 's']],
      [['', 'p']],
      [['const ', 'k'], ['cms = createClient({ baseUrl, token })', 'p']],
      [['const ', 'k'], ['home = ', 'p'], ['await ', 'k'], ['cms.pages.get(', 'p'], ["'home'", 's'], [', ', 'p'], ["'home'", 's'], [')', 'p']],
    ], { size: 19, title: 'YOUR SITE' });
    let b = c;
    const y = 130 + h + 24;
    ['Next.js', 'Astro', 'Nuxt', 'SvelteKit', 'ASP.NET Core'].reduce((xx, n) => {
      const w = pillWidth(n, 16, 'bold', 14);
      b += pill(th, n, xx + w / 2, y + 20, { size: 16, padX: 14 });
      return xx + w + 10;
    }, 60);
    b += card(th, 60, y + 64, 680, 120, { r: 14 });
    b += text('home.fields.headline', 84, y + 104, 16, th.muted, { font: 'bold' });
    b += text('Small-batch coffee, roasted slow', 84, y + 138, 22, th.text, { font: 'display' });
    b += text('+ seo, JSON-LD, share image', 84, y + 166, 15, th.indigo, { font: 'bold' });
    push('step-4-deliver', 'Deliver it anywhere', 'Fetch JSON with a read key, or start from a starter', b, 'Step 4: sites fetch content with @loomwork-cms/client or plain HTTP, or start from a framework starter');
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
// Framework badges (typographic, no logos): 480×160
// ---------------------------------------------------------------------------------------------
function badge(th, f) {
  const W = 480, H = 160;
  let s = rect(1.5, 1.5, W - 3, H - 3, { r: 28, fill: th.surface, stroke: th.border, sw: 2 });
  s += mark(th, 32, 40, 80);
  s += `<path d="M136 36V124" stroke="${th.border}" stroke-width="2"/>`;
  const size = measure(f.name, 44, 'display') > 300 ? 36 : 44;
  s += text(f.name, 160, 88, size, th.text, { font: 'display' });
  s += text(`Loomwork starter · ${f.kind}`, 160, 120, 17, th.muted, { font: 'medium' });
  return svg(W, H, s, { title: `${f.name} starter for Loomwork` });
}

// ---------------------------------------------------------------------------------------------
// Render
// ---------------------------------------------------------------------------------------------
const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

const FEATURES = [
  ['content-modeling', featureContentModeling, 'Content modeling'],
  ['environments', featureEnvironments, 'Environments and multi-tenancy'],
  ['seo-aeo', featureSeo, 'SEO, AEO and JSON-LD'],
  ['forms-workflow', featureForms, 'Forms and workflow'],
  ['export-backup', featureBackup, 'Export, backup and restore'],
  ['starters', featureStarters, 'Starters and frameworks'],
  ['mcp-agents', featureMcp, 'MCP and AI agents'],
  ['open-source', featureOpenSource, 'Open source licensing'],
];

function plan() {
  const items = [];
  for (const theme of ['light', 'dark']) {
    const th = THEMES[theme];
    items.push({ dir: 'hero', name: 'hero', theme, svg: hero(th), purpose: 'Home page hero illustration', marketing: true });
    for (const [name, fn, label] of FEATURES) items.push({ dir: 'features', name, theme, svg: fn(th), purpose: `Feature illustration: ${label}` });
    items.push({ dir: 'diagrams', name: 'architecture', theme, svg: architecture(th), purpose: 'Architecture diagram', marketing: true });
    items.push({ dir: 'diagrams', name: 'forms-pipeline', theme, svg: formsPipeline(th), purpose: 'Forms processing pipeline diagram', marketing: true });
    for (const st of steps(th)) items.push({ dir: 'how-it-works', name: st.name, theme, svg: st.svg, purpose: `How it works: ${st.name.replace(/^step-(\d)-/, 'step $1, ')}` });
    for (const f of FRAMEWORKS) items.push({ dir: 'frameworks', name: slug(f.name), theme, svg: badge(th, f), purpose: `Framework badge (typographic, no logo): ${f.name}`, transparent: true });
  }
  return items;
}

const altOf = (svgText) => svgText.match(/aria-label="([^"]*)"/)?.[1]?.replace(/&quot;/g, '"').replace(/&amp;/g, '&') ?? '';
const sizeOf = (svgText) => {
  const m = svgText.match(/width="(\d+)" height="(\d+)"/);
  return { width: Number(m[1]), height: Number(m[2]) };
};

async function main() {
  const items = plan();
  if (process.argv.includes('--list')) {
    for (const it of items) console.log(`${it.dir}/${it.name}-${it.theme}`);
    return;
  }
  const sharp = need('sharp');
  const manifest = [];
  mkdirSync(MARKETING, { recursive: true });
  for (const it of items) {
    const dir = join(OUT, it.dir);
    mkdirSync(dir, { recursive: true });
    const base = `${it.name}-${it.theme}`;
    writeFileSync(join(dir, `${base}.svg`), it.svg);
    const { width, height } = sizeOf(it.svg);
    await sharp(Buffer.from(it.svg), { density: 72 }).webp({ quality: 88, alphaQuality: 100, effort: 6 }).toFile(join(dir, `${base}.webp`));
    if (it.marketing) {
      // 2× PNG for slides and posts
      await sharp(Buffer.from(it.svg), { density: 144 }).png({ compressionLevel: 9, palette: true, quality: 95 }).toFile(join(MARKETING, `${base}@2x.png`));
      copyFileSync(join(dir, `${base}.svg`), join(MARKETING, `${base}.svg`));
    }
    manifest.push({
      id: `${it.dir}/${it.name}`,
      theme: it.theme,
      src: `/images/${it.dir}/${base}.webp`,
      svg: `/images/${it.dir}/${base}.svg`,
      alt: altOf(it.svg),
      width,
      height,
      purpose: it.purpose,
    });
    console.log(`  ${it.dir}/${base}`);
  }
  const file = join(WEBSITE, 'src', 'lib', 'images.generated.json');
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify(manifest, null, 2) + '\n');
  console.log(`✓ ${manifest.length} graphics → website/public/images, manifest → src/lib/images.generated.json`);
}

void wrap;
await main();
