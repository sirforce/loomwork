import type { SiteForm } from './loomwork/forms';

/** The newsletter form until the CMS's `newsletter` definition has loaded (see Newsletter.astro). */
export const NEWSLETTER_FALLBACK: SiteForm = {
  key: 'newsletter',
  name: 'Newsletter',
  definition: {
    version: 1,
    layout: 'single',
    fields: [{ key: 'email', type: 'email', label: 'Email', required: true }],
    endings: [{ id: 'subscribed', title: "You're on the list", message: "Thanks. We'll write when there's a release worth reading about." }],
  },
  settings: {},
  started_token: null,
  legacy: false,
};
