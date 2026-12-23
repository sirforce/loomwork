/**
 * Spec 079: a field a template expects can be retired from the model, and a reference whose target is deleted or
 * restricted arrives as its raw id. Sections render what is left: no empty elements, no "undefined", no crash.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { render as svelteRender } from 'svelte/server';
import { describe, expect, it } from 'vitest';
import SectionList from '../src/lib/components/SectionList.svelte';
import AnchorNav from '../src/lib/components/sections/AnchorNav.svelte';
import CaseStudies from '../src/lib/components/sections/CaseStudies.svelte';
import CtaBanner from '../src/lib/components/sections/CtaBanner.svelte';
import EpkDownload from '../src/lib/components/sections/EpkDownload.svelte';
import EventCalendar from '../src/lib/components/sections/EventCalendar.svelte';
import FaqList from '../src/lib/components/sections/FaqList.svelte';
import MixList from '../src/lib/components/sections/MixList.svelte';
import Quote from '../src/lib/components/sections/Quote.svelte';
import Testimonials from '../src/lib/components/sections/Testimonials.svelte';
import ThemeNights from '../src/lib/components/sections/ThemeNights.svelte';
import { cardFor, firstImage } from '../src/lib/loomwork/content';

const render = (component: any, props: Record<string, unknown>) => svelteRender(component, { props }).body.replace(/<!--[\s\S]*?-->/g, '');
const section = (type: string, fields: Record<string, unknown>) => ({ type, fields, views: [] });

describe('keyed each blocks', () => {
  // Svelte 5 throws each_key_duplicate in the browser when two rows share a key (or have none), so every key
  // includes the row's index. The server does not check, so this reads the templates.
  const files = (dir: string): string[] =>
    readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(join(dir, e.name)) : e.name.endsWith('.svelte') ? [join(dir, e.name)] : []));
  it('every key is unique for any data: it includes the index', () => {
    const bad: string[] = [];
    for (const file of files(resolve(__dirname, '..', 'src'))) {
      for (const m of readFileSync(file, 'utf8').matchAll(/\{#each\s+.*?\s+as\s+.*?\((.+?)\)\}/g)) {
        const index = /,\s*(\w+)\s*\(/.exec(m[0])?.[1];
        if (!index || !new RegExp(`\\b${index}\\b`).test(m[1]!)) bad.push(`${file}: ${m[0]}`);
      }
    }
    expect(bad).toEqual([]);
  });

  it('renders rows that share a key or have none', () => {
    const soon = new Date(Date.now() + 5 * 86_400_000).toISOString().slice(0, 10);
    const cal = render(EventCalendar, { section: section('event_calendar', { availability: [{ date: soon, status: 'booked' }, { date: soon, status: 'hold' }] }) });
    expect(cal.match(/class="availability-date/g)).toHaveLength(2);
    const quotes = render(Testimonials, { section: section('testimonials', { testimonials: [{ quote: 'One' }, { quote: 'Two' }] }) });
    expect(quotes.match(/<blockquote>/g)).toHaveLength(2);
    expect(quotes).not.toContain('<strong></strong>');
  });
});

describe('sections with a retired main field', () => {
  it('leaves out the empty element', () => {
    expect(render(CtaBanner, { section: section('cta_banner', { text: 'Only text' }) })).not.toContain('<h2>');
    expect(render(CtaBanner, { section: section('cta_banner', {}) }).trim()).toBe('');
    expect(render(Quote, { section: section('quote', { attribution: 'Ana' }) }).trim()).toBe('');
    const faq = render(FaqList, { section: section('faq_list', { faqs: [{ answer: '<p>No question</p>' }, { question: 'Why?', answer: '<p>Because.</p>', __anchor: 'why' }] }) });
    expect(faq.match(/<details/g)).toHaveLength(1);
    expect(faq).toContain('<summary>Why?</summary>');
    const studies = render(CaseStudies, { section: section('case_studies', { studies: [{ video_mp4: { src: '/a.mp4' } }] }) });
    expect(studies).not.toContain('undefined');
    expect(studies).not.toContain('<h3></h3>');
  });

  it('treats a reference field that is not a list as empty', () => {
    for (const [component, type, key] of [
      [AnchorNav, 'anchor_nav', 'links'],
      [CaseStudies, 'case_studies', 'studies'],
      [EpkDownload, 'epk_download', 'photos'],
      [EventCalendar, 'event_calendar', 'events'],
      [EventCalendar, 'event_calendar', 'availability'],
      [MixList, 'mix_list', 'mixes'],
      [Testimonials, 'testimonials', 'testimonials'],
      [ThemeNights, 'theme_nights', 'nights'],
      [FaqList, 'faq_list', 'faqs'],
    ] as const) {
      expect(() => render(component, { section: section(type, { [key]: 42 }) }), `${type}.${key}`).not.toThrow();
      expect(() => render(component, { section: section(type, { [key]: [42, null, 'x'] }) }), `${type}.${key} list`).not.toThrow();
    }
    expect(() => render(SectionList, { sections: [section('faq_list', { faqs: 7 })] })).not.toThrow();
  });
});

describe('a multiple media field used as the image', () => {
  const lookup = { media: () => undefined } as any;
  const list = [{ src: '/a.jpg', alt: 'A' }, { src: '/b.jpg', alt: 'B' }];
  it('gives a card the first image when the values are already image objects', () => {
    expect(cardFor({ name: 'A', image: list }, null, lookup).image).toEqual({ src: '/a.jpg', alt: 'A' });
    expect(cardFor({ name: 'A', image: ['/a.jpg'] }, null, lookup).image).toEqual({ src: '/a.jpg', alt: '' });
  });
  it('gives an item hero the first image, never the list', () => {
    expect(firstImage(list)).toEqual({ src: '/a.jpg', alt: 'A' });
    expect(firstImage({ src: '/c.jpg', alt: 'C' })).toEqual({ src: '/c.jpg', alt: 'C' });
    expect(firstImage([42, null])).toBeUndefined();
    expect(firstImage({ href: '/not-an-image' })).toBeUndefined();
    expect(firstImage('x')).toBeUndefined();
  });
});
