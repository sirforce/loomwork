import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { countEmbeds, importedHtml, mediaKey, plainText, rewriteMediaUrls, sanitizeImportedHtml, shortcodes, withParagraphs } from '../../../src/modules/blog-import/html.js';
import { authorNames, importRef, isSiteName, itemSlug, oldPath, onSourceHost, pagePaths, sourceHost, targetStatus, toSlug, validEmail } from '../../../src/modules/blog-import/plan.js';
import { parseBlogExport, type ParsedItem } from '../../../src/modules/blog-import/parse.js';

describe('HTML from an export', () => {
  it('keeps what a post is made of', () => {
    const html = '<h2>Title</h2><p>Text with <strong>bold</strong>, <em>em</em> and a <a href="https://old.example/x" title="t">link</a>.</p><ul><li>One</li></ul><blockquote>Quote</blockquote><pre><code>code</code></pre><figure><img src="https://old.example/a.jpg" alt="A" width="300" height="200"><figcaption>Cap</figcaption></figure><table><tr><th scope="col">H</th><td colspan="2">D</td></tr></table>';
    expect(sanitizeImportedHtml(html)).toBe(html.replace('<img src="https://old.example/a.jpg" alt="A" width="300" height="200">', '<img src="https://old.example/a.jpg" alt="A" width="300" height="200" />'));
  });

  it.each([
    ['a script, with what is in it', '<p>a</p><script>alert(1)</script>', '<p>a</p>'],
    ['an event attribute', '<p onclick="x()">a</p>', '<p>a</p>'],
    ['a javascript: link, in any case and with whitespace', '<a href="JaVa\tScRiPt:alert(1)">x</a>', '<a>x</a>'],
    ['a data: link', '<a href="data:text/html,<script>alert(1)</script>">x</a>', '<a>x</a>'],
    ['a vbscript: link', '<a href="vbscript:x">x</a>', '<a>x</a>'],
    ['a protocol-relative link', '<a href="//evil.example/x">x</a>', '<a>x</a>'],
    ['an image with onerror', '<img src="https://old.example/a.jpg" onerror="alert(1)">', '<img src="https://old.example/a.jpg" />'],
    ['an image with a javascript: source', '<img src="javascript:alert(1)">', ''],
    ['an image with a data: source', '<img src="data:image/svg+xml,<svg onload=alert(1)>">', ''],
    ['an iframe', '<p>a</p><iframe src="https://evil.example"></iframe>', '<p>a</p>'],
    ['an object and an embed', '<object data="x.swf"><param name="a"></object><embed src="x.swf">', ''],
    ['a style element and a style attribute', '<style>body{display:none}</style><p style="position:fixed">a</p>', '<p>a</p>'],
    ['a stylesheet link and a meta refresh', '<link rel="stylesheet" href="https://evil.example/x.css"><meta http-equiv="refresh" content="0;url=https://evil.example">a', 'a'],
    ['a form, with its fields', '<form action="https://evil.example"><input name="password"><button>Go</button></form><p>a</p>', '<p>a</p>'],
    ['svg and math, with what is in them', '<svg onload="alert(1)"><a xlink:href="javascript:alert(1)">x</a></svg><math><mi xlink:href="javascript:alert(1)">y</mi></math>z', 'z'],
    ['a base element', '<base href="https://evil.example/">a', 'a'],
    ['classes and ids', '<p class="block" id="x">a</p>', '<p>a</p>'],
    ['comments, the export\'s block markers among them', '<!-- wp:paragraph --><p>a</p><!-- /wp:paragraph --><!--[if IE]><script>x</script><![endif]-->', '<p>a</p>'],
    ['target and rel on links', '<a href="https://old.example/" target="_blank" rel="opener">a</a>', '<a href="https://old.example/">a</a>'],
    ['srcset, which names old files', '<img src="https://old.example/a.jpg" srcset="https://old.example/a-300.jpg 300w">', '<img src="https://old.example/a.jpg" />'],
    ['markup that tries to rebuild itself', '<scr<script>ipt>alert(1)</scr</script>ipt>', 'ipt&gt;alert(1)ipt&gt;'],
  ])('removes %s', (_name, input, expected) => {
    expect(sanitizeImportedHtml(input)).toBe(expected);
  });

  it('leaves nothing executable of the hostile fixture', async () => {
    const items: ParsedItem[] = [];
    const file = fileURLToPath(new URL('../../fixtures/blog-export/hostile-content.xml', import.meta.url));
    await parseBlogExport((async function* () { yield readFileSync(file); })(), { item: (i) => void items.push(i) });
    const out = importedHtml(items[0]!.content);
    expect(out.html).not.toMatch(/<script|javascript:|vbscript:|data:|onerror|onclick|onload|<iframe|<object|<embed|<style|<link|<form|<input|<svg|<math|evil\.example\/(frame|steal|x\.css)/i);
    expect(out.html).toContain('<a href="https://old.harbor.example/ok/">kept link</a>');
    expect(out.embeds).toBe(5);
    expect(plainText(items[0]!.title)).toBe('Hello world');
    expect(plainText(items[0]!.excerpt)).toBe('Short');
  });

  it('titles and names are text: markup goes, entities are read once', () => {
    expect(plainText('Winter &amp; the harbor')).toBe('Winter & the harbor');
    expect(plainText('<b>Fish</b> &amp; <i>chips</i>')).toBe('Fish & chips');
    expect(plainText('&lt;script&gt;alert(1)&lt;/script&gt;')).toBe('<script>alert(1)</script>');
    expect(plainText('&amp;lt;b&amp;gt;')).toBe('&lt;b&gt;');
    expect(plainText('It&#8217;s &#x201C;quoted&#x201D; &hellip;')).toBe('It’s “quoted” …');
    expect(plainText('a&#0;b&#7;c&#xD800;d')).toBe('abcd');
    expect(plainText('  many\n\n  lines\tand   spaces ')).toBe('many lines and spaces');
    expect(plainText('x'.repeat(400))).toHaveLength(255);
    expect(plainText('<img src=x onerror=alert(1)>Mallory')).toBe('Mallory');
  });

  it('classic text gets paragraphs; text that has any block markup is left exactly as it is', () => {
    expect(withParagraphs('First line.\n\nSecond paragraph\nwith a break.\r\n\r\nThird.')).toBe('<p>First line.</p>\n<p>Second paragraph<br>with a break.</p>\n<p>Third.</p>');
    for (const kept of ['<p>Already</p>\n\n<p>marked up</p>', '<!-- wp:paragraph -->\n<p>Blocks</p>', '<pre>line1\n\nline2</pre>', 'Intro\n\n<ul>\n<li>a</li>\n\n<li>b</li>\n</ul>', 'Intro\n\n<h2>Head</h2>\n\nOutro', '   ']) {
      expect(withParagraphs(kept), kept).toBe(kept);
    }
    // A part that is one captioned image is not wrapped; it becomes a figure afterwards
    const classic = importedHtml('Intro line.\n\n[caption id="a" width="300"]<img src="https://old.example/a.jpg" alt="" /> The plan[/caption]\n\nOutro.');
    expect(classic.html).toBe('<p>Intro line.</p>\n<figure><img src="https://old.example/a.jpg" alt="" /><figcaption>The plan</figcaption></figure>\n<p>Outro.</p>');
    // Code samples and lists in classic posts come through whole
    expect(importedHtml('<pre>line1\n\nline2</pre>').html).toBe('<pre>line1\n\nline2</pre>');
    expect(importedHtml('Before\n\n<script>alert(1)</script>\n\nAfter').html).toBe('<p>Before</p>\n\n<p>After</p>');
  });

  it('a caption becomes a figure; other shortcodes are counted and left; words in brackets are not shortcodes', () => {
    const { html, report } = shortcodes('[caption id="attachment_2" align="alignnone" width="300"]<a href="https://old.example/full.jpg"><img src="https://old.example/a.jpg" alt="" /></a> The plan[/caption] and [gallery ids="1,2"] then [gallery] and [video src="a.mp4"][/video] but [sic] and [1] stay, as does [citation needed].');
    expect(html).toContain('<figure><img src="https://old.example/a.jpg" alt="" /><figcaption>The plan</figcaption></figure>');
    expect(html).toContain('[gallery ids="1,2"]');
    expect(report).toEqual({ captions: 1, left: { gallery: 2, video: 1 } });
    expect(shortcodes('[caption]no image here[/caption]').html).toBe('no image here');
  });

  it('counts the embeds it will remove', () => {
    expect(countEmbeds('<iframe src="a"></iframe><IFRAME></IFRAME><object></object><embed><script></script><p>iframe</p>')).toBe(5);
  });

  it('gives imported files their new addresses: sized variants, www or not, http or https; and touches nothing else', () => {
    const moved = new Map([[mediaKey('https://old.example/files/uploads/2026/01/ice.jpg')!, 'https://media.example/new/ice.jpg'], [mediaKey('http://www.old.example/files/plan.v2.png')!, 'https://media.example/new/plan.png']]);
    const html = '<img src="https://old.example/files/uploads/2026/01/ice-1024x683.jpg"><a href="http://www.old.example/files/uploads/2026/01/ice.jpg">full</a> <img src="//old.example/files/uploads/2026/01/ice-scaled.jpg"> <img src="https://old.example/files/plan.v2-300x200.png?ver=2"> <img src="https://old.example/files/uploads/2026/01/ice-cream.jpg"> <img src="https://other.example/files/uploads/2026/01/ice.jpg"> <a href="https://old.example/files/uploads/2026/01/ice.jpg.exe">x</a> <a href="https://old.example/files/uploads/2026/01/ICE.jpg">case</a>';
    const out = rewriteMediaUrls(html, moved, 'old.example');
    expect(out.replaced).toBe(4);
    expect(out.html).toBe('<img src="https://media.example/new/ice.jpg"><a href="https://media.example/new/ice.jpg">full</a> <img src="https://media.example/new/ice.jpg"> <img src="https://media.example/new/plan.png"> <img src="https://old.example/files/uploads/2026/01/ice-cream.jpg"> <img src="https://other.example/files/uploads/2026/01/ice.jpg"> <a href="https://old.example/files/uploads/2026/01/ice.jpg.exe">x</a> <a href="https://old.example/files/uploads/2026/01/ICE.jpg">case</a>');
    // A new address is put in as an address: nothing in it can end the attribute it lands in, or act as a pattern
    const odd = rewriteMediaUrls('<img src="https://old.example/a.jpg">', new Map([[mediaKey('https://old.example/a.jpg')!, 'https://m.example/$&$1"><script>.jpg']]), 'old.example');
    expect(odd.html).toBe('<img src="https://m.example/$&$1%22%3E%3Cscript%3E.jpg">');
    expect(rewriteMediaUrls('x', new Map(), 'old.example')).toEqual({ html: 'x', replaced: 0 });
    expect(mediaKey('not an address')).toBeNull();
  });

  it('none of it can be made slow: text built to trip a pattern is done in a blink', () => {
    const timed = (fn: () => unknown) => { const t = Date.now(); fn(); return Date.now() - t; };
    const open = `[caption]${'<img '.repeat(80_000)}[/caption]`;
    const never = '[caption]'.repeat(40_000);
    const brackets = '['.repeat(200_000) + ']'.repeat(200_000);
    const tags = '<'.repeat(100_000) + 'img' + '>'.repeat(100_000);
    const links = '<a href="x">'.repeat(30_000);
    for (const [name, text] of [['an image tag that never ends, many times', open], ['captions never closed', never], ['brackets', brackets], ['angle brackets', tags], ['links', links]] as const) {
      expect(timed(() => shortcodes(text)), name).toBeLessThan(1500);
      expect(timed(() => withParagraphs(text)), name).toBeLessThan(1500);
      expect(timed(() => countEmbeds(text)), name).toBeLessThan(1500);
    }
    expect(timed(() => importedHtml(open)), 'the whole treatment').toBeLessThan(4000);
    // 5,000 files and a long text: one walk of the text, not one per file
    const many = new Map(Array.from({ length: 5000 }, (_, i) => [mediaKey(`https://old.example/files/${i}.jpg`)!, `https://m.example/${i}.jpg`]));
    const long = Array.from({ length: 2000 }, (_, i) => `<p>Words <img src="https://old.example/files/${i}-300x200.jpg"> more words https://old.example/other/${i}</p>`).join('');
    let out = { html: '', replaced: 0 };
    expect(timed(() => { out = rewriteMediaUrls(long, many, 'old.example'); })).toBeLessThan(500);
    expect(out.replaced).toBe(2000);
  });
});

describe('planning', () => {
  it('finds the source host, and tells its addresses from others', () => {
    expect(sourceHost('', 'https://www.Old.Harbor.example/blog')).toBe('old.harbor.example');
    expect(sourceHost('javascript:alert(1)', 'ftp://x.example', 'http://localhost', 'not a url')).toBeNull();
    // The source host is where files are fetched from, and the file names it: only a name a site on the
    // internet has. No address in numbers in any spelling, no name that only means something inside a network.
    for (const inside of ['http://127.0.0.1', 'http://169.254.169.254', 'http://2130706433', 'http://0x7f.1', 'http://017700000001', 'http://[::1]', 'http://[fd00::1]', 'http://localhost.', 'http://metadata.google.internal', 'http://db.internal', 'http://printer.local', 'http://router.lan', 'http://intranet', 'http://10.0.0.5', 'http://1.2.3.4', 'http://a_b.example']) {
      expect(sourceHost(inside), inside).toBeNull();
    }
    for (const ok of ['old.harbor.example', 'xn--bcher-kva.example', 'a.co', 'old-site.test']) expect(isSiteName(ok), ok).toBe(true);
    for (const ok of ['https://old.harbor.example/a.jpg', 'http://www.old.harbor.example/a.jpg', 'https://OLD.harbor.example:443/a']) expect(onSourceHost(ok, 'old.harbor.example'), ok).toBe(true);
    for (const no of ['https://evil.example/a.jpg', 'https://old.harbor.example.evil.example/a.jpg', 'https://evil.example/old.harbor.example', 'https://old.harbor.example@evil.example/a', 'https://user:pw@old.harbor.example/a', 'https://old.harbor.example:8443/a', 'ftp://old.harbor.example/a', 'http://169.254.169.254/latest', '//old.harbor.example/a', 'file:///etc/passwd', 'https://sub.old.harbor.example/a']) {
      expect(onSourceHost(no, 'old.harbor.example'), no).toBe(false);
    }
  });

  it('makes slugs safe', () => {
    expect(toSlug('Winter & the Harbor!')).toBe('winter-the-harbor');
    expect(toSlug('../../etc/passwd')).toBe('etc-passwd');
    expect(toSlug('Crème brûlée à la Straße')).toBe('creme-brulee-a-la-strasse');
    expect(toSlug('%e3%81%82%e3%81%84')).toBe('');
    expect(toSlug('caf%C3%A9-au-lait')).toBe('cafe-au-lait');
    expect(toSlug('%zz-bad-escape')).toBe('zz-bad-escape');
    expect(toSlug('<script>')).toBe('script');
    expect(toSlug('a'.repeat(300))).toHaveLength(100);
    expect(toSlug('---')).toBe('');
    const item = { slug: '', title: '', source_id: '102', type: 'post' };
    expect(itemSlug({ ...item, slug: 'thrown-away__trashed' }, 'x')).toBe('thrown-away');
    expect(itemSlug(item, 'Spring plans')).toBe('spring-plans');
    expect(itemSlug(item, '日本語')).toBe('post-102');
  });

  it('takes the path of an old address, when it has one worth redirecting', () => {
    const host = 'old.harbor.example';
    expect(oldPath('https://old.harbor.example/2026/01/winter-harbor/', host)).toBe('/2026/01/winter-harbor');
    expect(oldPath('http://www.old.harbor.example//about//team/?utm=1#x', host)).toBe('/about/team');
    expect(oldPath('https://old.harbor.example/caf%C3%A9/', host)).toBe('/café');
    for (const none of ['https://old.harbor.example/?p=102', 'https://old.harbor.example/', 'https://evil.example/x/', 'javascript:alert(1)', 'https://old.harbor.example/a*b/', `https://old.harbor.example/${'x'.repeat(1100)}`, '']) expect(oldPath(none, host), none).toBeNull();
  });

  it('decides a status: drafts unless told to keep, and never published with a password', () => {
    const item = (status: string, has_password = false) => ({ status, has_password });
    for (const status of ['publish', 'draft', 'pending', 'private', 'future', 'weird']) expect(targetStatus(item(status), 'draft').status).toBe('draft');
    expect(targetStatus(item('publish'), 'keep')).toEqual({ status: 'published' });
    expect(targetStatus(item('private'), 'keep')).toMatchObject({ status: 'draft', note: expect.stringContaining('private') });
    expect(targetStatus(item('future'), 'keep')).toMatchObject({ status: 'draft', note: expect.stringContaining('scheduled') });
    expect(targetStatus(item('pending'), 'keep')).toEqual({ status: 'draft' });
    expect(targetStatus(item('publish', true), 'keep')).toMatchObject({ status: 'draft', note: expect.stringContaining('password') });
  });

  it('turns a page hierarchy into paths; a missing parent or a loop puts the page at the top', () => {
    const paths = pagePaths([
      { source_id: '1', parent: null, slug: 'about' },
      { source_id: '2', parent: '1', slug: 'team' },
      { source_id: '3', parent: '2', slug: 'ada' },
      { source_id: '4', parent: '99', slug: 'orphan' },
      { source_id: '5', parent: '6', slug: 'loop-a' },
      { source_id: '6', parent: '5', slug: 'loop-b' },
      { source_id: '7', parent: '7', slug: 'self' },
    ]);
    expect(paths.get('3')).toEqual(['about', 'team', 'ada']);
    expect(paths.get('4')).toEqual(['orphan']);
    expect(paths.get('5')).toEqual(['loop-b', 'loop-a']);
    expect(paths.get('7')).toEqual(['self']);
  });

  it('names an author from what there is, and takes only a real email address', () => {
    const a = { first_name: '', last_name: '', display_name: '', login: 'ada' };
    expect(authorNames({ ...a, first_name: 'Ada', last_name: 'Lovelace' })).toEqual({ first: 'Ada', last: 'Lovelace' });
    expect(authorNames({ ...a, display_name: 'Ada King Lovelace' })).toEqual({ first: 'Ada King', last: 'Lovelace' });
    expect(authorNames({ ...a, display_name: 'Grace' })).toEqual({ first: 'Grace', last: '' });
    expect(authorNames(a)).toEqual({ first: 'ada', last: '' });
    expect(validEmail(' Ada@Harbor.example ')).toBe('ada@harbor.example');
    for (const bad of ['not-an-email', 'a@b', 'a b@c.example', '<a@b.example>', 'a@b.example\nBcc: x@y.example', '"a"@b.example', `${'x'.repeat(70)}@b.example`]) expect(validEmail(bad), bad).toBeNull();
  });

  it('builds the reference a later import matches on', () => {
    expect(importRef('old.harbor.example', '101')).toBe('blog:old.harbor.example:101');
  });
});
