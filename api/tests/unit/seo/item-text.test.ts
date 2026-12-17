import { describe, it, expect } from 'vitest';
import { itemText } from '../../../src/modules/seo/resolve-seo.js';

describe('itemText (description fallback)', () => {
  it('uses prose, not links, icons, labels or alt text', () => {
    const text = itemText({
      fields: {
        headline: 'Welcome to Our Platform',
        primary_cta_label: 'Get Started',
        primary_cta_url: '/signup',
        sections: [
          {
            type: 'feature_grid',
            fields: {
              features: [
                { icon: 'zap', title: 'Lightning fast', description: 'Content delivery that keeps up with your traffic, anywhere.' },
                { icon: 'shield', title: 'Secure', description: 'Enterprise-grade security for every environment you run.' },
              ],
            },
          },
          { type: 'rich_text', fields: { body: '<p>Loomwork stores your content once and delivers it to every site and app you build.</p>' } },
        ],
        hero_image_alt: 'A loom with indigo thread',
      },
    } as never);

    expect(text.startsWith('Loomwork stores your content once')).toBe(true);
    expect(text).toContain('Content delivery that keeps up with your traffic');
    for (const noise of ['/signup', 'zap', 'shield', 'Get Started', 'A loom with indigo thread']) {
      expect(text).not.toContain(noise);
    }
  });

  it('prefers the body when there is one', () => {
    expect(itemText({ body: '<p>Body text here.</p>', fields: { x: 'Other words entirely here' } } as never)).toBe('Body text here.');
  });
});
