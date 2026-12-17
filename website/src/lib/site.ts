/** Site-wide constants for loomwork.link. */
export const SITE = {
  name: 'Loomwork',
  url: 'https://www.loomwork.link',
  tagline: 'Weave your content. Ship it anywhere.',
  description:
    'Loomwork is an open-source, self-hosted headless CMS (AGPL-3.0, with MIT clients and starters). Multi-tenant with development, staging and production environments, SEO and JSON-LD built in, and a REST API for any framework.',
  repo: 'https://github.com/sirforce/loomwork',
  license: 'AGPL-3.0-only',
} as const;

export const repoFile = (path: string) => `${SITE.repo}/blob/main/${path}`;
export const repoTree = (path: string) => `${SITE.repo}/tree/main/${path}`;

export const NAV = [
  { href: '/features/', label: 'Features' },
  { href: '/demos/', label: 'Demos' },
  { href: '/starters/', label: 'Starters' },
  { href: '/docs/', label: 'Docs' },
  { href: '/pricing/', label: 'Pricing' },
  { href: '/blog/', label: 'Blog' },
] as const;

/** Contact address on the privacy page and in the footer. */
export const CONTACT_EMAIL = 'info@loomwork.link';
/** Who makes Loomwork (spec 052: every site links here). */
export const AUTHOR = { name: 'Brent Ferree', url: 'https://brentferree.com/loomwork' } as const;

/** Docs sidebar: groups in order; pages are matched by slug (the file name). */
export const DOCS_SIDEBAR: { label: string; items: string[] }[] = [
  { label: 'Getting started', items: ['index', 'quick-start', 'build-with-ai'] },
  { label: 'Concepts', items: ['concepts', 'content-modeling'] },
  {
    label: 'Building sites',
    items: ['delivery-api', 'api-reference', 'seo', 'sitemaps-robots-llms', 'banners', 'social', 'webhooks', 'preview', 'localization', 'commerce'],
  },
  {
    label: 'Operating',
    items: ['media-storage', 'environments-keys', 'backups', 'workflow-scheduling', 'deploying', 'security'],
  },
  { label: 'Project', items: ['contributing'] },
];

/** URL of a docs entry from its collection id. */
export const docsHref = (id: string) => (id === 'index' ? '/docs/' : `/docs/${id}/`);
