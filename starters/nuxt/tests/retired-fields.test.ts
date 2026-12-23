/**
 * Spec 079: a field a template expects can be retired from the model, and a reference whose target is deleted or
 * restricted arrives as its raw id. Sections render what is left: no empty elements, no "undefined", no crash.
 */
import { createSSRApp, h } from 'vue';
import { renderToString } from 'vue/server-renderer';
import { describe, expect, it } from 'vitest';
import SectionList from '../app/components/SectionList.vue';
import AnchorNav from '../app/components/sections/AnchorNav.vue';
import CaseStudies from '../app/components/sections/CaseStudies.vue';
import CtaBanner from '../app/components/sections/CtaBanner.vue';
import EpkDownload from '../app/components/sections/EpkDownload.vue';
import EventCalendar from '../app/components/sections/EventCalendar.vue';
import FaqList from '../app/components/sections/FaqList.vue';
import MixList from '../app/components/sections/MixList.vue';
import Quote from '../app/components/sections/Quote.vue';
import Testimonials from '../app/components/sections/Testimonials.vue';
import ThemeNights from '../app/components/sections/ThemeNights.vue';
import { cardFor, firstImage } from '../shared/loomwork/content';

async function render(component: any, props: Record<string, unknown>) {
  const app = createSSRApp({ render: () => h(component, props) });
  app.component('NuxtLink', { props: ['to'], setup: (p: any, { slots, attrs }: any) => () => h('a', { ...attrs, href: p.to }, slots.default?.()) });
  app.config.warnHandler = () => {};
  return (await renderToString(app)).replace(/<!--[\s\S]*?-->/g, '');
}
const section = (type: string, fields: Record<string, unknown>) => ({ type, fields, views: [] });

describe('sections with a retired main field', () => {
  it('leaves out the empty element', async () => {
    expect(await render(CtaBanner, { section: section('cta_banner', { text: 'Only text' }) })).not.toContain('<h2>');
    expect((await render(CtaBanner, { section: section('cta_banner', {}) })).trim()).toBe('');
    expect((await render(Quote, { section: section('quote', { attribution: 'Ana' }) })).trim()).toBe('');
    const faq = await render(FaqList, { section: section('faq_list', { faqs: [{ answer: '<p>No question</p>' }, { question: 'Why?', answer: '<p>Because.</p>', __anchor: 'why' }] }) });
    expect(faq.match(/<details/g)).toHaveLength(1);
    expect(faq).toContain('<summary>Why?</summary>');
    const studies = await render(CaseStudies, { section: section('case_studies', { studies: [{ video_mp4: { src: '/a.mp4' } }] }) });
    expect(studies).not.toContain('undefined');
    expect(studies).not.toContain('<h3></h3>');
    const quotes = await render(Testimonials, { section: section('testimonials', { testimonials: [{ quote: 'One' }, { quote: 'Two' }] }) });
    expect(quotes.match(/<blockquote>/g)).toHaveLength(2);
    expect(quotes).not.toContain('<strong></strong>');
  });

  it('treats a reference field that is not a list as empty', async () => {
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
      await expect(render(component, { section: section(type, { [key]: 42 }) }), `${type}.${key}`).resolves.toBeTypeOf('string');
      await expect(render(component, { section: section(type, { [key]: [42, null, 'x'] }) }), `${type}.${key} list`).resolves.toBeTypeOf('string');
    }
    await expect(render(SectionList, { sections: [section('faq_list', { faqs: 7 })] })).resolves.toBeTypeOf('string');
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
