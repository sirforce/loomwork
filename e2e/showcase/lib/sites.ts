/**
 * The showcase sites under test, with their local URLs. Every URL can be overridden from the environment
 * (E2E_<ID>_URL, for example E2E_COFFEE_URL), so the same suite runs against another local stack.
 */
export type SiteId = 'www' | 'coffee' | 'travel' | 'restaurant' | 'saas' | 'agency' | 'dj' | 'launch';

export interface Site {
  id: SiteId;
  /** The business name used in the demo bar (a prefix is enough: "Ember & Oak" matches "Ember & Oak Coffee"). */
  name: string;
  tenant: string;
  /** Public host in the showcase manifest (used for the "More demos" self-exclusion check). */
  host: string;
  base: string;
  starter: string;
  demo: boolean;
  /** Pages with listings that must carry "Fictitious, for demonstration only". */
  listings: string[];
  /** Has a /shop. */
  shop: boolean;
}

const env = (id: string, fallback: string) => (process.env[`E2E_${id.toUpperCase()}_URL`] ?? fallback).replace(/\/$/, '');

export const API_URL = (process.env.E2E_API_URL ?? 'http://localhost:3970').replace(/\/$/, '');
export const ADMIN_URL = (process.env.E2E_ADMIN_URL ?? 'http://localhost:3971').replace(/\/$/, '');

export const SITES: Site[] = [
  { id: 'www', name: 'Loomwork', tenant: 'loomwork', host: 'www.loomwork.link', base: env('www', 'http://localhost:4508'), starter: 'website', demo: false, listings: [], shop: false },
  { id: 'coffee', name: 'Ember & Oak', tenant: 'ember-and-oak', host: 'coffee.loomwork.link', base: env('coffee', 'http://localhost:4509'), starter: 'nextjs', demo: true, listings: ['/shop', '/subscriptions'], shop: true },
  { id: 'travel', name: 'Wayfarer Journal', tenant: 'wayfarer-journal', host: 'travel.loomwork.link', base: env('travel', 'http://localhost:4502'), starter: 'astro', demo: true, listings: [], shop: true },
  { id: 'restaurant', name: 'Harbor Table', tenant: 'harbor-table', host: 'restaurant.loomwork.link', base: env('restaurant', 'http://localhost:4503'), starter: 'nuxt', demo: true, listings: ['/menu', '/reservations'], shop: true },
  { id: 'saas', name: 'Relay', tenant: 'relay', host: 'saas.loomwork.link', base: env('saas', 'http://localhost:4504'), starter: 'sveltekit', demo: true, listings: ['/pricing'], shop: true },
  { id: 'agency', name: 'Northlight Studio', tenant: 'northlight-studio', host: 'agency.loomwork.link', base: env('agency', 'http://localhost:4505'), starter: 'aspnetcore', demo: true, listings: ['/shop', '/careers'], shop: true },
  { id: 'dj', name: 'Halcyon Hart', tenant: 'halcyon-hart', host: 'dj.loomwork.link', base: env('dj', 'http://localhost:4506'), starter: 'sveltekit', demo: true, listings: ['/packages', '/events'], shop: true },
  { id: 'launch', name: 'Volta', tenant: 'volta', host: 'launch.loomwork.link', base: env('launch', 'http://localhost:4507'), starter: 'astro', demo: true, listings: ['/pre-order', '/shop'], shop: true },
];

export const DEMOS = SITES.filter((s) => s.demo);
export const site = (id: SiteId) => SITES.find((s) => s.id === id)!;

const MEDIA_URL = (process.env.E2E_MEDIA_URL ?? 'http://localhost:10170').replace(/\/$/, '');

/** Origins of the stack under test (sites, API, Admin UI, media). */
export const STACK_ORIGINS = new Set([API_URL, ADMIN_URL, MEDIA_URL].map((u) => new URL(u).origin));
export const isStackUrl = (url: string) => {
  try {
    const o = new URL(url).origin;
    return STACK_ORIGINS.has(o) || SITES.some((s) => new URL(s.base).origin === o);
  } catch {
    return false;
  }
};

/**
 * Origins that belong to the stack under test (sites, API, Admin, media), locally or through the preview tunnels
 * (E2E_*_URL): failures there are ours, and they are never blocked as external.
 */
export function isLocalUrl(url: string): boolean {
  try {
    const u = new URL(url);
    return u.hostname === 'localhost' || u.hostname === '127.0.0.1' || isStackUrl(url);
  } catch {
    return false;
  }
}
