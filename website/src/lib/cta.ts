/**
 * Calls to action as conversion events. Every link or button whose target is a conversion (a quick start, the
 * demos, the repository, a sample download, the quick start guide, the CMS demo) is tracked with the analytics
 * `track()` helper when clicked: the layout's click listener reads `data-track` / `data-track-props`, which
 * `trackAttrs(href)` adds. Pages never hard-code event names.
 */
import { SITE } from './site';

export interface Cta {
  event: string;
  props: Record<string, string>;
}

const DEMO_HOST = /^([a-z0-9-]+)\.loomwork\.link$/;
const NOT_DEMOS = new Set(['www', 'cms', 'api', 'media']);

export function ctaFor(href: string | null | undefined): Cta | null {
  if (!href) return null;
  let url: URL;
  try {
    url = new URL(href, SITE.url);
  } catch {
    return null;
  }
  const site = new URL(SITE.url);
  if (url.host === site.host) {
    const p = url.pathname;
    const start = /^\/start\/([a-z0-9-]+)\/?$/.exec(p);
    if (start) return { event: 'cta_start', props: { framework: start[1]! } };
    if (/^\/demos\/?$/.test(p)) return { event: 'cta_demos', props: {} };
    const sample = /^\/samples\/([a-z0-9-]+)\.loomwork\.json$/.exec(p);
    if (sample) return { event: 'sample_download', props: { set: sample[1]! } };
    if (/^\/docs\/quick-start\/?$/.test(p)) return { event: 'cta_quick_start', props: {} };
    return null;
  }
  const repo = new URL(SITE.repo);
  if (url.host === repo.host && url.pathname.replace(/\/+$/, '') === repo.pathname) return { event: 'cta_star', props: {} };
  if (url.host === repo.host && url.pathname.startsWith(`${repo.pathname}/`)) return { event: 'cta_source', props: { path: url.pathname.slice(repo.pathname.length + 1) } };
  if (url.host === 'cms.loomwork.link') return { event: 'cta_try_cms', props: {} };
  const demo = DEMO_HOST.exec(url.host);
  if (demo && !NOT_DEMOS.has(demo[1]!)) return { event: 'cta_demos', props: { demo: demo[1]! } };
  return null;
}

/** Attributes for an <a>: `data-track` and `data-track-props` when the target is a conversion. */
export function trackAttrs(href: string | null | undefined): Record<string, string> {
  const cta = ctaFor(href);
  if (!cta) return {};
  return { 'data-track': cta.event, ...(Object.keys(cta.props).length && { 'data-track-props': JSON.stringify(cta.props) }) };
}
