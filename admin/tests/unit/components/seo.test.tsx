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
});
