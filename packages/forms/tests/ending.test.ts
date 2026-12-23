/** Spec 080: the allowlist for an ending's rich content, its sanitizer and the definition checks. */
import { describe, it, expect } from 'vitest';
import {
  endingBodyProblems,
  sanitizeEndingBody,
  endingButtonProblems,
  isEndingHref,
  isEndingButtonUrl,
  isEndingPagePath,
  parseEndingPage,
  validateDefinition,
  ENDING_BODY_MAX,
  ENDING_BODY_TAGS,
  type FormDefinition,
} from '../src/index.js';

const GOOD =
  '<p>We will reply to <strong>{email}</strong> &amp; <em>soon</em>.<br>Really<br/>now<br /></p>' +
  '<h3>Next</h3><h4>Then</h4><ul><li><b>a</b></li><li><i>b</i> <u>c</u></li></ul><ol><li>one</li></ol>' +
  '<blockquote><p>Quote</p></blockquote>' +
  '<p><a href="https://example.com/a?b=1&amp;c=2">site</a> <a href="mailto:hi@example.com">mail</a> ' +
  '<a href="tel:+15551234567">call</a> <a href="/work">work</a> <a href="HTTP://EXAMPLE.COM">caps</a></p>';

describe('endingBodyProblems', () => {
  it('accepts every tag of the allowlist, the four kinds of address, entities and variables in text', () => {
    expect(ENDING_BODY_TAGS).toEqual(['p', 'br', 'strong', 'b', 'em', 'i', 'u', 'a', 'ul', 'ol', 'li', 'h3', 'h4', 'blockquote']);
    expect(endingBodyProblems(GOOD)).toEqual([]);
    expect(endingBodyProblems('')).toEqual([]);
    expect(endingBodyProblems('plain text, 1 > 0 &amp; 2 &lt; 3, AT&T, {name}')).toEqual([]);
    expect(endingBodyProblems('<P>Upper <STRONG>case</STRONG></P>')).toEqual([]);
  });

  it('refuses other tags, by name', () => {
    expect(endingBodyProblems('<p>a</p><script>alert(1)</script>')).toEqual(['<script> is not allowed']);
    expect(endingBodyProblems('<ScRiPt>alert(1)</sCrIpT>')).toEqual(['<script> is not allowed']);
    for (const tag of ['img', 'iframe', 'style', 'svg', 'math', 'object', 'embed', 'form', 'input', 'table', 'h1', 'h2', 'div', 'span', 'link', 'meta', 'base', 'video', 'details', 'template', 'my-tag', 'a:b']) {
      expect(endingBodyProblems(`<${tag}>x</${tag}>`), tag).toContain(`<${tag}> is not allowed`);
    }
    expect(endingBodyProblems('<img src=x onerror=alert(1)>')).toContain('<img> is not allowed');
    expect(endingBodyProblems('<scr<script>ipt>alert(1)</script>').length).toBeGreaterThan(0);
  });

  it('refuses every attribute except href on a link, by name', () => {
    expect(endingBodyProblems('<p onclick="alert(1)">x</p>')).toEqual(['attribute "onclick" on <p> is not allowed']);
    expect(endingBodyProblems('<a href="/x" onmouseover="alert(1)">x</a>')).toEqual(['attribute "onmouseover" on <a> is not allowed']);
    expect(endingBodyProblems('<a href="/x" OnClick=alert(1)>x</a>')).toEqual(['attribute "onclick" on <a> is not allowed']);
    expect(endingBodyProblems('<p style="color:red" class="x" id=y>x</p>')).toEqual([
      'attribute "style" on <p> is not allowed',
      'attribute "class" on <p> is not allowed',
      'attribute "id" on <p> is not allowed',
    ]);
    expect(endingBodyProblems('<p href="/x">x</p>')).toEqual(['attribute "href" on <p> is not allowed']);
    expect(endingBodyProblems('<a href="/x" target="_blank" rel="noopener">x</a>')).toHaveLength(2);
    expect(endingBodyProblems('<a href="/x" href="javascript:alert(1)">x</a>')).toEqual(['a link has more than one href']);
    expect(endingBodyProblems('<br clear="all">')).toEqual(['attribute "clear" on <br> is not allowed']);
    expect(endingBodyProblems('<p/onclick=alert(1)>x</p>').length).toBeGreaterThan(0);
  });

  it('refuses addresses that are not http(s), mailto, tel or a path with one slash', () => {
    const bad = [
      'javascript:alert(1)',
      'JaVaScRiPt:alert(1)',
      ' javascript:alert(1)',
      'java\tscript:alert(1)',
      'java\nscript:alert(1)',
      '\u0001javascript:alert(1)',
      'java&#x09;script:alert(1)',
      'java&Tab;script:alert(1)',
      'javascript&colon;alert(1)',
      '&#106;avascript:alert(1)',
      '&#x6A;avascript:alert(1)',
      '&#0000106avascript:alert(1)',
      'data:text/html,<script>alert(1)</script>',
      'DATA:text/html;base64,PHNjcmlwdD4=',
      'vbscript:msgbox(1)',
      'VbScRiPt:msgbox(1)',
      'file:///etc/passwd',
      'ftp://example.com',
      '//evil.example',
      '/\\evil.example',
      '\\\\evil.example',
      '/&sol;evil.example',
      '/&#47;evil.example',
      '/&#x2f;evil.example',
      '/&Tab;/evil.example',
      '/\t/evil.example',
      '/a b',
      'https://example.com/a b',
      'https://exa\nmple.com',
      'https:evil.example',
      'https:/evil.example',
      'https://',
      'http:///evil.example',
      'example.com',
      'work',
      '#top',
      '?a=1',
      '',
      'mailto:',
      'tel:',
      'tel:javascript',
    ];
    for (const href of bad) {
      const problems = endingBodyProblems(`<a href="${href}">x</a>`);
      expect(problems.length, JSON.stringify(href)).toBeGreaterThan(0);
    }
    expect(endingBodyProblems('<a href="javascript:alert(1)">x</a>')).toEqual(['a link must go to an http(s), mailto or tel address, or to a path that starts with one /']);
    // Unquoted and single-quoted values are read the same way
    expect(endingBodyProblems('<a href=javascript:alert(1)>x</a>').length).toBe(1);
    expect(endingBodyProblems("<a href='vbscript:x'>x</a>").length).toBe(1);
    expect(endingBodyProblems("<a href='/ok'>x</a>")).toEqual([]);
    expect(endingBodyProblems('<a href=/ok>x</a>')).toEqual([]);
    expect(endingBodyProblems('<a href>x</a>').length).toBe(1);
  });

  it('refuses a merge variable inside an address', () => {
    expect(endingBodyProblems('<a href="https://example.com/{name}">x</a>')).toEqual(['a link\'s address cannot hold a variable']);
    expect(endingBodyProblems('<a href="{url}">x</a>')).toEqual(['a link\'s address cannot hold a variable']);
    expect(endingBodyProblems('<a href="/thanks?n={hidden.ref}">x</a>')).toEqual(['a link\'s address cannot hold a variable']);
    expect(endingBodyProblems('<a href="/thanks?n=&#123;name&#125;">x</a>')).toEqual(['a link\'s address cannot hold a variable']);
  });

  it('refuses comments, CDATA, declarations and processing instructions', () => {
    expect(endingBodyProblems('<p>a</p><!-- hidden -->')).toEqual(['comments are not allowed']);
    expect(endingBodyProblems('<!--><script>alert(1)</script>-->')).toContain('comments are not allowed');
    expect(endingBodyProblems('<![CDATA[<script>alert(1)</script>]]>')).toContain('CDATA sections are not allowed');
    expect(endingBodyProblems('<!DOCTYPE html><p>a</p>')).toEqual(['declarations are not allowed']);
    expect(endingBodyProblems('<?xml version="1.0"?><p>a</p>')).toEqual(['processing instructions are not allowed']);
  });

  it('refuses unclosed and mis-nested tags', () => {
    expect(endingBodyProblems('<p>never closed')).toEqual(['<p> is not closed']);
    expect(endingBodyProblems('<p><strong>a</p></strong>')).toEqual(['</p> closes <strong>: tags must be closed in the order they were opened']);
    expect(endingBodyProblems('a</p>')).toEqual(['</p> has no opening tag']);
    expect(endingBodyProblems('<p>a</br></p>')).toEqual(['</br> has no opening tag']);
    expect(endingBodyProblems('<p>a<a href="/x"')).toEqual(['a tag is not finished: its ">" is missing']);
    expect(endingBodyProblems('<p>a<a href="/x>b</a></p>')).toEqual(['a tag is not finished: its ">" is missing']);
    expect(endingBodyProblems('<p>a < b</p>')).toEqual(['a "<" that is not part of a tag must be written &lt;']);
    expect(endingBodyProblems('<p>a</ p>')).toContain('a "<" that is not part of a tag must be written &lt;');
    expect(endingBodyProblems('<<p>a</p>')).toEqual(['a "<" that is not part of a tag must be written &lt;']);
    expect(endingBodyProblems('<ul/><li>a</li>').length).toBeGreaterThan(0);
    expect(endingBodyProblems('<a href="/a">a <a href="/b">b</a></a>')).toEqual(['a link cannot be inside another link']);
  });

  it('refuses entities that decode into a tag', () => {
    const message = 'text that would become a tag when decoded is not allowed (an escaped "<" before a tag name)';
    expect(endingBodyProblems('<p>&lt;script&gt;alert(1)&lt;/script&gt;</p>')).toEqual([message]);
    expect(endingBodyProblems('&#60;img src=x onerror=alert(1)&#62;')).toEqual([message]);
    expect(endingBodyProblems('&#x3C;svg onload=alert(1)&#x3e;')).toEqual([message]);
    expect(endingBodyProblems('&LT;script&GT;')).toEqual([message]);
    expect(endingBodyProblems('&lt;&#115;cript&gt;')).toEqual([message]);
    expect(endingBodyProblems('&lt;&sol;p&gt;')).toEqual([message]);
    expect(endingBodyProblems('&lt;!-- x --&gt;')).toEqual([message]);
    expect(endingBodyProblems('&#0000060;script')).toEqual([message]);
    // A comparison is not a tag
    expect(endingBodyProblems('1 &lt; 2 and 3 &lt;= 4 and 5 &lt;6')).toEqual([]);
  });

  it('refuses more than 10,000 characters', () => {
    expect(ENDING_BODY_MAX).toBe(10000);
    expect(endingBodyProblems('a'.repeat(10000))).toEqual([]);
    expect(endingBodyProblems('a'.repeat(10001))).toEqual(['content must be at most 10,000 characters']);
    expect(endingBodyProblems(`<p>${'a'.repeat(9994)}</p>`)).toEqual(['content must be at most 10,000 characters']);
  });

  it('refuses what is not text', () => {
    expect(endingBodyProblems(undefined as unknown as string)).toEqual(['content must be text']);
    expect(endingBodyProblems({} as unknown as string)).toEqual(['content must be text']);
  });

  it('names a problem once and stops at twenty', () => {
    expect(endingBodyProblems('<script></script>'.repeat(50))).toEqual(['<script> is not allowed']);
    const many = Array.from({ length: 40 }, (_, i) => `<x${i}>`).join('');
    expect(endingBodyProblems(many)).toHaveLength(20);
  });

  it('shortens a long name in a message', () => {
    const [problem] = endingBodyProblems(`<${'x'.repeat(500)}>`);
    expect(problem!.length).toBeLessThan(80);
  });

  it('is linear on hostile input', () => {
    const cases = [
      '<'.repeat(100_000),
      '<a'.repeat(50_000),
      '<a '.repeat(34_000),
      '<b>'.repeat(34_000),
      '<b>'.repeat(17_000) + '</i>'.repeat(17_000),
      '</b>'.repeat(25_000),
      '<!--'.repeat(25_000),
      '<![CDATA['.repeat(11_000),
      '<script>'.repeat(12_500),
      '<a href="'.repeat(11_000),
      "<a href='".repeat(11_000) + '"'.repeat(1000),
      '&'.repeat(100_000),
      '&#'.repeat(50_000),
      '&lt;'.repeat(25_000),
      '<p a=b '.repeat(14_000),
      '{'.repeat(100_000),
      '<a href="/{'.repeat(9_000),
      ' '.repeat(100_000) + '<',
    ];
    for (const input of cases) {
      const started = Date.now();
      expect(endingBodyProblems(input).length).toBeGreaterThan(0);
      const out = sanitizeEndingBody(input);
      expect(Date.now() - started, input.slice(0, 12)).toBeLessThan(1000);
      expect(out).not.toMatch(/<(?!\/?(?:p|br|strong|b|em|i|u|a|ul|ol|li|h3|h4|blockquote)\b)/);
    }
  });
});

describe('sanitizeEndingBody', () => {
  it('leaves allowed markup as it is, and marks links that leave the site', () => {
    expect(sanitizeEndingBody('<p>Hello <strong>you</strong> &amp; all<br>bye</p>')).toBe('<p>Hello <strong>you</strong> &amp; all<br>bye</p>');
    expect(sanitizeEndingBody('<a href="https://example.com/a?b=1&amp;c=2">x</a>')).toBe('<a href="https://example.com/a?b=1&amp;c=2" rel="noopener noreferrer">x</a>');
    expect(sanitizeEndingBody('<a href="HTTP://example.com">x</a>')).toBe('<a href="HTTP://example.com" rel="noopener noreferrer">x</a>');
    expect(sanitizeEndingBody('<a href="/work">x</a> <a href="mailto:a@example.com">m</a> <a href="tel:+1555">t</a>')).toBe(
      '<a href="/work">x</a> <a href="mailto:a@example.com">m</a> <a href="tel:+1555">t</a>'
    );
    expect(sanitizeEndingBody('<P>a<BR/>b</P>')).toBe('<p>a<br>b</p>');
    expect(sanitizeEndingBody(42 as unknown as string)).toBe('');
  });

  it('gives the same result when applied twice', () => {
    for (const html of [GOOD, '<a href="https://example.com">x</a>', '<p>a < b & c > d</p>', '<p><b>open', '&lt;script&gt;', '<a href="/a" rel="x" target="_blank">x</a>']) {
      const once = sanitizeEndingBody(html);
      expect(sanitizeEndingBody(once)).toBe(once);
    }
    expect(endingBodyProblems(sanitizeEndingBody(GOOD).replace(/ rel="noopener noreferrer"/g, ''))).toEqual([]);
  });

  it('drops scripts and styles with what they hold, and other tags but not their text', () => {
    expect(sanitizeEndingBody('<p>a</p><script>alert(1)</script><p>b</p>')).toBe('<p>a</p><p>b</p>');
    expect(sanitizeEndingBody('<SCRIPT SRC=//evil.example/x.js></SCRIPT>ok')).toBe('ok');
    expect(sanitizeEndingBody('<style>p{color:red}</style>ok')).toBe('ok');
    expect(sanitizeEndingBody('a<script>never closed')).toBe('a');
    expect(sanitizeEndingBody('<div><span>text</span></div>')).toBe('text');
    expect(sanitizeEndingBody('<img src=x onerror=alert(1)>ok')).toBe('ok');
    expect(sanitizeEndingBody('<iframe src="https://evil.example"></iframe>ok')).toBe('ok');
    expect(sanitizeEndingBody('<svg onload=alert(1)><a href="/x">k</a></svg>')).toBe('<a href="/x">k</a>');
    const nested = sanitizeEndingBody('<scr<script>ipt>alert(1)</scr</script>ipt>');
    expect(nested).not.toContain('<');
    expect(sanitizeEndingBody('<script><script>alert(1)</script></script>after')).toBe('after');
  });

  it('drops every attribute except a good href', () => {
    expect(sanitizeEndingBody('<p onclick="alert(1)" style="x" class=y>a</p>')).toBe('<p>a</p>');
    expect(sanitizeEndingBody('<a href="/x" onclick="alert(1)" target="_blank" rel="opener">a</a>')).toBe('<a href="/x">a</a>');
    expect(sanitizeEndingBody('<a onclick=alert(1)>a</a>')).toBe('<a>a</a>');
    expect(sanitizeEndingBody('<p href="/x">a</p>')).toBe('<p>a</p>');
    expect(sanitizeEndingBody('<a href="/x" href="javascript:alert(1)">a</a>')).toBe('<a href="/x">a</a>');
  });

  it('drops a link whose address is not allowed, and keeps its text', () => {
    for (const href of ['javascript:alert(1)', 'JAVASCRIPT:alert(1)', ' javascript:alert(1)', 'java&#9;script:alert(1)', 'java&Tab;script:alert(1)', '&#106;avascript:alert(1)', 'data:text/html,x', 'vbscript:x', '//evil.example', '/\\evil.example', '/&sol;evil.example', 'https://example.com/{name}', '{url}']) {
      expect(sanitizeEndingBody(`<p><a href="${href}">text</a></p>`), href).toBe('<p>text</p>');
    }
    expect(sanitizeEndingBody('<a href=javascript:alert(1)>text</a>')).toBe('text');
    expect(sanitizeEndingBody("<a href='javascript:alert(1)'>text</a>")).toBe('text');
  });

  it('writes an address so that it cannot leave its attribute', () => {
    expect(sanitizeEndingBody(`<a href='/a"b'>x</a>`)).toBe('<a href="/a&quot;b">x</a>');
    expect(sanitizeEndingBody('<a href="/a?x=1&y=2&lt;">x</a>')).toBe('<a href="/a?x=1&amp;y=2&lt;">x</a>');
    expect(sanitizeEndingBody('<a href=/a>b>x</a>')).toBe('<a href="/a">b&gt;x</a>');
  });

  it('drops comments, CDATA, declarations and processing instructions', () => {
    expect(sanitizeEndingBody('a<!-- <script>alert(1)</script> -->b')).toBe('ab');
    expect(sanitizeEndingBody('a<!-- never closed <p>b</p>')).toBe('a');
    expect(sanitizeEndingBody('a<![CDATA[<script>alert(1)</script>]]>b')).toBe('ab');
    expect(sanitizeEndingBody('<!DOCTYPE html>a<?php echo 1 ?>b')).toBe('ab');
  });

  it('closes what is open and drops closing tags that close nothing', () => {
    expect(sanitizeEndingBody('<p><strong>a')).toBe('<p><strong>a</strong></p>');
    expect(sanitizeEndingBody('<p><strong>a</p>b</strong>')).toBe('<p><strong>a</strong></p>b');
    expect(sanitizeEndingBody('a</p></div></br>')).toBe('a');
    expect(sanitizeEndingBody('<p>a<a href="/x"')).toBe('<p>a</p>');
    expect(sanitizeEndingBody('<p>a<a href="/x>b</a></p>')).toBe('<p>a</p>');
    expect(sanitizeEndingBody('<a href="/a">a <a href="/b">b</a> c</a>')).toBe('<a href="/a">a b c</a>');
  });

  it('escapes loose characters and keeps escaped text escaped', () => {
    expect(sanitizeEndingBody('a < b > c & d')).toBe('a &lt; b &gt; c &amp; d');
    expect(sanitizeEndingBody('&lt;script&gt;alert(1)&lt;/script&gt;')).toBe('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(sanitizeEndingBody('&#60;script&#62; &#x3c;b&#x3E;')).toBe('&lt;script&gt; &lt;b&gt;');
    expect(sanitizeEndingBody('&copy; &nbsp; &#233; &#x1F600; &bogus &#; &#xZZ; &;')).toBe('&copy; &nbsp; &#233; &#x1F600; &amp;bogus &amp;#; &amp;#xZZ; &amp;;');
    expect(sanitizeEndingBody('a&#0;b&#x1;c&#xD800;d&#x110000;e&#99999999999;f')).toBe('abcdef');
    expect(sanitizeEndingBody('a\u0000b')).toBe('ab');
  });
});

describe('isEndingHref and isEndingButtonUrl', () => {
  it('accept what the spec lists', () => {
    for (const ok of ['https://example.com', 'http://example.com/a?b=c#d', 'HTTPS://EXAMPLE.COM', 'mailto:a@example.com', 'tel:+1-555-123-4567', 'tel:5551234;ext=12', '/', '/work', '/work/a?b=1&c=2#top']) {
      expect(isEndingHref(ok), ok).toBe(true);
    }
    for (const ok of ['https://example.com', 'http://example.com/a?b=c', '/', '/work', '/work?n=1']) expect(isEndingButtonUrl(ok), ok).toBe(true);
  });

  it('refuse the rest', () => {
    for (const bad of ['//evil.example', '/\\evil.example', '/a\\b', 'javascript:alert(1)', 'data:text/html,x', 'vbscript:x', 'work', '', ' /work', '/work ', '/a\tb', 'https://', 'https:///a', 'https://a b', 'https://\\evil', 'https://?a', 'https://#a']) {
      expect(isEndingHref(bad), JSON.stringify(bad)).toBe(false);
      expect(isEndingButtonUrl(bad), JSON.stringify(bad)).toBe(false);
    }
    expect(isEndingButtonUrl('mailto:a@example.com')).toBe(false);
    expect(isEndingButtonUrl('tel:+1555')).toBe(false);
    expect(isEndingHref(null as unknown as string)).toBe(false);
  });
});

describe('endingButtonProblems', () => {
  it('accepts a label of 1 to 60 characters and a URL or path, with variables', () => {
    expect(endingButtonProblems({ label: 'See our work', url: '/work' })).toEqual([]);
    expect(endingButtonProblems({ label: 'Hi {name}', url: 'https://example.com/thanks?n={name}' })).toEqual([]);
    expect(endingButtonProblems({ label: 'x'.repeat(60), url: `/${'a'.repeat(1999)}` })).toEqual([]);
  });

  it('refuses the rest, by name', () => {
    expect(endingButtonProblems(null)).toEqual(['button must have a label and a url']);
    expect(endingButtonProblems('x')).toEqual(['button must have a label and a url']);
    expect(endingButtonProblems([])).toEqual(['button must have a label and a url']);
    expect(endingButtonProblems({})).toEqual(['button label must be 1 to 60 characters', 'button url must be an http(s) URL or a path that starts with one /']);
    expect(endingButtonProblems({ label: '  ', url: '/a' })).toEqual(['button label must be 1 to 60 characters']);
    expect(endingButtonProblems({ label: 'x'.repeat(61), url: '/a' })).toEqual(['button label must be 1 to 60 characters']);
    expect(endingButtonProblems({ label: 'a\nb', url: '/a' })).toEqual(['button label must be one line of plain text']);
    expect(endingButtonProblems({ label: 'ok', url: `/${'a'.repeat(2000)}` })).toEqual(['button url must be at most 2,000 characters']);
    for (const url of ['javascript:alert(1)', 'JAVASCRIPT:alert(1)', ' javascript:alert(1)', 'data:text/html,x', 'vbscript:x', '//evil.example', '/\\evil.example', 'mailto:a@example.com', 'work', '{url}', '{url}/a', 'https://a b', '/a b', 42]) {
      expect(endingButtonProblems({ label: 'ok', url }), String(url)).toEqual(['button url must be an http(s) URL or a path that starts with one /']);
    }
    expect(endingButtonProblems({ label: 'ok', url: '/a', target: '_blank' })).toEqual(['button has an unknown property "target"']);
  });
});

describe('a variable in the host of a button address', () => {
  const HOST = 'button url can only have a variable in its path or query, not in its scheme or host';
  it('is refused', () => {
    for (const url of ['https://{hidden.x}.example/', 'https://ok.example{hidden.x}/', 'https://ok.example:{hidden.p}/', 'https://{name}@ok.example/', 'https://ok.example{name}', 'HTTPS://{name}.example/a', 'http://a{name}b/c?d={name}', 'https://ok.example.{name:label}/']) {
      expect(endingButtonProblems({ label: 'Go', url }), url).toEqual([HOST]);
    }
    expect(endingButtonProblems({ label: 'Go', url: '{name}://ok.example/' })).toEqual(['button url must be an http(s) URL or a path that starts with one /']);
    expect(endingButtonProblems({ label: 'Go', url: 'http{name}://ok.example/' })).toEqual(['button url must be an http(s) URL or a path that starts with one /']);
  });

  it('is fine in the path, the query and the fragment, and anywhere in a path on the site', () => {
    for (const url of ['https://ok.example/{name}?e={email}', 'https://ok.example?e={email}', 'https://ok.example#{name}', 'https://ok.example/a/{name}/b#{name}', '/{name}', '/work?from={name}', '/a/{hidden.x}']) {
      expect(endingButtonProblems({ label: 'Go', url }), url).toEqual([]);
    }
  });

  it('is named with its ending by validateDefinition', () => {
    const def = { fields: [{ key: 'name', type: 'short_text' }], endings: [{ id: 'end-a', button: { label: 'Go', url: 'https://{hidden.x}.example/' } }] } as unknown as FormDefinition;
    expect(validateDefinition(def)).toEqual({ ok: false, errors: [`ending end-a: ${HOST}`] });
  });
});

describe('validateDefinition: endings with content', () => {
  const def = (ending: Record<string, unknown>): FormDefinition =>
    ({ fields: [{ key: 'name', type: 'short_text' }], endings: [{ id: 'end-a', ...ending }] }) as unknown as FormDefinition;

  it('accepts a body and a button', () => {
    expect(validateDefinition(def({ title: 'Thanks', message: 'Plain', body: GOOD, button: { label: 'See our work', url: '/work' } }))).toEqual({ ok: true, errors: [] });
    expect(validateDefinition(def({ title: 'Thanks', message: 'Plain' }))).toEqual({ ok: true, errors: [] });
  });

  it('names the ending and the tag or attribute', () => {
    expect(validateDefinition(def({ body: '<p onclick="x">a</p><script>x</script>' })).errors).toEqual([
      'ending end-a: body: attribute "onclick" on <p> is not allowed',
      'ending end-a: body: <script> is not allowed',
    ]);
    expect(validateDefinition(def({ body: '<a href="javascript:alert(1)">a</a>' })).errors).toEqual([
      'ending end-a: body: a link must go to an http(s), mailto or tel address, or to a path that starts with one /',
    ]);
    expect(validateDefinition(def({ body: '<a href="/x?{name}">a</a>' })).errors).toEqual(["ending end-a: body: a link's address cannot hold a variable"]);
    expect(validateDefinition(def({ body: 'a'.repeat(10001) })).errors).toEqual(['ending end-a: body: content must be at most 10,000 characters']);
    expect(validateDefinition(def({ body: 7 })).errors).toEqual(['ending end-a: body: content must be text']);
    expect(validateDefinition(def({ button: { label: '', url: 'javascript:alert(1)' } })).errors).toEqual([
      'ending end-a: button label must be 1 to 60 characters',
      'ending end-a: button url must be an http(s) URL or a path that starts with one /',
    ]);
    expect(validateDefinition(def({ button: 'x' })).errors).toEqual(['ending end-a: button must have a label and a url']);
  });
});

describe('an ending on a page (spec 080, step 2)', () => {
  const def = (ending: Record<string, unknown>): FormDefinition =>
    ({ fields: [{ key: 'name', type: 'short_text' }], endings: [{ id: 'end-a', ...ending }] }) as unknown as FormDefinition;
  const SHAPE = 'ending end-a: page must be a reference to a page, /v2/pages/<page type>/<slug>/';

  it('reads a reference the way a reference field writes it', () => {
    expect(parseEndingPage('/v2/pages/landing-page/thank-you/')).toEqual({ page_type: 'landing-page', slug: 'thank-you' });
    expect(parseEndingPage('/v2/pages/*/thanks/')).toEqual({ page_type: '*', slug: 'thanks' });
    expect(parseEndingPage('/v2/pages/landing_page/a1/')).toEqual({ page_type: 'landing_page', slug: 'a1' });
    expect(validateDefinition(def({ title: 'T', body: '<p>b</p>', button: { label: 'Go', url: '/a' }, page: '/v2/pages/landing-page/thank-you/' }))).toEqual({ ok: true, errors: [] });
  });

  it('refuses what is not of that form', () => {
    const bad: unknown[] = [
      '',
      '/thank-you',
      'thank-you',
      '/v2/pages/landing-page/thank-you',
      '/v2/pages/landing-page/',
      '/v2/pages//thank-you/',
      '/v2/pages/landing-page/../',
      '/v2/pages/../thank-you/',
      '/v2/pages/landing-page/..%2f..%2fadmin/',
      '/v2/pages/landing-page/a/../b/',
      '/v2/pages/landing-page/thank-you/?x=1',
      '/v2/pages/landing-page/thank-you?x=1/',
      '/v2/pages/landing-page/thank-you/#top',
      '/v2/pages/landing-page/thank you/',
      '/v2/pages/landing-page/thank-you/\n',
      ' /v2/pages/landing-page/thank-you/',
      '/v2/pages/landing-page/{name}/',
      '/v2/pages/landing-page/thank-you/extra/',
      '/v2/posts/thank-you/',
      '/v2/collections/faq/3/',
      'https://evil.example/v2/pages/landing-page/thank-you/',
      '//evil.example/v2/pages/landing-page/thank-you/',
      '/\\evil.example/v2/pages/a/b/',
      '/v2/pages/landing-page/<script>/',
      '/v2/pages/**/a/',
      `/v2/pages/a/${'b'.repeat(256)}/`,
      'javascript:alert(1)',
      42,
      null,
      { path: '/a' },
    ];
    for (const page of bad) {
      expect(parseEndingPage(page as string), JSON.stringify(page)).toBeNull();
      expect(validateDefinition(def({ page })).errors, JSON.stringify(page)).toEqual([SHAPE]);
    }
  });

  it('refuses a page together with a redirect', () => {
    expect(validateDefinition(def({ page: '/v2/pages/landing-page/thank-you/', redirect_url: 'https://site.example/thanks' })).errors).toEqual([
      'ending end-a: page and redirect_url cannot both be set: an ending goes to a page or to another address',
    ]);
  });

  it('says which path a site may follow', () => {
    for (const ok of ['/', '/thank-you', '/fr/merci', '/a/b/c?x=1#y', `/${'a'.repeat(1999)}`]) expect(isEndingPagePath(ok), ok).toBe(true);
    for (const bad of ['', 'thank-you', '//evil.example', '/\\evil.example', 'https://evil.example/', 'javascript:alert(1)', '/a b', '/a\tb', '/a\nb', ' /a', '/a ', '/a\u0000b', '/a\u2028b', `/${'a'.repeat(2000)}`, 42, null, undefined]) {
      expect(isEndingPagePath(bad as string), JSON.stringify(bad)).toBe(false);
    }
  });

  it('is quick on a long hostile reference', () => {
    const started = Date.now();
    expect(parseEndingPage(`/v2/pages/${'a-'.repeat(50_000)}/b/`)).toBeNull();
    expect(parseEndingPage(`/v2/pages/a/${'a-'.repeat(50_000)}!/`)).toBeNull();
    expect(isEndingPagePath('/'.repeat(100_000))).toBe(false);
    expect(Date.now() - started).toBeLessThan(500);
  });
});
