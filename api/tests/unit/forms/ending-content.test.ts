/** Spec 080: an ending's rich content and button, as the API answers them. */
import { describe, it, expect } from 'vitest';
import type { Ending, FormDefinition } from '@loomwork-cms/forms';
import { renderEnding, renderEndingBody, renderEndingButton } from '../../../src/modules/forms/merge.js';

const def: FormDefinition = {
  version: 1,
  fields: [
    { key: 'name', type: 'short_text', label: 'Name' },
    { key: 'email', type: 'email', label: 'Email' },
    { key: 'message', type: 'long_text', label: 'Message' },
    { key: 'ref', type: 'hidden', source: 'query' },
  ],
};
const data = (answers: Record<string, unknown>, hidden: Record<string, string> = {}) => ({ answers, hidden, score: 3, formName: 'Contact <b>' });
const ada = data({ name: 'Ada', email: 'ada@example.com' });

const ALLOWED = /<(?!\/?(?:p|br|strong|b|em|i|u|a|ul|ol|li|h3|h4|blockquote)(?:>| href="[^"<>]*"(?: rel="noopener noreferrer")?>))/;

describe('renderEnding with content (spec 080)', () => {
  it('answers body_html and button, and null without them', () => {
    const ending: Ending = {
      id: 'end-general',
      title: 'Thanks, {name}',
      message: 'We will reply within two working days.',
      body: '<p>We will reply to <strong>{email}</strong> within two working days.</p>',
      button: { label: 'See our work', url: '/work' },
    };
    expect(renderEnding(ending, def, ada)).toEqual({
      id: 'end-general',
      title: 'Thanks, Ada',
      message: 'We will reply within two working days.',
      redirect_url: null,
      body_html: '<p>We will reply to <strong>ada@example.com</strong> within two working days.</p>',
      button: { label: 'See our work', url: '/work' },
    });
    expect(renderEnding({ id: 'x' }, def, ada)).toEqual({ id: 'x', title: null, message: null, redirect_url: null, body_html: null, button: null });
    expect(renderEnding({ id: 'x', body: '' }, def, ada).body_html).toBeNull();
    expect(renderEnding({ id: 'x', body: '<script>x</script>' }, def, ada).body_html).toBeNull();
    expect(renderEnding({ id: 'x', body: 7 as unknown as string, button: 'x' as unknown as Ending['button'] }, def, ada)).toMatchObject({ body_html: null, button: null });
  });

  it('keeps the redirect and the other properties as they were', () => {
    const ending: Ending = { id: 'e', title: 'T', body: '<p>b</p>', button: { label: 'Go', url: '/a' }, redirect_url: 'https://site.example/t?n={name}' };
    expect(renderEnding(ending, def, ada)).toMatchObject({ redirect_url: 'https://site.example/t?n=Ada', body_html: '<p>b</p>', button: { label: 'Go', url: '/a' } });
    expect(renderEnding(ending, def, ada, 'https://other.example/').redirect_url).toBe('https://other.example/');
  });

  it('escapes what a respondent wrote, wherever the variable is', () => {
    const hostile = [
      '<script>alert(1)</script>',
      '<img src=x onerror=alert(1)>',
      '"><svg onload=alert(1)>',
      "'-alert(1)-'",
      '</p></strong><a href="javascript:alert(1)">x</a>',
      '<!--',
      '&lt;script&gt;',
      '<a href=//evil.example>x</a>',
      ' onmouseover=alert(1) ',
      'javascript:alert(1)',
    ];
    for (const value of hostile) {
      const html = renderEndingBody('<p>Hello <strong>{name}</strong>, <a href="/x">{name}</a> {hidden.ref} {all_fields} {form_name}</p>', def, data({ name: value }, { ref: value }));
      expect(html, value).not.toMatch(ALLOWED);
      expect(html, value).not.toMatch(/<script|<img|<svg|<!--/);
      expect(html.match(/<a /g), value).toHaveLength(1);
      expect(html, value).toContain('<a href="/x">');
      expect(html.startsWith('<p>Hello <strong>') && html.endsWith('</p>'), value).toBe(true);
    }
    expect(renderEndingBody('<p>{name}</p>', def, data({ name: '<script>alert(1)</script> & "q" \'s\'' }))).toBe(
      '<p>&lt;script&gt;alert(1)&lt;/script&gt; &amp; &quot;q&quot; &#39;s&#39;</p>'
    );
    expect(renderEndingBody('<p>{form_name}</p>', def, ada)).toBe('<p>Contact &lt;b&gt;</p>');
  });

  it('a variable cannot reach a tag or an address, even in a body that was stored without the check', () => {
    const value = data({ name: 'javascript:alert(1)', email: 'x" onclick="alert(1)', message: 'script' });
    expect(renderEndingBody('<a href="{name}">x</a>', def, value)).toBe('x');
    expect(renderEndingBody('<a href={name}>x</a>', def, value)).toBe('x');
    expect(renderEndingBody('<a href="/a?{email}">x</a>', def, value)).toBe('x');
    expect(renderEndingBody('<p {email}>x</p>', def, value)).toBe('<p>x</p>');
    expect(renderEndingBody('<p class="{email}">x</p>', def, value)).toBe('<p>x</p>');
    expect(renderEndingBody('<{message}>alert(1)</{message}>', def, value)).not.toContain('<script');
    expect(renderEndingBody('<!-- {name} --><p>x</p>', def, value)).toBe('<p>x</p>');
    for (const body of ['<a href="{name}">x</a>', '<{message}>alert(1)</{message}>', '<{message} src=x>', '<p {email}>x</p>']) {
      expect(renderEndingBody(body, def, value), body).not.toMatch(ALLOWED);
    }
  });

  it('applies the allowlist again to what was stored', () => {
    expect(renderEndingBody('<p onclick="alert(1)">a</p><script>alert(1)</script><iframe src="https://evil.example"></iframe>', def, ada)).toBe('<p>a</p>');
    expect(renderEndingBody('<a href="JaVaScRiPt:alert(1)">a</a><a href=" javascript:alert(1)">b</a><a href="java&#9;script:alert(1)">c</a>', def, ada)).toBe('abc');
    expect(renderEndingBody('<a href="data:text/html,x">a</a><a href="vbscript:x">b</a><a href="//evil.example">c</a>', def, ada)).toBe('abc');
    expect(renderEndingBody('<p><strong>open', def, ada)).toBe('<p><strong>open</strong></p>');
    expect(renderEndingBody('<a href="https://example.com/">out</a>', def, ada)).toBe('<a href="https://example.com/" rel="noopener noreferrer">out</a>');
  });

  it('shows the lines of a long answer as lines', () => {
    expect(renderEndingBody('<p>{message}</p>', def, data({ message: 'one\ntwo\r\n<three>' }))).toBe('<p>one<br>two<br>&lt;three&gt;</p>');
  });

  it('leaves the variables empty when there are no answers, and unknown ones as written', () => {
    expect(renderEndingBody('<p>Hi {name}, {nope}</p>', def, data({}))).toBe('<p>Hi , {nope}</p>');
  });

  it('stays quick on a long hostile body and a long hostile answer', () => {
    const started = Date.now();
    renderEndingBody('<'.repeat(100_000), def, ada);
    expect(renderEndingBody('<p>{name}</p>', def, data({ name: '<'.repeat(30_000) }))).toBe(`<p>${'&lt;'.repeat(30_000)}</p>`);
    // A body that repeats a long answer many times is not answered at all (the site shows the message)
    expect(renderEndingBody('<p>{name}</p>'.repeat(500), def, data({ name: '<'.repeat(100_000) }))).toBe('');
    expect(renderEnding({ id: 'e', message: 'Plain', body: '<p>{name}</p>'.repeat(500) }, def, data({ name: '<'.repeat(100_000) }))).toMatchObject({ message: 'Plain', body_html: null });
    expect(Date.now() - started).toBeLessThan(3000);
  });

  it('fills the button: label as plain text, address URL-encoded', () => {
    expect(renderEndingButton({ label: 'Hello {name}', url: 'https://site.example/hi?n={name}' }, def, data({ name: 'Bo & <Co>' }))).toEqual({
      label: 'Hello Bo & <Co>',
      url: 'https://site.example/hi?n=Bo%20%26%20%3CCo%3E',
    });
    expect(renderEndingButton({ label: 'Go', url: '/t?n={name}' }, def, data({ name: `it's (a) "test"!*` }))).toEqual({ label: 'Go', url: '/t?n=it%27s%20%28a%29%20%22test%22%21%2A' });
    expect(renderEndingButton({ label: 'Go', url: '/thanks/{name}' }, def, data({ name: '/evil.example' }))).toEqual({ label: 'Go', url: '/thanks/%2Fevil.example' });
    expect(renderEndingButton({ label: 'Go', url: '/{name}' }, def, data({ name: '/evil.example' }))).toEqual({ label: 'Go', url: '/%2Fevil.example' });
    expect(renderEndingButton({ label: 'Go\n{name}', url: '/a' }, def, data({ name: 'a\nb' }))).toBeNull();
    expect(renderEndingButton({ label: 'Hi {name}', url: '/a' }, def, data({ name: 'a\nb' }))).toEqual({ label: 'Hi a b', url: '/a' });
    expect(renderEndingButton({ label: 'Hi {name}', url: '/a' }, def, data({}))).toEqual({ label: 'Hi', url: '/a' });
  });

  it('answers no button when its label or its address is not usable', () => {
    for (const url of ['javascript:alert(1)', 'JAVASCRIPT:alert(1)', 'data:text/html,x', 'vbscript:x', '//evil.example', '/\\evil.example', '{name}', 'mailto:a@example.com', ' /a', '/{name}/evil.example']) {
      expect(renderEndingButton({ label: 'Go', url }, def, data({ name: '' })), url).toBeNull();
    }
    expect(renderEndingButton({ label: '{name}', url: '/a' }, def, data({}))).toBeNull();
    // A variable in the host: refused when saved, and no button if such a form was stored anyway
    for (const url of ['https://{hidden.ref}.example/', 'https://ok.example{hidden.ref}/', 'https://ok.example:{hidden.ref}/', 'https://{name}@ok.example/']) {
      expect(renderEndingButton({ label: 'Go', url }, def, data({ name: 'evil.example' }, { ref: 'evil.example' })), url).toBeNull();
    }
    expect(renderEndingButton({ label: 'Go', url: 'https://ok.example/{name}?e={email}' }, def, data({ name: 'Ada', email: 'ada@example.com' }))).toEqual({ label: 'Go', url: 'https://ok.example/Ada?e=ada%40example.com' });
    expect(renderEndingButton({ label: 'Go', url: '/a', onclick: 'x' } as unknown as Ending['button'], def, ada)).toBeNull();
    expect(renderEndingButton(undefined, def, ada)).toBeNull();
    // A lone surrogate cannot be URL-encoded: the variable is left out, the button stays
    expect(renderEndingButton({ label: 'Go', url: '/a?n={name}' }, def, data({ name: '\ud800' }))).toEqual({ label: 'Go', url: '/a?n=' });
  });
});
