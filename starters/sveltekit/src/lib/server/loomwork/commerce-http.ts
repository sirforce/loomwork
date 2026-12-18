/**
 * The site's /api/commerce/* routes (spec 057), framework-light so they can be tested with plain Requests: read a
 * small JSON body, call the shared handler with the commerce API (server-held read key), answer uncached.
 */
import {
  commerceForwardHeaders,
  handleCheckout,
  handleOrderStatus,
  handlePaypalCapture,
  handleQuote,
  type CommerceApi,
  type HandlerResult,
} from '../../loomwork/commerce';

/** Largest commerce request body accepted (a cart of 50 lines is well under this). */
export const COMMERCE_BODY_LIMIT = 20_000;

/** The JSON body of a commerce request, or null when it is missing, too large or not JSON. */
export async function readCommerceBody(request: Request): Promise<unknown> {
  if (Number(request.headers.get('content-length') ?? 0) > COMMERCE_BODY_LIMIT) return null;
  const raw = await request.text().catch(() => '');
  if (!raw || raw.length > COMMERCE_BODY_LIMIT) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

/** A handler result as a JSON response, never cached. */
export const commerceResponse = (r: HandlerResult) =>
  new Response(JSON.stringify(r.body), { status: r.status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });

/** The visitor's address and user agent, for the API's rate limits (platform connection IP when provided). */
export const forwardFrom = (
  request: Request,
  opts: { connection?: string | null; env?: import('../../loomwork/visitor-ip').VisitorIpEnv } = {}
) =>
  commerceForwardHeaders((name) => request.headers.get(name), {
    connection: opts.connection,
    env: opts.env,
  });

export type CommerceRoute = 'quote' | 'checkout' | 'paypal-capture' | 'order-status';

/**
 * Run one route. `api` makes the commerce API with the given forwarded headers; `siteUrl` is where checkout
 * returns to; with `demo`, checkout is refused unless the CMS is in provider test mode.
 */
export async function commerceRoute(
  route: CommerceRoute,
  request: Request,
  o: {
    api: (forward: Record<string, string>) => CommerceApi;
    siteUrl: string;
    demo: boolean;
    connection?: string | null;
    env?: import('../../loomwork/visitor-ip').VisitorIpEnv;
  }
): Promise<Response> {
  const api = o.api(forwardFrom(request, { connection: o.connection, env: o.env }));
  switch (route) {
    case 'quote':
      return commerceResponse(await handleQuote(api, await readCommerceBody(request)));
    case 'checkout':
      return commerceResponse(await handleCheckout(api, await readCommerceBody(request), { siteUrl: o.siteUrl, demo: o.demo }));
    case 'paypal-capture':
      return commerceResponse(await handlePaypalCapture(api, await readCommerceBody(request)));
    case 'order-status': {
      const q = new URL(request.url).searchParams;
      return commerceResponse(await handleOrderStatus(api, q.get('order'), q.get('token')));
    }
  }
}
