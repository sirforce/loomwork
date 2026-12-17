import { SITE } from './site';

type Node = Record<string, unknown>;
const ctx = 'https://schema.org';

export const organization = (): Node => ({
  '@context': ctx,
  '@type': 'Organization',
  '@id': `${SITE.url}/#organization`,
  name: SITE.name,
  url: `${SITE.url}/`,
  logo: { '@type': 'ImageObject', url: `${SITE.url}/logo.png`, width: 512, height: 512 },
  sameAs: [SITE.repo],
});

export const website = (): Node => ({
  '@context': ctx,
  '@type': 'WebSite',
  '@id': `${SITE.url}/#website`,
  name: SITE.name,
  url: `${SITE.url}/`,
  description: SITE.description,
  inLanguage: 'en',
  publisher: { '@id': `${SITE.url}/#organization` },
});

export const softwareApplication = (): Node => ({
  '@context': ctx,
  '@type': 'SoftwareApplication',
  '@id': `${SITE.url}/#software`,
  name: SITE.name,
  description: SITE.description,
  url: `${SITE.url}/`,
  applicationCategory: 'DeveloperApplication',
  applicationSubCategory: 'Headless content management system',
  operatingSystem: 'Linux, macOS, Windows (Docker or Node.js 20+)',
  license: 'https://www.gnu.org/licenses/agpl-3.0.html',
  isAccessibleForFree: true,
  codeRepository: SITE.repo,
  offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD', availability: 'https://schema.org/InStock' },
  publisher: { '@id': `${SITE.url}/#organization` },
});

export const breadcrumbs = (trail: { name: string; path: string }[]): Node => ({
  '@context': ctx,
  '@type': 'BreadcrumbList',
  itemListElement: trail.map((t, i) => ({
    '@type': 'ListItem',
    position: i + 1,
    name: t.name,
    item: new URL(t.path, SITE.url).href,
  })),
});

export const techArticle = (a: { title: string; description: string; path: string; image: string; modified?: Date }): Node => ({
  '@context': ctx,
  '@type': 'TechArticle',
  headline: a.title,
  description: a.description,
  url: new URL(a.path, SITE.url).href,
  mainEntityOfPage: new URL(a.path, SITE.url).href,
  image: new URL(a.image, SITE.url).href,
  inLanguage: 'en',
  ...(a.modified && { dateModified: a.modified.toISOString() }),
  author: { '@id': `${SITE.url}/#organization` },
  publisher: { '@id': `${SITE.url}/#organization` },
  isPartOf: { '@id': `${SITE.url}/#website` },
});

export const blogPosting = (p: {
  title: string;
  description: string;
  path: string;
  image: string;
  published: Date;
  modified?: Date;
  author: string;
  tags: string[];
}): Node => ({
  '@context': ctx,
  '@type': 'BlogPosting',
  headline: p.title,
  description: p.description,
  url: new URL(p.path, SITE.url).href,
  mainEntityOfPage: new URL(p.path, SITE.url).href,
  image: new URL(p.image, SITE.url).href,
  datePublished: p.published.toISOString(),
  dateModified: (p.modified ?? p.published).toISOString(),
  author: { '@type': 'Organization', name: p.author, url: `${SITE.url}/` },
  publisher: { '@id': `${SITE.url}/#organization` },
  keywords: p.tags.join(', '),
  inLanguage: 'en',
});

/** JSON for a <script type="application/ld+json"> body; "<" can never close the element. */
export const safeJson = (v: unknown) =>
  JSON.stringify(v).replace(/</g, '\\u003c').replace(/>/g, '\\u003e').replace(/&/g, '\\u0026');
