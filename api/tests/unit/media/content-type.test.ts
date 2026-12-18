import { describe, it, expect } from 'vitest';
import {
  FOLDER_PATTERN,
  isValidFolder,
  objectHeadersFor,
  prepareMediaBuffer,
  sniffMediaType,
} from '../../../src/modules/media/content-type.js';

const png = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52, 0x00, 0x00, 0x00, 0x01,
  0x00, 0x00, 0x00, 0x01, 0x08, 0x02, 0x00, 0x00, 0x00, 0x90, 0x77, 0x53, 0xde,
]);
const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46]);
const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');
const svgXml = Buffer.from('<?xml version="1.0"?><!DOCTYPE svg PUBLIC "-//W3C//DTD SVG 1.1//EN" "http://www.w3.org/Graphics/SVG/1.1/DTD/svg11.dtd"><svg xmlns="http://www.w3.org/2000/svg"/>');
const html = Buffer.from('<!DOCTYPE html><html><script>alert(1)</script></html>');
const pdf = Buffer.from('%PDF-1.4\n%âãÏÓ\n');

describe('isValidFolder', () => {
  it.each(['', undefined, null, 'blog', 'a', 'a1', 'blog_posts', 'a/b', 'a-b/c_d'])('allows %s', (folder) => {
    expect(isValidFolder(folder)).toBe(true);
  });

  it.each(['../x', '..', '.', '/abs', 'A', 'Blog', 'a b', 'a.', '.a', 'a/../b', 'a//b', 'a/', '/a', 'x' + 'y'.repeat(255)])(
    'refuses %s',
    (folder) => {
      expect(isValidFolder(folder)).toBe(false);
    }
  );

  it('matches the documented pattern', () => {
    expect(FOLDER_PATTERN.test('org-uploads/2024')).toBe(true);
    expect(FOLDER_PATTERN.test('../other')).toBe(false);
  });
});

describe('sniffMediaType', () => {
  it('recognises allowlisted kinds by content', () => {
    expect(sniffMediaType(png)).toBe('image/png');
    expect(sniffMediaType(jpeg)).toBe('image/jpeg');
    expect(sniffMediaType(svg)).toBe('image/svg+xml');
    expect(sniffMediaType(svgXml)).toBe('image/svg+xml');
    expect(sniffMediaType(pdf)).toBe('application/pdf');
  });

  it('recognises M4A audio and generic ZIP archives', () => {
    const m4a = Buffer.alloc(32);
    m4a.writeUInt32BE(28, 0);
    m4a.write('ftyp', 4);
    m4a.write('M4A ', 8);
    expect(sniffMediaType(m4a)).toBe('audio/mp4');

    const zip = Buffer.from([0x50, 0x4b, 0x03, 0x04, 0x14, 0x00, 0x00, 0x00, 0x00, 0x00]);
    expect(sniffMediaType(zip)).toBe('application/zip');
  });

  it('refuses HTML and empty buffers', () => {
    expect(sniffMediaType(html)).toBeNull();
    expect(sniffMediaType(Buffer.alloc(0))).toBeNull();
    expect(sniffMediaType(Buffer.from('not a file'))).toBeNull();
  });
});

describe('prepareMediaBuffer', () => {
  it('accepts matching extension and content', () => {
    const ok = prepareMediaBuffer('hero.png', png);
    expect(ok.ok).toBe(true);
    if (ok.ok) expect(ok.value.mimeType).toBe('image/png');
  });

  it('refuses a PNG named as JPEG, an HTML file named as SVG, and an unknown extension', () => {
    expect(prepareMediaBuffer('hero.jpg', png).ok).toBe(false);
    expect(prepareMediaBuffer('x.svg', html).ok).toBe(false);
    expect(prepareMediaBuffer('x.exe', png).ok).toBe(false);
  });

  it('accepts SVG by content with an .svg name, including with a script payload', () => {
    const ok = prepareMediaBuffer('logo.svg', svg);
    expect(ok.ok).toBe(true);
    if (ok.ok) expect(ok.value.mimeType).toBe('image/svg+xml');
  });

  it('enforces the per-type size cap', () => {
    const big = Buffer.concat([png, Buffer.alloc(11 * 1024 * 1024)]);
    const result = prepareMediaBuffer('big.png', big);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe('TOO_LARGE');
  });
});

describe('objectHeadersFor', () => {
  it('adds attachment + sandbox headers for SVG, nothing extra for PNG', () => {
    const svgHeaders = objectHeadersFor('image/svg+xml');
    expect(svgHeaders.contentDisposition).toBe('attachment');
    expect(svgHeaders.contentSecurityPolicy).toMatch(/sandbox/);
    expect(svgHeaders.contentTypeOptions).toBe('nosniff');
    expect(objectHeadersFor('image/png')).toEqual({ contentType: 'image/png' });
  });

  it('serves ZIP as an attachment with nosniff', () => {
    expect(objectHeadersFor('application/zip')).toEqual({
      contentType: 'application/zip',
      contentDisposition: 'attachment',
      contentTypeOptions: 'nosniff',
    });
  });
});

describe('objectHeadersFor documents', () => {
  const download = (contentType: string) => ({ contentType, contentDisposition: 'attachment', contentTypeOptions: 'nosniff' });

  it('serves PDFs and Word documents as downloads with nosniff, never inline on the media host', () => {
    for (const type of ['application/pdf', 'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document']) {
      expect(objectHeadersFor(type)).toEqual(download(type));
    }
  });

  it('a type it does not know is a download too', () => {
    expect(objectHeadersFor('application/octet-stream')).toEqual(download('application/octet-stream'));
    expect(objectHeadersFor('text/html')).toEqual(download('text/html'));
  });

  it('images, video and audio stay inline', () => {
    for (const type of ['image/jpeg', 'image/webp', 'image/avif', 'video/mp4', 'video/webm', 'audio/mp4']) {
      expect(objectHeadersFor(type)).toEqual({ contentType: type });
    }
  });

  it('MEDIA_INLINE_PDF=true keeps PDFs viewable in the browser, still with nosniff', () => {
    expect(objectHeadersFor('application/pdf', { MEDIA_INLINE_PDF: 'true' })).toEqual({ contentType: 'application/pdf', contentTypeOptions: 'nosniff' });
    expect(objectHeadersFor('application/msword', { MEDIA_INLINE_PDF: 'true' })).toEqual(download('application/msword'));
  });
});

describe('prepareMediaBuffer for zip and m4a', () => {
  it('accepts a ZIP archive named .zip', () => {
    const zip = Buffer.from([0x50, 0x4b, 0x03, 0x04, 0x14, 0x00, 0x00, 0x00]);
    const ok = prepareMediaBuffer('press.zip', zip);
    expect(ok.ok).toBe(true);
    if (ok.ok) expect(ok.value.mimeType).toBe('application/zip');
  });

  it('accepts an M4A named .m4a', () => {
    const m4a = Buffer.alloc(32);
    m4a.writeUInt32BE(28, 0);
    m4a.write('ftyp', 4);
    m4a.write('M4A ', 8);
    const ok = prepareMediaBuffer('mix.m4a', m4a);
    expect(ok.ok).toBe(true);
    if (ok.ok) expect(ok.value.mimeType).toBe('audio/mp4');
  });
});
