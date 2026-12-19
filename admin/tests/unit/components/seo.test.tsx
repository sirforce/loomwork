import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { SearchPreview } from '../../../src/components/seo/search-preview';
import { SeoChecklist } from '../../../src/components/seo/seo-checklist';
import { FaqEditor } from '../../../src/components/seo/faq-editor';
import { CharCounter } from '../../../src/components/seo/char-counter';
import { SeoPanel } from '../../../src/components/seo/seo-panel';

describe('CharCounter', () => {
  it('shows length against the recommendation and flags long and over-limit text', () => {
    const { rerender } = render(<CharCounter length={45} recommended={60} max={255} />);
    expect(screen.getByText('45/60').getAttribute('data-state')).toBe('ok');
    rerender(<CharCounter length={75} recommended={60} max={255} />);
    expect(screen.getByText('75/60').getAttribute('data-state')).toBe('long');
    rerender(<CharCounter length={300} recommended={60} max={255} />);
    expect(screen.getByText('300/60').getAttribute('data-state')).toBe('over');
  });
});

describe('SearchPreview', () => {
  const long = 'A very long title that goes on and on well past what a search result can show';

  it('truncates the title and description as a search result would', () => {
    render(<SearchPreview title={long} description={'word '.repeat(60)} url="https://e.example/guides/cold-brew" siteName="Ember" />);
    const title = screen.getByTestId('serp-title-desktop');
    expect(title.textContent!.endsWith('…')).toBe(true);
    expect(title.textContent!.length).toBeLessThanOrEqual(61);
    const desc = screen.getByTestId('serp-description-desktop');
    expect(desc.textContent!.length).toBeLessThanOrEqual(161);
  });

  it('shows the url as a breadcrumb and a mobile variant with a shorter description', () => {
    render(<SearchPreview title="Cold brew" description={'word '.repeat(60)} url="https://e.example/guides/cold-brew" siteName="Ember" />);
    expect(screen.getAllByText('e.example › guides › cold-brew')).toHaveLength(2);
    const mobile = screen.getByTestId('serp-description-mobile');
    expect(mobile.textContent!.length).toBeLessThanOrEqual(121);
  });

  it('notes when no description is set', () => {
    render(<SearchPreview title="T" description="" url={null} siteName={null} />);
    expect(screen.getAllByText(/search engines will pick text/i).length).toBeGreaterThan(0);
  });
});

describe('SeoChecklist', () => {
  it('lists each rule with its status', () => {
    render(
      <SeoChecklist
        input={{ title: 'Cold brew', description: '', focusKeyword: 'cold brew', firstParagraph: 'x', image: '', imageAlt: '', answer: '' }}
      />
    );
    expect(screen.getByText('Title length').closest('li')!.getAttribute('data-status')).toBe('pass');
    expect(screen.getByText('Description length').closest('li')!.getAttribute('data-status')).toBe('fail');
    expect(screen.getByText('Focus keyword in first paragraph').closest('li')!.getAttribute('data-status')).toBe('warn');
    expect(screen.getByText(/2 of 7 checks pass/)).toBeTruthy();
  });
});

describe('FaqEditor', () => {
  it('adds, edits and removes questions', () => {
    const onChange = vi.fn();
    const { rerender } = render(<FaqEditor value={[]} onChange={onChange} />);
    fireEvent.click(screen.getByRole('button', { name: /add question/i }));
    expect(onChange).toHaveBeenLastCalledWith([{ question: '', answer: '' }]);

    rerender(<FaqEditor value={[{ question: 'How long?', answer: '' }]} onChange={onChange} />);
    fireEvent.change(screen.getByLabelText('Answer 1'), { target: { value: '12 hours.' } });
    expect(onChange).toHaveBeenLastCalledWith([{ question: 'How long?', answer: '12 hours.' }]);

    fireEvent.click(screen.getByRole('button', { name: /remove question 1/i }));
    expect(onChange).toHaveBeenLastCalledWith([]);
  });

  it('stops at 50 questions', () => {
    const fifty = Array.from({ length: 50 }, (_, i) => ({ question: `Q${i}`, answer: 'A' }));
    render(<FaqEditor value={fifty} onChange={() => {}} />);
    expect((screen.getByRole('button', { name: /add question/i }) as HTMLButtonElement).disabled).toBe(true);
  });
});

describe('SeoPanel', () => {
  const context = { title: 'Cold brew', text: '<p>Cold brew is coffee steeped in cold water. It takes twelve hours.</p>', url: 'https://e.example/cold-brew', siteName: 'Ember', image: null, imageAlt: null };

  it('edits fields and fills description and answer from the content', () => {
    const onChange = vi.fn();
    render(<SeoPanel value={{}} onChange={onChange} context={context} />);

    fireEvent.change(screen.getByLabelText('SEO title'), { target: { value: 'Cold brew guide' } });
    expect(onChange).toHaveBeenLastCalledWith({ title: 'Cold brew guide' });

    fireEvent.click(screen.getByRole('button', { name: /generate description/i }));
    expect(onChange).toHaveBeenLastCalledWith({ description: 'Cold brew is coffee steeped in cold water. It takes twelve hours.' });

    fireEvent.click(screen.getByRole('button', { name: /generate answer/i }));
    expect(onChange.mock.lastCall![0].answer).toContain('Cold brew is coffee steeped in cold water.');
  });

  it('shows counters against the limits', () => {
    render(<SeoPanel value={{ title: 'x'.repeat(70) }} onChange={() => {}} context={context} />);
    expect(screen.getByText('70/60')).toBeTruthy();
    expect((screen.getByLabelText('SEO title') as HTMLInputElement).maxLength).toBe(255);
  });

  // Spec 072
  it('previews text with variables as visitors will see it, and counts the result', () => {
    const variables = { item: { title: 'Cold brew', fields: { city: 'Rotterdam', chef: '' } }, site: { name: 'Ember' }, type: { name: 'Guide' }, locale: 'en' };
    const { container } = render(
      <SeoPanel
        value={{ title: '{item.title} | {item.chef} | {site.name}', description: '{type.name} from {item.city}', og_title: 'Try {item.title}' }}
        onChange={() => {}}
        context={{ ...context, variables }}
      />
    );
    // The field keeps what was typed; the previews show the resolved text
    expect((screen.getByLabelText('SEO title') as HTMLInputElement).value).toBe('{item.title} | {item.chef} | {site.name}');
    expect(screen.getAllByText('Cold brew | Ember').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Guide from Rotterdam').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Try Cold brew').length).toBeGreaterThan(0);
    expect(container.textContent).not.toContain('| |');
    // "Cold brew | Ember" is 17 characters, not the 40 that were typed
    expect(screen.getByText('17/60')).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('shows text from before there were variables as it was written, like the API; a changed text is filled', () => {
    const variables = { item: { title: 'Cold brew', fields: {} }, site: { name: 'Ember' } };
    const saved = { title: 'How to use {title}', og_title: '{item.title} · {site.name}', variables: ['og_title'] };
    const { rerender } = render(<SeoPanel value={saved} onChange={() => {}} context={{ ...context, variables, saved }} />);
    // Not noted by the API as holding variables: literal. Noted: filled
    expect(screen.getAllByText('How to use {title}').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Cold brew · Ember').length).toBeGreaterThan(0);
    expect(screen.queryByRole('alert')).toBeNull();
    // Typing a new title makes it new input: filled, and checked
    rerender(<SeoPanel value={{ ...saved, title: 'New: {title} {nope}' }} onChange={() => {}} context={{ ...context, variables, saved }} />);
    expect(screen.getAllByText('New: Cold brew {nope}').length).toBeGreaterThan(0);
    expect(screen.getByRole('alert').textContent).toContain('{nope} is not a variable');
  });

  it('an old text with braces that are not variables is not flagged while it is left alone', () => {
    const saved = { description: 'Hello {name}' };
    render(<SeoPanel value={saved} onChange={() => {}} context={{ ...context, saved }} />);
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('says which variable does not exist, before saving', () => {
    render(<SeoPanel value={{ title: '{item.title} {site.secret}', og_description: '{nope}' }} onChange={() => {}} context={context} />);
    const alert = screen.getByRole('alert');
    expect(alert.textContent).toContain('{site.secret} is not a variable');
    expect(alert.textContent).toContain('{nope} is not a variable');
  });

  it('shows a value that contains braces as it is', () => {
    const variables = { item: { title: 'Use {site.name} wisely', fields: {} }, site: { name: 'Ember' } };
    render(<SeoPanel value={{ title: '{item.title}' }} onChange={() => {}} context={{ ...context, variables }} />);
    expect(screen.getAllByText('Use {site.name} wisely').length).toBeGreaterThan(0);
  });
});
