/**
 * The Loomwork loader for this server, configured from the environment
 * (src/env.ts → $app/env/private: read when the server starts, never sent to the browser).
 */
import * as env from '$app/env/private';
import { createClient } from '@loomwork-cms/client';
import { fallbackContactForm, formFilesMode, toFormPayload, type FormFilesMode, type FormPayload } from '../../loomwork/forms';
import { PREVIEW_COOKIE, verifyPreviewToken } from '../../loomwork/security';
import { publicSiteConfig, resolvePage, type PublicSiteConfig } from '../../loomwork/site';
import { NO_THEME, themeHead, type ThemeHead } from '../../loomwork/theme-head';
import { commerceRoute, type CommerceRoute } from './commerce-http';
import { createLoader, type Loader } from './loader';

/** Refuse placeholder secrets such as `change-me` so a copied .env.example cannot open preview or webhooks. */
function secretOrEmpty(value: string | undefined): string {
  const v = (value ?? '').trim();
  if (!v) return '';
  if (/change.?me/i.test(v) || v === 'secret' || v === 'changeme') return '';
  return v;
}

export const settings = () => ({
  // Server-to-server calls use the private address when one is set
  apiUrl: env.LOOMWORK_API_INTERNAL_URL || env.LOOMWORK_API_URL || '',
  readToken: env.LOOMWORK_READ_TOKEN ?? '',
  previewToken: env.LOOMWORK_PREVIEW_TOKEN ?? '',
  previewSecret: secretOrEmpty(env.LOOMWORK_PREVIEW_SECRET),
  webhookSecret: secretOrEmpty(env.LOOMWORK_WEBHOOK_SECRET),
  siteUrl: env.SITE_URL ?? '',
});

/** Demo mode, Turnstile site key and analytics providers: public values only (spec 052). */
export function siteConfig(): PublicSiteConfig {
  return publicSiteConfig({
    LOOMWORK_DEMO: env.LOOMWORK_DEMO,
    LOOMWORK_DEMO_LINKS: env.LOOMWORK_DEMO_LINKS,
    SITE_URL: env.SITE_URL,
    LOOMWORK_SITE_ID: env.LOOMWORK_SITE_ID,
    TURNSTILE_SITE_KEY: env.TURNSTILE_SITE_KEY,
    POSTHOG_KEY: env.POSTHOG_KEY,
    POSTHOG_HOST: env.POSTHOG_HOST,
    PLAUSIBLE_DOMAIN: env.PLAUSIBLE_DOMAIN,
    PLAUSIBLE_SRC: env.PLAUSIBLE_SRC,
    GA4_MEASUREMENT_ID: env.GA4_MEASUREMENT_ID,
    GTM_CONTAINER_ID: env.GTM_CONTAINER_ID,
  });
}

let formsClient: ReturnType<typeof createClient>['forms'] | undefined;

/** The CMS forms API with the server-held read key. Server only. */
export function forms() {
  if (!formsClient) {
    const s = settings();
    formsClient = createClient({ baseUrl: s.apiUrl, token: s.readToken }).forms;
  }
  return formsClient;
}

/** A published form, or null when there is none (the contact page then uses the built-in form). */
/**
 * A form as the page at `path` shows it (with the built-in contact form and its topics), for a submit without
 * JavaScript; else the published form, or the built-in contact form.
 */
export async function formOnPage(key: string, path: string): Promise<FormPayload | null> {
  const page = await resolvePage(path, { load: (p) => loomwork().load(p, {}), getForm, config: siteConfig(), siteUrl: settings().siteUrl || undefined }).catch(() => null);
  return page?.forms[key] ?? (await getForm(key).catch(() => null)) ?? (key === 'contact' ? fallbackContactForm() : null);
}

/**
 * What file fields do on this site (spec 081): LOOMWORK_FORM_FILES = upload | demo | off. LOOMWORK_DEMO_FILES=true
 * still means demo; unset, a demo site (LOOMWORK_DEMO=true) is off and any other site uploads.
 */
export function formFiles(): FormFilesMode {
  return formFilesMode({ LOOMWORK_FORM_FILES: env.LOOMWORK_FORM_FILES, LOOMWORK_DEMO_FILES: env.LOOMWORK_DEMO_FILES, LOOMWORK_DEMO: env.LOOMWORK_DEMO });
}

export async function getForm(key: string): Promise<FormPayload | null> {
  const form = await forms().getOrNull(key);
  return form ? toFormPayload(form, { files: formFiles() }) : null;
}

let loader: Loader | undefined;

export function loomwork(): Loader {
  if (!loader) {
    const s = settings();
    loader = createLoader({ apiUrl: s.apiUrl, readToken: s.readToken, previewToken: s.previewToken || undefined, siteUrl: s.siteUrl || undefined });
  }
  return loader;
}

/** The site's theme for the page (spec 060); none, or the API unreachable → the stylesheet's own look. */
export async function siteTheme(preview: boolean): Promise<ThemeHead> {
  try {
    const site = (await loomwork().site(preview)) as { theme?: unknown };
    return themeHead(site.theme, { development: import.meta.env.DEV });
  } catch {
    return NO_THEME;
  }
}

export async function hasPreviewCookie(cookie: string | undefined): Promise<boolean> {
  const s = settings();
  if (!s.previewToken || !s.previewSecret) return false;
  return verifyPreviewToken(cookie, s.previewSecret);
}

export { PREVIEW_COOKIE };

/** An /api/commerce/* route (spec 057): the CMS commerce API with the server-held read key. */
export function commerce(route: CommerceRoute, request: Request, origin: string, connection?: string | null): Promise<Response> {
  return commerceRoute(route, request, {
    api: (forward) => loomwork().commerce(forward),
    siteUrl: settings().siteUrl || origin,
    demo: siteConfig().demo,
    connection,
    env: {
      LOOMWORK_TRUSTED_PROXY_HOPS: (env as { LOOMWORK_TRUSTED_PROXY_HOPS?: string }).LOOMWORK_TRUSTED_PROXY_HOPS,
      LOOMWORK_TRUST_CF_CONNECTING_IP: (env as { LOOMWORK_TRUST_CF_CONNECTING_IP?: string }).LOOMWORK_TRUST_CF_CONNECTING_IP,
    },
  });
}
