/**
 * Content-based type checks for media uploads and imports.
 *
 * The extension is the allowlist (what we will store). The first bytes decide what the file
 * really is; they must agree. Anything that is not an image, video or audio file is stored with headers
 * that stop the browser from opening it as a document on the media origin.
 */
import {
  ALLOWED_EXTENSIONS,
  EXTENSION_TO_MIME,
  MIME_TYPE_MAP,
  MAX_FILE_SIZES,
  getMediaTypeFromExtension,
  type MediaType,
} from './media.types.js';

/** MIME types that can run script when opened as a document on the media origin. */
export const ACTIVE_MEDIA_TYPES = new Set(['image/svg+xml']);

/**
 * Headers set on the stored object.
 *
 * - Images, video and audio are shown inline.
 * - SVG can run script: download only, with a sandboxing policy.
 * - Everything else (PDF, Word, zip, any type not known here) is a download with `nosniff`, so the browser never
 *   opens it as a document on the media host. `MEDIA_INLINE_PDF=true` keeps PDFs viewable in the browser, for
 *   sites that link to menus, brochures and the like and whose media host shares nothing with the Admin UI.
 */
export function objectHeadersFor(
  contentType: string,
  env: Record<string, string | undefined> = process.env
): {
  contentType: string;
  contentDisposition?: string;
  contentSecurityPolicy?: string;
  contentTypeOptions?: string;
} {
  if (ACTIVE_MEDIA_TYPES.has(contentType)) {
    return {
      contentType,
      contentDisposition: 'attachment',
      contentSecurityPolicy: "sandbox; default-src 'none'; script-src 'none'; object-src 'none'; base-uri 'none'",
      contentTypeOptions: 'nosniff',
    };
  }
  const kind = MIME_TYPE_MAP[contentType];
  if (kind === 'image' || kind === 'video') return { contentType };
  if (contentType === 'application/pdf' && env.MEDIA_INLINE_PDF === 'true') return { contentType, contentTypeOptions: 'nosniff' };
  return { contentType, contentDisposition: 'attachment', contentTypeOptions: 'nosniff' };
}

const allExtensions = () => Object.values(ALLOWED_EXTENSIONS).flat();

export function extensionOf(filename: string): string | null {
  const ext = filename.split('.').pop()?.toLowerCase();
  return ext && allExtensions().includes(ext) ? ext : null;
}

/** Folder segments: `a`, `a/b`, `a_b-c`. No `.`, `..`, leading slash, or empty segments. */
export const FOLDER_PATTERN = /^[a-z0-9][a-z0-9_-]*(?:\/[a-z0-9][a-z0-9_-]*)*$/;

export function isValidFolder(folder: string | undefined | null): boolean {
  if (folder === undefined || folder === null || folder === '') return true;
  return folder.length <= 255 && FOLDER_PATTERN.test(folder);
}

/**
 * The type the first bytes look like, when it is one of the allowlisted kinds. Returns null for
 * unknown or empty content. SVG is recognised by a leading `<svg` after an optional BOM, XML
 * declaration or doctype — not by the file name.
 */
export function sniffMediaType(buf: Buffer): string | null {
  if (buf.length === 0) return null;

  // PNG
  if (buf.length >= 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) {
    return 'image/png';
  }
  // JPEG
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  // GIF
  if (buf.length >= 6 && /^GIF8[79]a$/.test(buf.subarray(0, 6).toString('latin1'))) return 'image/gif';
  // WebP
  if (
    buf.length >= 12 &&
    buf.subarray(0, 4).toString('latin1') === 'RIFF' &&
    buf.subarray(8, 12).toString('latin1') === 'WEBP'
  ) {
    return 'image/webp';
  }
  // AVI
  if (
    buf.length >= 12 &&
    buf.subarray(0, 4).toString('latin1') === 'RIFF' &&
    buf.subarray(8, 12).toString('latin1') === 'AVI '
  ) {
    return 'video/x-msvideo';
  }
  // PDF
  if (buf.length >= 5 && buf.subarray(0, 5).toString('latin1') === '%PDF-') return 'application/pdf';
  // WebM (EBML)
  if (buf.length >= 4 && buf[0] === 0x1a && buf[1] === 0x45 && buf[2] === 0xdf && buf[3] === 0xa3) {
    return 'video/webm';
  }
  // ISO base media (mp4 / mov / m4a / avif): "ftyp" at offset 4
  if (buf.length >= 12 && buf.subarray(4, 8).toString('latin1') === 'ftyp') {
    const brand = buf.subarray(8, 12).toString('latin1');
    const brands = brand + (buf.length >= 32 ? buf.subarray(16, Math.min(buf.length, 64)).toString('latin1') : '');
    if (/avif|avis|mif1|miaf/.test(brands)) return 'image/avif';
    // M4A audio (major brand or compatible brand)
    if (brand === 'M4A ' || /\bM4A /.test(brands) || brands.includes('M4A ')) return 'audio/mp4';
    if (/qt {2}/.test(brands)) return 'video/quicktime';
    return 'video/mp4';
  }
  // OLE Compound File (legacy .doc)
  if (buf.length >= 8 && buf.subarray(0, 8).equals(Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]))) {
    return 'application/msword';
  }
  // ZIP: .docx when the central directory mentions word/; otherwise application/zip
  if (buf.length >= 4 && buf[0] === 0x50 && buf[1] === 0x4b && (buf[2] === 0x03 || buf[2] === 0x05 || buf[2] === 0x07) && (buf[3] === 0x04 || buf[3] === 0x06 || buf[3] === 0x08)) {
    const probe = buf.subarray(0, Math.min(buf.length, 4096)).toString('latin1');
    if (probe.includes('word/')) return 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
    return 'application/zip';
  }
  // SVG: optional BOM / XML declaration / doctype, then <svg
  if (looksLikeSvg(buf)) return 'image/svg+xml';

  return null;
}

function looksLikeSvg(buf: Buffer): boolean {
  // Cap the scan so a huge file of whitespace cannot stall the loop
  const head = buf.subarray(0, Math.min(buf.length, 4096)).toString('utf8');
  // Strip BOM
  const text = head.charCodeAt(0) === 0xfeff ? head.slice(1) : head;
  let i = 0;
  const skipSpace = () => {
    while (i < text.length && /\s/.test(text[i]!)) i++;
  };
  skipSpace();
  // Optional XML declaration
  if (text.startsWith('<?', i)) {
    const end = text.indexOf('?>', i);
    if (end === -1) return false;
    i = end + 2;
    skipSpace();
  }
  // Optional DOCTYPE (and any other comments / processing instructions before the root)
  for (;;) {
    skipSpace();
    if (text.startsWith('<!--', i)) {
      const end = text.indexOf('-->', i);
      if (end === -1) return false;
      i = end + 3;
      continue;
    }
    if (text.startsWith('<!', i)) {
      // DOCTYPE or similar: find the matching '>'
      const end = text.indexOf('>', i);
      if (end === -1) return false;
      i = end + 1;
      continue;
    }
    break;
  }
  skipSpace();
  return /^<svg[\s>]/i.test(text.slice(i));
}

export interface PreparedMedia {
  filename: string;
  extension: string;
  mimeType: string;
  mediaType: MediaType;
  buffer: Buffer;
}

export type PrepareMediaError =
  | { code: 'TYPE_NOT_ALLOWED'; message: string }
  | { code: 'CONTENT_MISMATCH'; message: string }
  | { code: 'TOO_LARGE'; message: string }
  | { code: 'EMPTY'; message: string };

/**
 * Check a buffer against an allowlisted file name. The sniff must match the extension's MIME
 * family (jpg/jpeg are the same; mp4/mov both sniff as ISO media so either extension is fine for
 * either sniff). Declared MIME from a package is ignored: the extension and the bytes decide.
 */
export function prepareMediaBuffer(
  filename: string,
  buffer: Buffer,
  options: { maxBytes?: number } = {}
): { ok: true; value: PreparedMedia } | { ok: false; error: PrepareMediaError } {
  if (buffer.length === 0) return { ok: false, error: { code: 'EMPTY', message: 'The file is empty' } };

  const extension = extensionOf(filename);
  if (!extension) {
    return { ok: false, error: { code: 'TYPE_NOT_ALLOWED', message: 'File type not allowed' } };
  }
  const mediaType = getMediaTypeFromExtension(filename)!;
  const mimeType = EXTENSION_TO_MIME[extension]!;
  const max = options.maxBytes ?? MAX_FILE_SIZES[mediaType];
  if (buffer.length > max) {
    return {
      ok: false,
      error: {
        code: 'TOO_LARGE',
        message: `File size exceeds limit of ${Math.round(max / (1024 * 1024))}MB`,
      },
    };
  }

  const sniffed = sniffMediaType(buffer);
  if (!sniffed || !sniffMatches(extension, mimeType, sniffed)) {
    return {
      ok: false,
      error: {
        code: 'CONTENT_MISMATCH',
        message: 'File content does not match the declared file type',
      },
    };
  }

  // Prefer the allowlisted MIME for the extension (image/jpg → image/jpeg already normalised)
  return {
    ok: true,
    value: { filename, extension, mimeType, mediaType, buffer },
  };
}

/** ISO media brands can be either video/mp4 or video/quicktime; avif is its own. */
function sniffMatches(extension: string, declared: string, sniffed: string): boolean {
  if (declared === sniffed) return true;
  // JPEG aliases
  if (declared === 'image/jpeg' && sniffed === 'image/jpeg') return true;
  // mp4 / mov share the ISO container; allow either extension for either sniff
  if (
    (extension === 'mp4' || extension === 'mov') &&
    (sniffed === 'video/mp4' || sniffed === 'video/quicktime')
  ) {
    return true;
  }
  // m4a is ISO-BMFF audio; some encoders still write a video/mp4 brand set
  if (extension === 'm4a' && (sniffed === 'audio/mp4' || sniffed === 'video/mp4')) {
    return true;
  }
  return false;
}

/** The max response size for a URL upload of this file name (extension already allowlisted). */
export function maxBytesForFilename(filename: string): number {
  const mediaType = getMediaTypeFromExtension(filename);
  return mediaType ? MAX_FILE_SIZES[mediaType] : MAX_FILE_SIZES.raw;
}
