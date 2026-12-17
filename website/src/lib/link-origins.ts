/**
 * `LOOMWORK_LINK_ORIGINS` ("coffee.loomwork.link=http://localhost:4509,…"): links to those hosts go to the given
 * origin instead. The local showcase sets it so the demo links work before the demos are deployed; unset, nothing
 * changes.
 */
export function parseLinkOrigins(value: string | undefined | null): Map<string, string> {
  const map = new Map<string, string>();
  for (const part of String(value ?? '').split(',')) {
    const [host, origin] = part.split('=').map((s) => s?.trim() ?? '');
    if (host && origin && /^https?:\/\/[^\s/]+$/i.test(origin)) map.set(host.toLowerCase(), origin);
  }
  return map;
}

export function rewriteOrigin(url: string, origins: Map<string, string>): string {
  if (!origins.size || !/^https?:\/\//i.test(url)) return url;
  try {
    const u = new URL(url);
    const origin = origins.get(u.host.toLowerCase());
    return origin ? `${origin}${u.pathname}${u.search}${u.hash}` : url;
  } catch {
    return url;
  }
}
