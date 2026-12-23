/**
 * The browser tab title of an Admin page: area | environment | tenant | Loomwork, so several tabs on different
 * tenants and environments can be told apart, e.g. "SEO | Production | Ember & Oak | Loomwork".
 */
import { navGroups, superAdminNav } from '@/components/layout/sidebar';

export const PRODUCT = 'Loomwork';
const SEPARATOR = ' | ';

/** Pages reached from somewhere other than the sidebar */
const OTHER_AREAS: Array<{ href: string; title: string }> = [
  { href: '/profile', title: 'Profile' },
  { href: '/settings', title: 'Settings' },
  { href: '/admin', title: 'Super Admin' },
];

const tenantAreas = navGroups.flatMap((g) => g.items.map((i) => ({ href: i.href, title: i.title })));
const superAdminAreas = superAdminNav.items.map((i) => ({ href: i.href, title: i.title }));
// The most specific entry wins: /settings/seo/audit before /settings/seo
const AREAS = [...tenantAreas, ...superAdminAreas, ...OTHER_AREAS].sort((a, b) => b.href.length - a.href.length);

const under = (pathname: string, href: string) => pathname === href || pathname.startsWith(`${href}/`);
export const isSuperAdminPath = (pathname: string) => under(pathname, '/admin');

/** "data-retention" → "Data retention" */
const fromSegment = (segment: string) => {
  const words = decodeURIComponent(segment).replace(/[-_]+/g, ' ').trim();
  return words ? words.charAt(0).toUpperCase() + words.slice(1) : null;
};

/** The name of the area a path is in: the sidebar's own label, or the last word of the path. */
export function areaForPath(pathname: string | null | undefined): string | null {
  const path = (pathname ?? '').replace(/\/+$/, '') || '/';
  if (path === '/') return null;
  const known = AREAS.find((a) => under(path, a.href));
  // One page type, collection or component: its key first, so that tabs on several can be told apart
  const modelled = /^\/settings\/content-model\/[^/]+\/([^/]+)$/.exec(path);
  if (known && modelled) return `${decodeURIComponent(modelled[1]!)} · ${known.title}`;
  // "Settings" and "Super Admin" are sections, not areas: a page of theirs outside the sidebar gets its own name
  if (known && !(OTHER_AREAS.some((o) => o.href === known.href && o.href !== '/profile') && path !== known.href)) return known.title;
  const segments = path.split('/').filter(Boolean);
  return fromSegment(segments[segments.length - 1] ?? '');
}

export function pageTitle(input: { pathname: string | null | undefined; environment?: string | null | undefined; tenant?: string | null | undefined }): string {
  const area = areaForPath(input.pathname);
  // Super admin pages work across tenants: naming the selected tenant there would mislead
  const scope = isSuperAdminPath(input.pathname ?? '') ? ['Super Admin'] : [input.environment, input.tenant];
  return [area, ...scope, PRODUCT].filter((part): part is string => typeof part === 'string' && part.trim() !== '').join(SEPARATOR);
}
