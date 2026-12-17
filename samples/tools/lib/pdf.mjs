/**
 * A minimal PDF writer for generated sample documents (the DJ demo's press kit): A4 pages with text in the
 * standard Helvetica fonts, filled rectangles, lines and JPEG images. No dependencies; deterministic output.
 *
 *   const doc = new PdfDoc({ title, author });
 *   const page = doc.page();                       // A4 in points, y measured from the top
 *   page.rect(x, y, w, h, '#112233');
 *   page.text(x, y, 'Hello', { size: 12, bold: true, color: '#000' });   // y is the baseline
 *   y = page.paragraph(x, y, width, longText, { size: 10.5 });
 *   page.image(jpegBuffer, x, y, w, h);
 *   fs.writeFileSync('kit.pdf', doc.build());
 */

/** Helvetica and Helvetica-Bold advance widths (per 1000 em) for ASCII 32-126, from the standard font metrics. */
const HELV = [278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556, 1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556, 333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556, 556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584];
const HELV_BOLD = [278, 333, 474, 556, 556, 889, 722, 238, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 333, 333, 584, 584, 584, 611, 975, 722, 722, 722, 722, 667, 611, 778, 722, 278, 556, 722, 611, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 333, 278, 333, 584, 556, 333, 556, 611, 556, 611, 556, 333, 611, 611, 278, 278, 556, 278, 889, 611, 611, 611, 611, 389, 556, 333, 611, 556, 778, 556, 556, 500, 389, 280, 389, 584];

/** Typographic characters → WinAnsi codes (the encoding used for the standard fonts here). */
const WINANSI = { '\u2019': 0x92, '\u2018': 0x91, '\u201c': 0x93, '\u201d': 0x94, '\u2013': 0x96, '\u2014': 0x97, '\u2022': 0x95, '\u00b7': 0xb7, '\u00e9': 0xe9, '\u00a9': 0xa9, '\u2026': 0x85, '\u00d7': 0xd7 };
const WIDE = { 0x92: 222, 0x91: 222, 0x93: 333, 0x94: 333, 0x96: 556, 0x97: 1000, 0x95: 350, 0xb7: 278, 0xe9: 556, 0xa9: 737, 0x85: 1000, 0xd7: 584 };

export function textWidth(s, size, bold = false) {
  const table = bold ? HELV_BOLD : HELV;
  let w = 0;
  for (const ch of s) {
    const c = ch.charCodeAt(0);
    w += c >= 32 && c <= 126 ? table[c - 32] : WIDE[WINANSI[ch]] ?? 556;
  }
  return (w * size) / 1000;
}

function encodeText(s) {
  let out = '';
  for (const ch of s) {
    const code = WINANSI[ch] ?? ch.charCodeAt(0);
    if (code === 0x28 || code === 0x29 || code === 0x5c) out += `\\${String.fromCharCode(code)}`;
    else if (code < 32 || code > 255) out += '?';
    else if (code > 126) out += `\\${code.toString(8).padStart(3, '0')}`;
    else out += String.fromCharCode(code);
  }
  return out;
}

const rgb = (hex) => {
  const n = parseInt(hex.replace('#', ''), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => (v / 255).toFixed(3)).join(' ');
};

/** JPEG width and height from its SOF marker. */
function jpegSize(buf) {
  let o = 2;
  while (o < buf.length) {
    if (buf[o] !== 0xff) {
      o++;
      continue;
    }
    const marker = buf[o + 1];
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) return { width: buf.readUInt16BE(o + 7), height: buf.readUInt16BE(o + 5) };
    o += 2 + buf.readUInt16BE(o + 2);
  }
  throw new Error('not a JPEG');
}

export const A4 = { width: 595.28, height: 841.89 };
const n2 = (v) => v.toFixed(2);

class Page {
  constructor(doc) {
    this.doc = doc;
    this.ops = [];
  }
  rect(x, y, w, h, color) {
    this.ops.push(`${rgb(color)} rg ${n2(x)} ${n2(A4.height - y - h)} ${n2(w)} ${n2(h)} re f`);
  }
  line(x1, y1, x2, y2, color, width = 1) {
    this.ops.push(`${rgb(color)} RG ${width} w ${n2(x1)} ${n2(A4.height - y1)} m ${n2(x2)} ${n2(A4.height - y2)} l S`);
  }
  text(x, y, s, { size = 11, bold = false, color = '#111111', align = 'left', width = 0 } = {}) {
    let tx = x;
    if (align !== 'left') {
      const w = textWidth(s, size, bold);
      tx = align === 'center' ? x + (width - w) / 2 : x + width - w;
    }
    this.ops.push(`BT /${bold ? 'F2' : 'F1'} ${size} Tf ${rgb(color)} rg ${n2(tx)} ${n2(A4.height - y)} Td (${encodeText(s)}) Tj ET`);
  }
  /** Word-wrapped text starting at baseline y; returns the baseline after the last line. */
  paragraph(x, y, width, s, { size = 10.5, leading = size * 1.45, bold = false, color = '#222222' } = {}) {
    let line = '';
    for (const word of s.split(/\s+/)) {
      const next = line ? `${line} ${word}` : word;
      if (line && textWidth(next, size, bold) > width) {
        this.text(x, y, line, { size, bold, color });
        y += leading;
        line = word;
      } else line = next;
    }
    if (line) {
      this.text(x, y, line, { size, bold, color });
      y += leading;
    }
    return y;
  }
  image(jpeg, x, y, w, h) {
    const name = this.doc.addImage(jpeg);
    this.ops.push(`q ${n2(w)} 0 0 ${n2(h)} ${n2(x)} ${n2(A4.height - y - h)} cm /${name} Do Q`);
  }
}

export class PdfDoc {
  constructor({ title = '', author = '', subject = '' } = {}) {
    this.info = { title, author, subject };
    this.pages = [];
    this.imageList = [];
  }
  page() {
    const p = new Page(this);
    this.pages.push(p);
    return p;
  }
  addImage(jpeg) {
    const found = this.imageList.findIndex((i) => i.data === jpeg);
    if (found >= 0) return `Im${found + 1}`;
    this.imageList.push({ data: jpeg, ...jpegSize(jpeg) });
    return `Im${this.imageList.length}`;
  }
  build() {
    const objects = [];
    const add = (body) => objects.push(body);
    add('<< /Type /Catalog /Pages 2 0 R >>'); // 1
    add(null); // 2: pages, filled in below
    add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>'); // 3
    add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>'); // 4
    const str = (s) => `(${encodeText(s)})`;
    add(`<< /Title ${str(this.info.title)} /Author ${str(this.info.author)} /Subject ${str(this.info.subject)} /Producer (Loomwork sample tools) >>`); // 5
    const imageIds = this.imageList.map((img) =>
      add({ stream: img.data, dict: `/Type /XObject /Subtype /Image /Width ${img.width} /Height ${img.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode` })
    );
    const xobjects = imageIds.map((id, i) => `/Im${i + 1} ${id} 0 R`).join(' ');
    const kids = this.pages.map((p) => {
      const contentId = add({ stream: Buffer.from(p.ops.join('\n'), 'latin1'), dict: '' });
      return add(
        `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${A4.width} ${A4.height}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> /XObject << ${xobjects} >> >> /Contents ${contentId} 0 R >>`
      );
    });
    objects[1] = `<< /Type /Pages /Kids [${kids.map((k) => `${k} 0 R`).join(' ')}] /Count ${kids.length} >>`;

    const head = Buffer.from('%PDF-1.4\n%\xe2\xe3\xcf\xd3\n', 'latin1');
    const chunks = [head];
    let offset = head.length;
    const offsets = objects.map((o, i) => {
      const at = offset;
      const buf =
        typeof o === 'string'
          ? Buffer.from(`${i + 1} 0 obj\n${o}\nendobj\n`, 'latin1')
          : Buffer.concat([Buffer.from(`${i + 1} 0 obj\n<< ${o.dict} /Length ${o.stream.length} >>\nstream\n`, 'latin1'), o.stream, Buffer.from('\nendstream\nendobj\n', 'latin1')]);
      chunks.push(buf);
      offset += buf.length;
      return at;
    });
    const xref = `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`;
    chunks.push(Buffer.from(`${xref}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R /Info 5 0 R >>\nstartxref\n${offset}\n%%EOF\n`, 'latin1'));
    return Buffer.concat(chunks);
  }
}
