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
  { href: '/#try-cms', label: 'Try the CMS' },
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
  { label: 'Get started', items: ['index', 'quick-start', 'concepts'] },
  { label: 'Content', items: ['content-modeling', 'localization', 'media-storage', 'workflow-scheduling', 'editing-together', 'copy-and-sync', 'versioned-docs', 'import-from-a-blog'] },
  { label: 'Forms and commerce', items: ['forms', 'products', 'commerce', 'orders'] },
  { label: 'Site settings', items: ['seo', 'sitemaps-robots-llms', 'social', 'banners', 'themes', 'analytics'] },
  { label: 'Delivery', items: ['delivery-api', 'api-reference', 'preview', 'members-only-content', 'webhooks', 'hooks'] },
  {
    label: 'Operating',
    items: ['environments-keys', 'team-roles', 'audit-log', 'backups', 'deploying', 'security'],
  },
  { label: 'Build', items: ['cli', 'build-with-ai', 'contributing'] },
];

/** URL of a docs entry from its collection id. */
export const docsHref = (id: string) => (id === 'index' ? '/docs/' : `/docs/${id}/`);
