/**
 * Public site settings (demo mode, Turnstile site key, analytics providers), read from the server's
 * environment at request time and handed to the browser in the page payload. Keys never go here.
 */
import { publicSiteConfig, type PublicSiteConfig } from '../../shared/loomwork/site';

export default defineNuxtPlugin(() => {
  useState<PublicSiteConfig>('lw-site', () => publicSiteConfig(import.meta.server ? process.env : {}));
});
