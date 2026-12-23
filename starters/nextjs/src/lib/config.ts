import 'server-only';
import { isDemo, moreDemos } from './loomwork/demo';

/** Server-side configuration. None of these values are exposed to the browser. */
const list = (v: string | undefined) => (v ?? '').split(',').map((s) => s.trim()).filter(Boolean);

export const config = {
  // Server-to-server calls use the private address when one is set (the public one is still what a build uses)
  apiUrl: process.env.LOOMWORK_API_INTERNAL_URL || process.env.LOOMWORK_API_URL || 'http://localhost:3960',
  readToken: process.env.LOOMWORK_READ_TOKEN ?? '',
  previewToken: process.env.LOOMWORK_PREVIEW_TOKEN ?? '',
  previewSecret: process.env.LOOMWORK_PREVIEW_SECRET ?? '',
  webhookSecret: process.env.LOOMWORK_WEBHOOK_SECRET ?? '',
  siteUrl: (process.env.SITE_URL ?? 'http://localhost:4100').replace(/\/+$/, ''),
  revalidate: Number(process.env.LOOMWORK_REVALIDATE ?? 3600),
  pageTypes: list(process.env.LOOMWORK_PAGE_TYPES),
  collections: list(process.env.LOOMWORK_COLLECTIONS),
  prerender: process.env.LOOMWORK_PRERENDER !== 'false',
  /** LOOMWORK_DEMO=true: demo banner, notices and "(Loomwork demo)" titles. */
  demo: isDemo(process.env.LOOMWORK_DEMO),
  /** LOOMWORK_DEMO_FILES=true: file fields of forms show a file picker for demonstration; the file is never sent. */
  demoFiles: isDemo(process.env.LOOMWORK_DEMO_FILES),
  /** Demo sites: the footer's "More demos" (LOOMWORK_DEMO_LINKS, else the showcase demos), without this site. */
  demoLinks: moreDemos(process.env.LOOMWORK_DEMO_LINKS, process.env.SITE_URL ?? 'http://localhost:4100', { siteId: process.env.LOOMWORK_SITE_ID }),
};
