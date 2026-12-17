/** Hide token values in URLs before they are logged. */
export function redactUrl(url: string): string {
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
