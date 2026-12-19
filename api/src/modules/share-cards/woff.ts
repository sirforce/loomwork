/**
 * WOFF 1.0 to a plain font file (spec 070). A WOFF file is the font's tables, each stored raw or zlib-compressed,
 * behind a different header; the image library's font loader only reads the plain form. Nothing in the font
 * changes: every table comes out byte for byte.
 */
import { inflateSync } from 'node:zlib';

const WOFF_SIGNATURE = 0x774f4646; // 'wOFF'
const MAX_TABLES = 256;
const MAX_TABLE_BYTES = 32 * 1024 * 1024;

export function woffToSfnt(woff: Buffer): Buffer {
  if (woff.length < 44 || woff.readUInt32BE(0) !== WOFF_SIGNATURE) throw new Error('Not a WOFF file');
  const flavor = woff.readUInt32BE(4);
  const count = woff.readUInt16BE(12);
  if (count === 0 || count > MAX_TABLES || woff.length < 44 + count * 20) throw new Error('Bad WOFF table directory');

  const tables: Array<{ tag: number; checksum: number; data: Buffer }> = [];
  for (let i = 0; i < count; i++) {
    const entry = 44 + i * 20;
    const offset = woff.readUInt32BE(entry + 4);
    const stored = woff.readUInt32BE(entry + 8);
    const length = woff.readUInt32BE(entry + 12);
    if (offset + stored > woff.length || stored > length || length > MAX_TABLE_BYTES) throw new Error('Bad WOFF table');
    const raw = woff.subarray(offset, offset + stored);
    const data = stored < length ? inflateSync(raw, { maxOutputLength: length }) : raw;
    if (data.length !== length) throw new Error('Bad WOFF table length');
    tables.push({ tag: woff.readUInt32BE(entry), checksum: woff.readUInt32BE(entry + 16), data });
  }

  const power = 2 ** Math.floor(Math.log2(count));
  const header = Buffer.alloc(12 + count * 16);
  header.writeUInt32BE(flavor, 0);
  header.writeUInt16BE(count, 4);
  header.writeUInt16BE(power * 16, 6);
  header.writeUInt16BE(Math.log2(power), 8);
  header.writeUInt16BE(count * 16 - power * 16, 10);

  const parts: Buffer[] = [header];
  let offset = header.length;
  tables.forEach((table, i) => {
    const entry = 12 + i * 16;
    header.writeUInt32BE(table.tag, entry);
    header.writeUInt32BE(table.checksum, entry + 4);
    header.writeUInt32BE(offset, entry + 8);
    header.writeUInt32BE(table.data.length, entry + 12);
    const padding = (4 - (table.data.length % 4)) % 4;
    parts.push(table.data, Buffer.alloc(padding));
    offset += table.data.length + padding;
  });
  return Buffer.concat(parts);
}

/** One table of a WOFF file, unpacked, or null when the font has none by that tag. */
export function woffTable(woff: Buffer, tag: string): Buffer | null {
  if (woff.length < 44 || woff.readUInt32BE(0) !== WOFF_SIGNATURE) throw new Error('Not a WOFF file');
  const count = woff.readUInt16BE(12);
  if (count === 0 || count > MAX_TABLES || woff.length < 44 + count * 20) throw new Error('Bad WOFF table directory');
  for (let i = 0; i < count; i++) {
    const entry = 44 + i * 20;
    if (woff.toString('latin1', entry, entry + 4) !== tag) continue;
    const offset = woff.readUInt32BE(entry + 4);
    const stored = woff.readUInt32BE(entry + 8);
    const length = woff.readUInt32BE(entry + 12);
    if (offset + stored > woff.length || stored > length || length > MAX_TABLE_BYTES) throw new Error('Bad WOFF table');
    const raw = woff.subarray(offset, offset + stored);
    return stored < length ? inflateSync(raw, { maxOutputLength: length }) : raw;
  }
  return null;
}

/**
 * The code point ranges a font's character map covers (formats 4 and 12, which is what the bundled fonts use),
 * as inclusive [start, end] pairs.
 */
export function cmapRanges(cmap: Buffer): Array<[number, number]> {
  const tables = cmap.readUInt16BE(2);
  let best: { offset: number; format: number } | null = null;
  for (let i = 0; i < tables; i++) {
    const record = 4 + i * 8;
    const platform = cmap.readUInt16BE(record);
    const offset = cmap.readUInt32BE(record + 4);
    if (platform !== 0 && platform !== 3) continue;
    const format = cmap.readUInt16BE(offset);
    if (format !== 4 && format !== 12) continue;
    // The full-range table (12) says everything the 16-bit one (4) does, and more
    if (!best || format > best.format) best = { offset, format };
  }
  if (!best) return [];
  const out: Array<[number, number]> = [];
  const at = best.offset;
  if (best.format === 12) {
    const groups = cmap.readUInt32BE(at + 12);
    for (let g = 0; g < groups; g++) {
      const group = at + 16 + g * 12;
      out.push([cmap.readUInt32BE(group), cmap.readUInt32BE(group + 4)]);
    }
    return out;
  }
  const segments = cmap.readUInt16BE(at + 6) / 2;
  const ends = at + 14;
  const starts = ends + segments * 2 + 2;
  for (let seg = 0; seg < segments; seg++) {
    const start = cmap.readUInt16BE(starts + seg * 2);
    const end = cmap.readUInt16BE(ends + seg * 2);
    if (start === 0xffff) continue;
    out.push([start, Math.min(end, 0xfffe)]);
  }
  return out;
}
