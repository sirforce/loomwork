/** Spec 080: the ending editor of the form builder (content, button, preview). */
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { Editor } from '@tiptap/react';
import { endingBodyProblems, type Ending, type FormDefinition } from '@loomwork-cms/forms';
import { EndingView, endingBodyHtml, endingButton, sampleAnswers } from '@/components/forms/builder/ending-view';
import { endingEditorExtensions, endingEditorHtml } from '@/components/forms/builder/ending-content-editor';
import { EndingInspector } from '@/components/forms/builder/inspector';
import { FormPreview } from '@/components/forms/builder/form-preview';
import type { BuilderAction } from '@/lib/forms/builder-state';
import { contactDef } from './helpers';

const rich: Ending = {
  id: 'end-rich',
  title: 'Thanks, {name}',
  message: 'We will reply within two working days.',
  body: '<p>We will reply to <strong>{email}</strong>.</p><ul><li><p>First</p></li></ul><p><a href="https://example.com/next">Next</a></p>',
  button: { label: 'See our work', url: '/work?from={name}' },
};
const def: FormDefinition = { ...contactDef, endings: [rich, { id: 'end-plain', title: 'Thanks!', message: 'Bye.' }] };
const data = (answers: Record<string, unknown>) => ({ answers, hidden: {}, score: 0, formName: 'Contact' });

function inspector(ending: Ending, definition: FormDefinition = { ...def, endings: [ending] }) {
  const actions: BuilderAction[] = [];
  const view = render(<EndingInspector id={ending.id} definition={definition} dispatch={(a) => actions.push(a)} />);
  return { actions, ...view };
}

describe('sample values and the filled-in ending', () => {
  it('gives every question a sample answer', () => {
    const s = sampleAnswers(contactDef);
    expect(s).toMatchObject({ name: 'Ada Lovelace', email: 'ada@example.com', topic: 'catering', guests: 3 });
    expect(sampleAnswers({ fields: [{ key: 'who', type: 'name' }, { key: 'ok', type: 'consent' }, { key: 'when', type: 'date' }, { key: 'note', type: 'statement' }, { key: 'src', type: 'hidden' }] })).toEqual({
      who: { first: 'Ada', last: 'Lovelace' },
      ok: true,
      when: '2026-01-15',
    });
  });

  it('fills the content as the API does: values escaped, the allowlist applied', () => {
    expect(endingBodyHtml('<p>Hi <strong>{name}</strong></p>', contactDef, data({ name: '<script>alert(1)</script>' }))).toBe('<p>Hi <strong>&lt;script&gt;alert(1)&lt;/script&gt;</strong></p>');
    expect(endingBodyHtml('<p onclick="x">a</p><script>alert(1)</script><a href="javascript:alert(1)">b</a>', contactDef, data({}))).toBe('<p>a</p>b');
    expect(endingBodyHtml('<a href="{name}">x</a>', contactDef, data({ name: 'javascript:alert(1)' }))).toBe('x');
    expect(endingButton({ label: 'Hi {name}', url: '/a?n={name}' }, contactDef, data({ name: 'Bo & Co' }))).toEqual({ label: 'Hi Bo & Co', url: '/a?n=Bo%20%26%20Co' });
    expect(endingButton({ label: 'Go', url: 'javascript:alert(1)' }, contactDef, data({}))).toBeNull();
    expect(endingButton({ label: 'Go', url: '//evil.example' }, contactDef, data({}))).toBeNull();
    expect(endingButton(undefined, contactDef, data({}))).toBeNull();
  });
});

describe('EndingView (an ending as a site shows it)', () => {
  it('shows the title, the content instead of the message, and the button', () => {
    const { container } = render(<EndingView ending={rich} definition={def} data={data({ name: 'Ada', email: 'ada@example.com' })} />);
    expect(screen.getByRole('heading', { name: 'Thanks, Ada' })).toBeTruthy();
    expect(screen.getByText('ada@example.com').tagName).toBe('STRONG');
    expect(screen.getByRole('listitem').textContent).toBe('First');
    expect(screen.queryByText('We will reply within two working days.')).toBeNull();
    const next = screen.getByRole('link', { name: 'Next' });
    expect(next.getAttribute('href')).toBe('https://example.com/next');
    expect(next.getAttribute('rel')).toBe('noopener noreferrer');
    const button = screen.getByRole('link', { name: 'See our work' });
    expect(button.getAttribute('href')).toBe('/work?from=Ada');
    expect(button.className).toContain('h-11');
    expect(container.querySelector('script')).toBeNull();
  });

  it('shows the message when there is no content, and no button without one', () => {
    render(<EndingView ending={{ id: 'e', title: 'Thanks!', message: 'Bye.\nSee you.' }} definition={def} data={data({})} />);
    expect(screen.getByText(/Bye\.\s+See you\./)).toBeTruthy();
    expect(screen.queryByRole('link')).toBeNull();
  });

  it('never lets markup from an answer or a stored body onto the page', () => {
    const hostile: Ending = {
      id: 'e',
      title: '{name}',
      body: '<p onclick="window.hit=1">Hi {name}</p><script>window.hit=1</script><img src=x onerror="window.hit=1"><a href="javascript:window.hit=1">bad</a><a href="/ok" onmouseover="window.hit=1">ok</a><iframe src="https://evil.example"></iframe>',
      button: { label: 'Go', url: 'javascript:window.hit=1' },
    };
    const { container } = render(<EndingView ending={hostile} definition={def} data={data({ name: '<img src=x onerror="window.hit=1"><script>window.hit=1</script>' })} />);
    expect(container.querySelectorAll('script, img, iframe, [onclick], [onerror], [onmouseover]')).toHaveLength(0);
    expect([...container.querySelectorAll('a')].map((a) => a.getAttribute('href'))).toEqual(['/ok']);
    expect(container.textContent).toContain('Hi <img src=x onerror="window.hit=1"><script>window.hit=1</script>');
    expect((window as unknown as { hit?: number }).hit).toBeUndefined();
  });

  it('says where the respondent is sent instead, with a redirect', () => {
    render(<EndingView ending={{ ...rich, redirect_url: 'https://site.example/thanks' }} definition={def} data={data({ name: 'Ada' })} />);
    expect(screen.getByText(/The respondent is sent to/)).toBeTruthy();
    expect(screen.getByText('https://site.example/thanks')).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'See our work' })).toBeNull();
    expect(screen.queryByRole('heading', { name: 'Thanks, Ada' })).toBeNull();
  });
});

describe('the content editor', () => {
  const html = (content: string) => {
    const editor = new Editor({ element: document.createElement('div'), extensions: endingEditorExtensions(), content });
    const out = endingEditorHtml(editor);
    editor.destroy();
    return out;
  };

  it('writes only what an ending may hold', () => {
    const out = html('<p>Hello <strong>bold</strong> <em>it</em> <u>u</u> <a href="https://example.com/a">link</a> <a href="/work">path</a></p><h3>H</h3><h4>h</h4><ul><li>a</li></ul><ol><li>b</li></ol><blockquote><p>q</p></blockquote><p>x<br>y</p>');
    expect(endingBodyProblems(out)).toEqual([]);
    for (const part of ['<strong>bold</strong>', '<em>it</em>', '<u>u</u>', '<a href="https://example.com/a">link</a>', '<a href="/work">path</a>', '<h3>H</h3>', '<h4>h</h4>', '<ul>', '<ol>', '<blockquote>', '<br>']) expect(out, part).toContain(part);
  });

  it('drops what it does not know when content is pasted or loaded', () => {
    const out = html(
      '<h1>Big</h1><h2>Less</h2><p onclick="alert(1)" style="color:red" class="x">a <code>c</code> <s>s</s></p><script>alert(1)</script><img src="x" onerror="alert(1)"><iframe src="https://evil.example"></iframe>' +
        '<p><a href="javascript:alert(1)">js</a> <a href="data:text/html,x">data</a> <a href="//evil.example">host</a> <a href="https://example.com/" target="_blank" rel="opener" onclick="alert(1)">ok</a></p><hr><pre>pre</pre><table><tr><td>t</td></tr></table>'
    );
    expect(endingBodyProblems(out)).toEqual([]);
    expect(out).not.toMatch(/<script|<img|<iframe|<h1|<h2|<code|<s>|<hr|<pre|<table|onclick|style=|class=|target=|rel=|javascript:|data:|\/\/evil/);
    expect(out).toContain('<a href="https://example.com/">ok</a>');
  });

  it('is empty when nothing was written', () => {
    expect(html('')).toBe('');
    expect(html('<p></p>')).toBe('');
    expect(html('<p>a</p><p></p>')).toBe('<p>a</p>');
  });
});

describe('EndingInspector (spec 080)', () => {
  it('has Content, the plain-text message with its help, the button and the redirect', async () => {
    inspector(rich);
    expect(screen.getByLabelText('Title')).toBeTruthy();
    expect(screen.getByText('Content')).toBeTruthy();
    await waitFor(() => expect(screen.getByRole('textbox', { name: 'Content' })).toBeTruthy());
    for (const name of ['Bold', 'Italic', 'Link', 'Bullet list', 'Numbered list', 'Heading', 'Quote']) {
      const b = screen.getByRole('button', { name });
      expect(b.className, name).toContain('h-11');
    }
    expect(screen.getByRole('button', { name: 'Insert merge tag into Content' })).toBeTruthy();
    expect(screen.getByLabelText('Plain-text message')).toBeTruthy();
    expect(screen.getByText('Shown where rich content cannot be: emails, and sites that have not been updated.')).toBeTruthy();
    expect((screen.getByLabelText('Button label') as HTMLInputElement).value).toBe('See our work');
    const url = screen.getByLabelText('Button URL or path') as HTMLInputElement;
    expect(url.value).toBe('/work?from={name}');
    expect(url.getAttribute('inputmode')).toBe('url');
    expect(screen.queryByText('Not shown: the respondent is sent to the address above.')).toBeNull();
  });

  it('edits the button, and removes it when both parts are empty', () => {
    const { actions } = inspector({ id: 'e', title: 'T' });
    fireEvent.change(screen.getByLabelText('Button label'), { target: { value: 'Go' } });
    expect(actions.at(-1)).toMatchObject({ type: 'updateEnding', id: 'e', patch: { button: { label: 'Go', url: '' } } });
    fireEvent.change(screen.getByLabelText('Button URL or path'), { target: { value: '/work' } });
    expect(actions.at(-1)).toMatchObject({ type: 'updateEnding', id: 'e', patch: { button: { label: '', url: '/work' } } });
  });

  it('removes the button when its last part is cleared', () => {
    const { actions } = inspector({ id: 'e', button: { label: '', url: '/work' } });
    fireEvent.change(screen.getByLabelText('Button URL or path'), { target: { value: '' } });
    expect(actions.at(-1)).toMatchObject({ type: 'updateEnding', id: 'e', patch: { button: undefined } });
    expect('button' in (actions.at(-1) as { patch: object }).patch).toBe(true);
  });

  it('says what is wrong with a button', () => {
    inspector({ id: 'e', button: { label: '', url: 'javascript:alert(1)' } });
    expect(screen.getByText('Use an http(s) URL or a path that starts with one /')).toBeTruthy();
    expect(screen.getByText('A button needs a label of 1 to 60 characters')).toBeTruthy();
    expect(screen.getByLabelText('Button URL or path').getAttribute('aria-invalid')).toBe('true');
  });

  it.each(['//evil.example', 'JAVASCRIPT:alert(1)', 'data:text/html,x', 'mailto:a@example.com', 'work', '{name}'])('refuses %s as a button address', (url) => {
    inspector({ id: 'e', button: { label: 'Go', url } });
    expect(screen.getByText('Use an http(s) URL or a path that starts with one /')).toBeTruthy();
  });

  it.each(['https://{hidden.x}.example/', 'https://ok.example{name}/', 'https://ok.example:{name}/', 'https://{name}@ok.example/'])('refuses a variable in the host: %s', (url) => {
    inspector({ id: 'e', button: { label: 'Go', url } });
    expect(screen.getByText('A merge tag can only be in the path or the query, not in the host')).toBeTruthy();
  });

  it('accepts a variable in the path and the query of a full URL', () => {
    inspector({ id: 'e', button: { label: 'Go', url: 'https://ok.example/{name}?e={email}' } });
    expect(screen.getByLabelText('Button URL or path').getAttribute('aria-invalid')).toBeNull();
  });

  it('says that content and button are not shown with a redirect', () => {
    inspector({ ...rich, redirect_url: 'https://site.example/thanks' });
    expect(screen.getAllByText('Not shown: the respondent is sent to the address above.')).toHaveLength(2);
    expect(screen.getByLabelText('Redirect to').getAttribute('type')).toBe('url');
  });

  it('shows problems of stored content by name', () => {
    inspector({ id: 'e', body: '<p onclick="alert(1)">a</p><script>alert(1)</script>' });
    expect(screen.getByText('attribute "onclick" on <p> is not allowed')).toBeTruthy();
    expect(screen.getByText('<script> is not allowed')).toBeTruthy();
  });

  it('previews the ending as a site shows it, with sample values', () => {
    inspector(rich);
    const preview = screen.getByRole('region', { name: 'Preview of this ending' });
    expect(within(preview).getByText(/sample values/i)).toBeTruthy();
    expect(within(preview).getByRole('heading', { name: 'Thanks, Ada Lovelace' })).toBeTruthy();
    expect(within(preview).getByText('ada@example.com').tagName).toBe('STRONG');
    expect(within(preview).getByRole('link', { name: 'See our work' }).getAttribute('href')).toBe('/work?from=Ada%20Lovelace');
    expect(within(preview).queryByText('We will reply within two working days.')).toBeNull();
  });

  it('does not follow links in the preview', () => {
    inspector(rich);
    const link = within(screen.getByRole('region', { name: 'Preview of this ending' })).getByRole('link', { name: 'See our work' });
    const click = new MouseEvent('click', { bubbles: true, cancelable: true });
    link.dispatchEvent(click);
    expect(click.defaultPrevented).toBe(true);
  });

  it('keeps the plain-text message editable as before', () => {
    const { actions } = inspector({ id: 'e', message: 'Old' });
    fireEvent.change(screen.getByLabelText('Plain-text message'), { target: { value: 'New' } });
    expect(actions.at(-1)).toMatchObject({ type: 'updateEnding', id: 'e', patch: { message: 'New' } });
  });
});

describe('FormPreview shows an ending with content', () => {
  it('shows the content and the button after sending', () => {
    vi.stubGlobal('requestAnimationFrame', (f: FrameRequestCallback) => setTimeout(f, 0));
    render(<FormPreview definition={{ ...contactDef, layout: 'single', endings: [rich] }} formName="Contact" device="desktop" />);
    fireEvent.change(screen.getByLabelText(/your name/i), { target: { value: 'Bo <b>' } });
    fireEvent.change(screen.getByLabelText(/email/i), { target: { value: 'bo@example.com' } });
    fireEvent.click(screen.getByLabelText('Something else'));
    fireEvent.click(screen.getByRole('button', { name: /submit/i }));
    expect(screen.getByRole('heading', { name: 'Thanks, Bo <b>' })).toBeTruthy();
    expect(screen.getByText('bo@example.com').tagName).toBe('STRONG');
    expect(screen.getByRole('link', { name: 'See our work' }).getAttribute('href')).toBe('/work?from=Bo%20%3Cb%3E');
    expect(screen.queryByText('We will reply within two working days.')).toBeNull();
    vi.unstubAllGlobals();
  });
});
