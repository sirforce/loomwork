#!/usr/bin/env node
/**
 * Media coverage audit for the sample sets: every showcase item (page, post,
 * collection item), the image it leads with, its gallery, and the problems:
 * no image, an image shared with another item, oversized files.
 *
 *   node samples/tools/audit-media.mjs            print the report
 *   node samples/tools/audit-media.mjs --write    update samples/MEDIA-AUDIT.md
 *                                                 (between the AUDIT markers; the notes above them are kept)
 *   node samples/tools/audit-media.mjs --json     machine-readable summary
 */
import fs from 'node:fs';
import path from 'node:path';
import { SAMPLES_DIR, listSets, listMediaFiles } from './lib/pack.mjs';
import { parsePostFile } from './lib/markdown.mjs';
import { MEDIA_BUDGETS, imageSize, mediaKind, mimeFor } from './lib/media.mjs';

/** Collections that are text by design (no image field, or images are optional). */
const TEXT_ONLY = new Set(['faqs', 'reviews', 'testimonials', 'careers', 'plans', 'availability']);
/** Field keys that hold an item's lead image, in order of preference. */
const LEAD_KEYS = ['image', 'images', 'hero_image', 'cover_image', 'featured_image', 'screenshot', 'portrait', 'logo', 'poster'];
const GALLERY_KEYS = ['gallery'];
const LIMITS = { hero: 1600, card: 1200, bytes: 350 * 1024 };

const tokens = (v) => JSON.stringify(v ?? null).match(/\bmedia:[A-Za-z0-9._-]+/g)?.map((t) => t.slice(6)) ?? [];
const readJson = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));

function lead(fields) {
  for (const k of LEAD_KEYS) {
    const v = Array.isArray(fields?.[k]) ? fields[k][0] : fields?.[k];
    if (typeof v === 'string' && v.startsWith('media:')) return { key: k, file: v.slice(6) };
  }
  return null;
}

export function auditSet(slug) {
  const dir = path.join(SAMPLES_DIR, slug);
  const content = path.join(dir, 'content');
  const items = [];
  const add = (kind, id, title, fields, extra = {}) => {
    const l = lead({ ...fields, ...extra });
    const gallery = GALLERY_KEYS.flatMap((k) => (Array.isArray(fields?.[k]) ? fields[k] : [])).map((v) => String(v).replace(/^media:/, ''));
    items.push({ kind, id, title, lead: l?.file ?? null, lead_key: l?.key ?? null, gallery, all: tokens({ fields, extra }) });
  };

  for (const f of fs.readdirSync(path.join(content, 'pages')).filter((x) => x.endsWith('.json')).sort()) {
    const p = readJson(path.join(content, 'pages', f));
    add(`page:${p.page_type}`, f.replace(/\.json$/, ''), p.title, p.fields);
  }
  for (const f of fs.readdirSync(path.join(content, 'posts')).filter((x) => /^[^.]+\.md$/.test(x)).sort()) {
    const { meta } = parsePostFile(fs.readFileSync(path.join(content, 'posts', f), 'utf8'), f);
    add('post', f.replace(/\.md$/, ''), meta.title, {}, { featured_image: meta.featured_image });
  }
  const itemsDir = path.join(content, 'items');
  for (const f of fs.readdirSync(itemsDir).filter((x) => x.endsWith('.json')).sort()) {
    const key = f.replace(/\.json$/, '');
    if (TEXT_ONLY.has(key)) continue;
    for (const it of readJson(path.join(itemsDir, f))) add(`item:${key}`, it.id, it.fields.name ?? it.fields.title ?? it.id, it.fields);
  }

  // Lead images shared by more than one item (generated logos, avatars and icons excluded).
  const byLead = new Map();
  for (const it of items) if (it.lead) byLead.set(it.lead, [...(byLead.get(it.lead) ?? []), `${it.kind.split(':').pop()}/${it.id}`]);
  const shared = [...byLead].filter(([, users]) => users.length > 1);
  // The same lead image on two items of one collection (two products, two events) is a real gap;
  // a post that reuses the photo of the item it is about is not.
  const sharedWithin = shared.flatMap(([file, users]) => {
    const byKind = new Map();
    for (const u of users) byKind.set(u.split('/')[0], [...(byKind.get(u.split('/')[0]) ?? []), u]);
    return [...byKind].filter(([kind, us]) => us.length > 1 && items.some((i) => i.kind === `item:${kind}`)).map(([, us]) => [file, us]);
  });

  // Files: size and dimensions. Images: 350 KB and 1600 px; video, audio, PDF and ZIP have their own budgets.
  const files = listMediaFiles(dir).map((file) => {
    const buf = fs.readFileSync(path.join(dir, 'media', file));
    const kind = mediaKind(file) ?? 'image';
    const { width, height } = imageSize(buf, mimeFor(file));
    const long = Math.max(width ?? 0, height ?? 0);
    const issues = [];
    const budget = MEDIA_BUDGETS[kind] ?? LIMITS.bytes;
    if (buf.length > budget) {
      const fmt = (n) => (n >= 1024 * 1024 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.round(n / 1024)} KB`);
      issues.push(`${fmt(buf.length)} > ${fmt(budget)}`);
    }
    if (kind === 'image') {
      if (long > LIMITS.hero) issues.push(`${long}px > ${LIMITS.hero}px`);
      if (!file.endsWith('.svg') && long && long < 600 && !/^(avatar|logo|client-logo|icon)/.test(file)) issues.push(`small (${width}×${height})`);
    }
    return { file, kind, bytes: buf.length, width, height, issues };
  });

  const missing = items.filter((i) => !i.lead && !i.kind.startsWith('page:contact'));
  const missingItems = missing.filter((i) => i.kind.startsWith('item:') || i.kind === 'post');
  return { slug, items, shared, sharedWithin, missing, missingItems, files, bytes: files.reduce((n, f) => n + f.bytes, 0) };
}

function table(rows, head) {
  return [`| ${head.join(' | ')} |`, `|${head.map(() => '---').join('|')}|`, ...rows.map((r) => `| ${r.join(' | ')} |`)].join('\n');
}

export function markdown(audits) {
  const out = [];
  out.push('Generated by `node samples/tools/audit-media.mjs --write`. Lead image = the first of',
    `${LEAD_KEYS.map((k) => `\`${k}\``).join(', ')}. Text-only collections (${[...TEXT_ONLY].join(', ')}) are left out.`, '');
  out.push(table(audits.map((a) => [
    `\`${a.slug}\``, a.items.length, a.items.length - a.missing.length, a.missing.length, a.sharedWithin.length, a.shared.length,
    a.items.filter((i) => i.gallery.length).length, a.files.length, `${(a.bytes / 1048576).toFixed(1)} MB`,
  ]), ['Set', 'Items', 'With lead image', 'Without', 'Shared within a collection', 'Shared across kinds', 'With gallery', 'Media files', 'Media size']));
  for (const a of audits) {
    out.push('', `### ${a.slug}`, '');
    out.push(table(a.items.map((i) => [
      i.kind, `\`${i.id}\``, String(i.title ?? '').replace(/\|/g, '/'), i.lead ? `\`${i.lead}\`` : '**none**', i.gallery.length || '',
    ]), ['Kind', 'Id', 'Title', 'Lead image', 'Gallery']));
    out.push('', a.missing.length ? `**Without a lead image:** ${a.missing.map((i) => `\`${i.id}\``).join(', ')}` : 'Every item has a lead image.');
    out.push('', a.sharedWithin.length
      ? `**Shared within a collection:**\n\n${a.sharedWithin.map(([f, u]) => `- \`${f}\`: ${u.join(', ')}`).join('\n')}`
      : 'No two items of the same collection share a lead image.');
    out.push('', a.shared.length
      ? `Shared across kinds (a page or post that shows the item it is about):\n\n${a.shared.map(([f, u]) => `- \`${f}\`: ${u.join(', ')}`).join('\n')}`
      : 'No two items share a lead image.');
    const bad = a.files.filter((f) => f.issues.length);
    out.push('', bad.length ? `**File issues:**\n\n${bad.map((f) => `- \`${f.file}\`: ${f.issues.join(', ')}`).join('\n')}` : 'No image is over 1600 px or 350 KB, and no video, audio or download is over its budget.');
  }
  return out.join('\n') + '\n';
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const args = process.argv.slice(2);
  const audits = listSets().map(auditSet);
  if (args.includes('--json')) {
    console.log(JSON.stringify(audits.map(({ slug, items, missing, shared, sharedWithin, files, bytes }) => ({
      slug, items: items.length, missing: missing.map((i) => i.id), sharedWithin, shared, bytes, oversize: files.filter((f) => f.issues.length),
    })), null, 2));
  } else if (args.includes('--write')) {
    const file = path.join(SAMPLES_DIR, 'MEDIA-AUDIT.md');
    const START = '<!-- AUDIT:START -->';
    const END = '<!-- AUDIT:END -->';
    const prev = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : `# Sample media audit\n\n${START}\n${END}\n`;
    const [head] = prev.split(START);
    const tail = prev.includes(END) ? prev.split(END)[1] : '\n';
    fs.writeFileSync(file, `${head}${START}\n${markdown(audits)}${END}${tail}`);
    console.log(`✓ wrote ${path.relative(process.cwd(), file)}`);
  } else {
    process.stdout.write(markdown(audits));
  }
}
