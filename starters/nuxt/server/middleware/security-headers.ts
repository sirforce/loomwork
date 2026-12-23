/**
 * Baseline security headers on every response. Framing stays open for the configured Admin origin
 * (LOOMWORK_ADMIN_ORIGIN / NUXT_LOOMWORK_ADMIN_ORIGIN) so the Admin UI can preview the site in an iframe.
 * Also removes X-Powered-By (Nuxt).
 */
import { securityHeaders } from '../../shared/loomwork/security-headers';

export default defineEventHandler((event) => {
  const env = process.env;
  const admin = env.LOOMWORK_ADMIN_ORIGIN || env.NUXT_LOOMWORK_ADMIN_ORIGIN || '';
  const api = env.LOOMWORK_API_URL || (useRuntimeConfig().loomwork as { apiUrl?: string })?.apiUrl || '';
  // AZURE_STORAGE_PUBLIC_URL is the CMS server's name for the media origin: a legacy fallback, kept for sites
  // already configured with it. New sites set LOOMWORK_MEDIA_ORIGIN.
  const media = env.LOOMWORK_MEDIA_ORIGIN || env.AZURE_STORAGE_PUBLIC_URL || '';
  const headers = securityHeaders({
    adminOrigin: admin || undefined,
    connectHosts: [api, media].flatMap((u) => {
      try {
        return u ? [new URL(u).origin] : [];
      } catch {
        return [];
      }
    }),
    production: process.env.NODE_ENV === 'production',
  });
  for (const [k, v] of Object.entries(headers)) setResponseHeader(event, k, v);
  // Nuxt / Nitro advertise themselves; drop the banner.
  setResponseHeader(event, 'x-powered-by', '');
  removeResponseHeader(event, 'x-powered-by');
});
