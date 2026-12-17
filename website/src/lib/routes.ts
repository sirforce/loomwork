/**
 * Which CMS page each marketing route renders (the `loomwork-site` content, samples/loomwork-site). Used by the
 * pages, the share images and the sitemap, so they never disagree.
 */
export const CMS_ROUTES: Record<string, { type: string; slug: string; eyebrow: string }> = {
  '/': { type: 'home', slug: 'home', eyebrow: 'Open-source headless CMS' },
  '/features/': { type: 'landing-page', slug: 'features', eyebrow: 'Features' },
  '/demos/': { type: 'landing-page', slug: 'demos', eyebrow: 'Live demos' },
  '/tour/': { type: 'landing-page', slug: 'tour', eyebrow: 'Video tour' },
  '/starters/': { type: 'landing-page', slug: 'starters', eyebrow: 'Starters' },
  '/pricing/': { type: 'landing-page', slug: 'pricing', eyebrow: 'Pricing' },
  '/community/': { type: 'landing-page', slug: 'community', eyebrow: 'Community' },
  '/roadmap/': { type: 'landing-page', slug: 'roadmap', eyebrow: 'Roadmap' },
  '/samples/': { type: 'landing-page', slug: 'samples', eyebrow: 'Samples' },
  '/blog/': { type: 'landing-page', slug: 'blog', eyebrow: 'Blog' },
  '/built-with-loomwork/': { type: 'landing-page', slug: 'built-with-loomwork', eyebrow: 'Built with Loomwork' },
  '/contact/': { type: 'contact-page', slug: 'contact', eyebrow: 'Contact' },
};

/** Pages built from the repository at build time, and the privacy page (generated per request). */
export const STATIC_ROUTES = ['/changelog/', '/privacy/'];

export const QUICK_START_TYPE = 'quick-start';
export const quickStartPath = (slug: string) => `/start/${slug}/`;
export const postPath = (slug: string) => `/blog/${slug}/`;
