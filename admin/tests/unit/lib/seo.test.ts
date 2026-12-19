import { describe, it, expect } from 'vitest';
import {
  SEO_LIMITS,
  stripHtml,
  truncateForPreview,
  counterState,
  generateDescription,
  generateAnswer,
  firstParagraph,
  seoChecklist,
  cleanSeo,
} from '../../../src/lib/seo';

describe('seo helpers', () => {
  it('uses the CLAUDE.md limits with search-friendly recommendations', () => {
    expect(SEO_LIMITS.title).toEqual({ recommended: 60, max: 255 });
    expect(SEO_LIMITS.description).toEqual({ recommended: 160, max: 500 });
  });

  it('strips html', () => {
    expect(stripHtml('<p>Tea &amp; <b>coffee</b></p><p>more</p>')).toBe('Tea & coffee more');
  });

  it('truncates previews at a word with an ellipsis', () => {
    expect(truncateForPreview('short', 60)).toEqual({ text: 'short', truncated: false });
    const r = truncateForPreview('The quick brown fox jumps over the lazy dog again and again', 30);
    expect(r.truncated).toBe(true);
    expect(r.text).toBe('The quick brown fox jumps …');
    expect(r.text.length).toBeLessThanOrEqual(31);
  });

  it('rates lengths against recommended and max', () => {
    expect(counterState(0, 60, 255)).toBe('empty');
    expect(counterState(60, 60, 255)).toBe('ok');
    expect(counterState(61, 60, 255)).toBe('long');
    expect(counterState(256, 60, 255)).toBe('over');
  });

  it('generates a description from whole sentences within 160 characters', () => {
    const text = 'Cold brew is coffee steeped in cold water. It takes twelve hours. ' + 'It is smooth and sweet. '.repeat(10);
    const d = generateDescription(`<p>${text}</p>`);
    expect(d.startsWith('Cold brew is coffee steeped in cold water. It takes twelve hours.')).toBe(true);
    expect(d.length).toBeLessThanOrEqual(160);
    expect(d.endsWith('.')).toBe(true);
  });

  it('cuts at a word when the first sentence is too long', () => {
    const d = generateDescription('word '.repeat(80));
    expect(d.length).toBeLessThanOrEqual(160);
    expect(d.endsWith('…')).toBe(true);
  });

  it('generates a 40-60 word answer from the text', () => {
    const sentence = 'Cold brew is coffee steeped slowly in cold water for many hours. ';
    const a = generateAnswer(sentence.repeat(10));
    const words = a.split(/\s+/).length;
    expect(words).toBeGreaterThanOrEqual(40);
    expect(words).toBeLessThanOrEqual(60);
    expect(generateAnswer('')).toBe('');
  });

  it('finds the first paragraph', () => {
    expect(firstParagraph('<h1>T</h1><p>First <em>one</em></p><p>Second</p>')).toBe('First one');
    expect(firstParagraph('Plain text only')).toBe('Plain text only');
  });

  it('turns cleared values into nulls so the API clears them', () => {
    expect(cleanSeo({ title: '', description: 'x', faq: [], noindex: false })).toEqual({ title: null, description: 'x', faq: null, noindex: false });
  });
});

describe('seoChecklist', () => {
  const base = {
    title: 'Cold brew at home',
    description: 'How to make cold brew at home in twelve hours, with a ratio that works.',
    focusKeyword: 'cold brew',
    firstParagraph: 'Cold brew is easy.',
    image: 'https://cdn.example/a.jpg',
    imageAlt: 'A glass',
    answer: 'word '.repeat(50).trim(),
  };
  const status = (input: Partial<typeof base>, id: string) =>
    seoChecklist({ ...base, ...input }).find((c) => c.id === id)!.status;

  it('passes a complete item', () => {
    expect(seoChecklist(base).every((c) => c.status === 'pass')).toBe(true);
  });

  it('checks title and description length', () => {
    expect(status({ title: '' }, 'title_length')).toBe('fail');
    expect(status({ title: 'x'.repeat(61) }, 'title_length')).toBe('warn');
    expect(status({ description: '' }, 'description_length')).toBe('fail');
    expect(status({ description: 'x'.repeat(161) }, 'description_length')).toBe('warn');
  });

  it('checks the focus keyword in title, description and first paragraph', () => {
    expect(status({ title: 'Iced coffee' }, 'keyword_title')).toBe('warn');
    expect(status({ description: 'Nothing here' }, 'keyword_description')).toBe('warn');
    expect(status({ firstParagraph: 'Nope' }, 'keyword_first_paragraph')).toBe('warn');
    expect(status({ focusKeyword: '' }, 'keyword_title')).toBe('warn');
    expect(status({ title: 'COLD BREW guide' }, 'keyword_title')).toBe('pass');
  });

  it('checks image alt text', () => {
    expect(status({ imageAlt: '' }, 'image_alt')).toBe('fail');
    expect(status({ image: '', imageAlt: '' }, 'image_alt')).toBe('warn');
  });

  it('checks the answer summary', () => {
    expect(status({ answer: '' }, 'answer')).toBe('warn');
    expect(status({ answer: 'Too short.' }, 'answer')).toBe('warn');
  });
});

describe('formatApiError', () => {
  it('reads field errors nested under details.errors (the API validation shape)', async () => {
    const { formatApiError } = await import('@/lib/seo');
    expect(formatApiError({ code: 'VALIDATION_ERROR', message: 'Validation failed', details: { errors: { base_url: ['Invalid url'], 'theme.radius': ['Invalid enum value'] } } }, 422)).toBe(
      'base_url: Invalid url; theme.radius: Invalid enum value'
    );
  });

  it('still reads flat details, then error, then message, then the status', async () => {
    const { formatApiError } = await import('@/lib/seo');
    expect(formatApiError({ details: { name: ['Required'] } }, 422)).toBe('name: Required');
    expect(formatApiError({ error: 'Nope' }, 400)).toBe('Nope');
    expect(formatApiError({ message: 'Gone' }, 404)).toBe('Gone');
    expect(formatApiError({}, 500)).toBe('Request failed (500)');
  });

  it('never shows [object Object]', async () => {
    const { formatApiError } = await import('@/lib/seo');
    expect(formatApiError({ details: { nested: { deep: 1 } } }, 422)).not.toContain('[object Object]');
  });
});

// Spec 072: the API checks the variables of every SEO text it is sent, so only what changed is sent
describe('cleanSeo with what was loaded', () => {
  const loaded = { title: 'Hello {name}', description: 'Plain', noindex: true, faq: [{ question: 'Q', answer: 'A' }], variables: ['og_title'], og_title: '{item.title}' };

  it('sends nothing when nothing changed, and never the API\'s own note', () => {
    expect(cleanSeo({ ...loaded }, loaded)).toEqual({});
    expect(cleanSeo(loaded)).not.toHaveProperty('variables');
  });

  it('sends only the keys that changed, and null for one that was emptied or removed', () => {
    expect(cleanSeo({ ...loaded, description: 'Changed' }, loaded)).toEqual({ description: 'Changed' });
    expect(cleanSeo({ ...loaded, description: '  ' }, loaded)).toEqual({ description: null });
    const { noindex: _gone, ...rest } = loaded;
    expect(cleanSeo(rest, loaded)).toEqual({ noindex: null });
    expect(cleanSeo({ ...loaded, faq: [] }, loaded)).toEqual({ faq: null });
    expect(cleanSeo({ ...loaded, faq: [{ question: 'Q', answer: 'A' }] }, loaded)).toEqual({});
    expect(cleanSeo({ ...loaded, canonical_url: 'https://e.example/x' }, loaded)).toEqual({ canonical_url: 'https://e.example/x' });
  });

  it('a new item sends everything that is set', () => {
    expect(cleanSeo({ title: 'T', description: '' }, {})).toEqual({ title: 'T' });
  });
});
