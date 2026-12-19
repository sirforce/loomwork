/** A preview link's token is its credential (spec 051): `/preview/<token>/…` is logged as `/preview/[redacted]/…`. */
const PREVIEW_TOKEN = /^(\/preview\/)[^/?#]+/;

/**
 * A save-and-continue resume token is the respondent's credential to their saved answers (and, when a reviewer
 * has sent a response back, to that response): `/v2/forms/<key>/drafts/<token>/` is logged without it.
 */
const DRAFT_TOKEN = /^(\/v2\/forms\/[^/?#]+\/drafts\/)[^/?#]+/;

/** Whether a path carries a credential in it, so that nothing may record it as it is */
export function hasPathToken(path: string): boolean {
  return PREVIEW_TOKEN.test(path) || DRAFT_TOKEN.test(path);
}

/** Hide token values in URLs before they are logged. */
export function redactUrl(input: string): string {
  const url = input.replace(PREVIEW_TOKEN, '$1[redacted]').replace(DRAFT_TOKEN, '$1[redacted]');
  const q = url.indexOf('?');
  if (q === -1) return url;
  const params = new URLSearchParams(url.slice(q + 1));
  if (!params.has('auth_token')) return url;
  params.set('auth_token', '[redacted]');
  return `${url.slice(0, q)}?${params.toString()}`;
}

/** Fastify request serializer: the default fields, with tokens redacted. */
export function requestSerializer(req: {
  method: string;
  url: string;
  hostname?: string;
  ip?: string;
  socket?: { remotePort?: number };
}) {
  return {
    method: req.method,
    url: redactUrl(req.url),
    hostname: req.hostname,
    remoteAddress: req.ip,
    remotePort: req.socket?.remotePort,
  };
}
