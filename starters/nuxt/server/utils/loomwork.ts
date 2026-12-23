/**
 * The Loomwork loader for this server, configured from the environment.
 * Server only: auto-imported into server routes and middleware, never into the app.
 */
import type { H3Event } from 'h3';
import { createClient } from '@loomwork-cms/client';
import { commerceForwardHeaders, type CommerceApi, type HandlerResult } from '../../shared/loomwork/commerce';
import { fallbackContactForm, formFilesMode, toFormPayload, type FormFilesMode, type FormPayload } from '../../shared/loomwork/forms';
import { createLoader, type Loader } from '../../shared/loomwork/loader';
import { publicSiteConfig, resolvePage, type PublicSiteConfig } from '../../shared/loomwork/site';
import { PREVIEW_COOKIE, verifyPreviewToken } from '../../shared/loomwork/security';

export interface LoomworkSettings {
  apiUrl: string;
  readToken: string;
  previewToken: string;
  previewSecret: string;
  webhookSecret: string;
  siteUrl: string;
}

/** LOOMWORK_* and SITE_URL win; NUXT_LOOMWORK_* (runtimeConfig) also work. */
/** Refuse placeholder secrets such as `change-me` so a copied .env.example cannot open preview or webhooks. */
function secretOrEmpty(value: string | undefined): string {
  const v = (value ?? '').trim();
  if (!v) return '';
  if (/change.?me/i.test(v) || v === 'secret' || v === 'changeme') return '';
  return v;
}

export function loomworkSettings(): LoomworkSettings {
  const rc = useRuntimeConfig().loomwork as Partial<LoomworkSettings>;
  const env = process.env;
  return {
    // Server-to-server calls use the private address when one is set
    apiUrl: env.LOOMWORK_API_INTERNAL_URL || env.LOOMWORK_API_URL || rc.apiUrl || '',
    readToken: env.LOOMWORK_READ_TOKEN || rc.readToken || '',
    previewToken: env.LOOMWORK_PREVIEW_TOKEN || rc.previewToken || '',
    previewSecret: secretOrEmpty(env.LOOMWORK_PREVIEW_SECRET || rc.previewSecret),
    webhookSecret: secretOrEmpty(env.LOOMWORK_WEBHOOK_SECRET || rc.webhookSecret),
    siteUrl: env.SITE_URL || rc.siteUrl || '',
  };
}

let loader: Loader | undefined;

export function useLoomwork(): Loader {
  if (!loader) {
    const s = loomworkSettings();
    loader = createLoader({
      apiUrl: s.apiUrl,
      readToken: s.readToken,
      previewToken: s.previewToken || undefined,
      siteUrl: s.siteUrl || undefined,
    });
  }
  return loader;
}

/** Whether this request carries a valid preview cookie (and preview is configured). */
export async function isPreview(event: H3Event): Promise<boolean> {
  const s = loomworkSettings();
  if (!s.previewToken || !s.previewSecret) return false;
  return verifyPreviewToken(getCookie(event, PREVIEW_COOKIE), s.previewSecret);
}

/** Demo mode, Turnstile site key and analytics providers: public values only (spec 052). */
export function siteConfig(): PublicSiteConfig {
  return publicSiteConfig(process.env);
}

let formsClient: ReturnType<typeof createClient>['forms'] | undefined;

/** The CMS forms API with the server-held read key. Never import this into the app. */
export function useForms() {
  if (!formsClient) {
    const s = loomworkSettings();
    formsClient = createClient({ baseUrl: s.apiUrl, token: s.readToken }).forms;
  }
  return formsClient;
}

/**
 * What file fields do on this site (spec 081): LOOMWORK_FORM_FILES = upload | demo | off. LOOMWORK_DEMO_FILES=true
 * still means demo; unset, a demo site (LOOMWORK_DEMO=true) is off and any other site uploads.
 */
export function formFiles(): FormFilesMode {
  return formFilesMode({ LOOMWORK_FORM_FILES: process.env.LOOMWORK_FORM_FILES, LOOMWORK_DEMO_FILES: process.env.LOOMWORK_DEMO_FILES, LOOMWORK_DEMO: process.env.LOOMWORK_DEMO });
}

/**
 * The request body as a stream that can be given up. (h3's own `getRequestWebStream` keeps feeding a stream after it
 * was cancelled, which fails the request; the form routes cancel when a body passes its cap.) After a cancel nothing
 * more is kept: Node discards what the client still sends once the response has gone out.
 */
export function requestBody(event: H3Event): ReadableStream<Uint8Array> {
  const req = event.node.req;
  let open = true;
  return new ReadableStream<Uint8Array>({
    start(controller) {
      req.on('data', (chunk: Buffer) => {
        if (open) controller.enqueue(new Uint8Array(chunk.buffer, chunk.byteOffset, chunk.byteLength));
      });
      req.on('end', () => {
        if (open) controller.close();
        open = false;
      });
      req.on('error', (e) => {
        if (open) controller.error(e);
        open = false;
      });
    },
    cancel() {
      open = false;
    },
  });
}

/** A published form, or null when there is none (the contact page then uses the built-in form). */
export async function getForm(key: string): Promise<FormPayload | null> {
  const form = await useForms().getOrNull(key);
  return form ? toFormPayload(form, { files: formFiles() }) : null;
}

/**
 * A form as the page at `path` shows it (with the built-in contact form and its topics), for a submit without
 * JavaScript; else the published form, or the built-in contact form.
 */
export async function formOnPage(key: string, path: string): Promise<FormPayload | null> {
  const page = await resolvePage(path, { load: (p) => useLoomwork().load(p, {}), getForm, config: siteConfig(), siteUrl: loomworkSettings().siteUrl || undefined }).catch(() => null);
  return page?.forms[key] ?? (await getForm(key).catch(() => null)) ?? (key === 'contact' ? fallbackContactForm() : null);
}

// =============================================================================
// Commerce (spec 057): the site's /api/commerce/* routes
// =============================================================================

/** Largest commerce request body accepted (a cart of 50 lines is well under this). */
export const COMMERCE_BODY_LIMIT = 20_000;

/** The JSON body of a commerce request, or null when it is missing, too large or not JSON. */
export async function readCommerceBody(event: H3Event): Promise<unknown> {
  if (Number(getRequestHeader(event, 'content-length') ?? 0) > COMMERCE_BODY_LIMIT) return null;
  const raw = await readRawBody(event, 'utf8').catch(() => undefined);
  if (!raw || raw.length > COMMERCE_BODY_LIMIT) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

/** The commerce API with the server-held read key, forwarding the visitor's address and user agent. */
export function commerceFor(event: H3Event): CommerceApi {
  const connection = getRequestIP(event, { xForwardedFor: false }) ?? getRequestIP(event) ?? null;
  return useLoomwork().commerce(
    commerceForwardHeaders((name) => getRequestHeader(event, name), {
      connection,
      env: {
        LOOMWORK_TRUSTED_PROXY_HOPS: process.env.LOOMWORK_TRUSTED_PROXY_HOPS,
        LOOMWORK_TRUST_CF_CONNECTING_IP: process.env.LOOMWORK_TRUST_CF_CONNECTING_IP,
      },
    })
  );
}

/** The URL checkout returns to: SITE_URL, or this request's origin when it isn't set. */
export function commerceSiteUrl(event: H3Event): string {
  return loomworkSettings().siteUrl || getRequestURL(event).origin;
}

/** Send a handler result: its status, never cached. */
export function sendCommerce(event: H3Event, r: HandlerResult) {
  setResponseStatus(event, r.status);
  setResponseHeader(event, 'cache-control', 'no-store');
  return r.body;
}
