/** Media helpers for the sample packs: MIME types, kinds, budgets and image dimensions without dependencies. */

export const MEDIA_EXTENSIONS = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  // Audio, video and downloads (the DJ demo's hero video, mix previews, press kit)
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.m4a': 'audio/mp4',
  '.pdf': 'application/pdf',
  '.zip': 'application/zip',
};

/** What a media file is: image, video, audio, document (PDF) or archive (ZIP). */
export function mediaKind(file) {
  const mime = mimeFor(file) ?? '';
  if (mime.startsWith('image/')) return 'image';
  if (mime.startsWith('video/')) return 'video';
  if (mime.startsWith('audio/')) return 'audio';
  if (mime === 'application/pdf') return 'document';
  if (mime === 'application/zip') return 'archive';
  return null;
}

/** Size budgets per kind (spec 059): images 350 KB and 1600 px, video 4 MB, audio 1.5 MB, PDF 1 MB, ZIP 3 MB. */
export const MEDIA_BUDGETS = {
  image: 350 * 1024,
  video: 4 * 1024 * 1024,
  audio: 1.5 * 1024 * 1024,
  document: 1024 * 1024,
  archive: 3 * 1024 * 1024,
};

export const mimeFor = (file) => MEDIA_EXTENSIONS[file.slice(file.lastIndexOf('.')).toLowerCase()] ?? null;

/** Width and height of a PNG, JPEG, GIF, WebP (VP8/VP8L/VP8X) or SVG file, or nulls. */
export function imageSize(buf, mime) {
  try {
    if (mime === 'image/png' && buf.readUInt32BE(12) === 0x49484452) {
      return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
    }
    if (mime === 'image/gif') return { width: buf.readUInt16LE(6), height: buf.readUInt16LE(8) };
    if (mime === 'image/jpeg') {
      let o = 2;
      while (o < buf.length) {
        if (buf[o] !== 0xff) { o++; continue; }
        const marker = buf[o + 1];
        if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
          return { width: buf.readUInt16BE(o + 7), height: buf.readUInt16BE(o + 5) };
        }
        o += 2 + buf.readUInt16BE(o + 2);
      }
    }
    if (mime === 'image/webp') {
      const chunk = buf.toString('ascii', 12, 16);
      if (chunk === 'VP8X') return { width: 1 + buf.readUIntLE(24, 3), height: 1 + buf.readUIntLE(27, 3) };
      if (chunk === 'VP8 ') return { width: buf.readUInt16LE(26) & 0x3fff, height: buf.readUInt16LE(28) & 0x3fff };
      if (chunk === 'VP8L') {
        const b = buf.readUInt32LE(21);
        return { width: (b & 0x3fff) + 1, height: ((b >> 14) & 0x3fff) + 1 };
      }
    }
    if (mime === 'image/svg+xml') {
      const head = buf.toString('utf8', 0, Math.min(buf.length, 2000));
      const tag = head.match(/<svg\b[^>]*>/)?.[0] ?? '';
      const w = tag.match(/\bwidth="([\d.]+)/)?.[1];
      const h = tag.match(/\bheight="([\d.]+)/)?.[1];
      if (w && h) return { width: Math.round(Number(w)), height: Math.round(Number(h)) };
      const vb = tag.match(/viewBox="[\d.-]+\s+[\d.-]+\s+([\d.]+)\s+([\d.]+)"/);
      if (vb) return { width: Math.round(Number(vb[1])), height: Math.round(Number(vb[2])) };
    }
  } catch {
    // fall through
  }
  return { width: null, height: null };
}

/** Load sharp from the workspace (it ships with Next.js and is Apache-2.0); no new dependency. */
export async function loadSharp() {
  const { createRequire } = await import('node:module');
  const { fileURLToPath } = await import('node:url');
  const path = await import('node:path');
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
  const candidates = [path.join(root, 'package.json'), path.join(root, 'admin/package.json'), path.join(root, 'api/package.json')];
  for (const from of candidates) {
    const req = createRequire(from);
    try {
      return req('sharp');
    } catch {
      try {
        // pnpm keeps sharp next to Next.js rather than hoisting it
        return createRequire(req.resolve('next'))('sharp');
      } catch {
        // try the next workspace
      }
    }
  }
  throw new Error('sharp is not installed. Run `pnpm install` at the repo root first (it comes with the admin app).');
}
