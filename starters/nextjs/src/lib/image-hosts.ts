/**
 * Whether next/image may optimise `src`. `origins` is the comma-separated list next.config.ts builds
 * `images.remotePatterns` from (LOOMWORK_MEDIA_ORIGINS, else LOOMWORK_API_URL). next/image throws in development,
 * and its optimiser answers 400 in production, for a host that is not in that list, so <Img> serves such an image
 * directly instead (content can point at any URL; a missing origin should not take the page down).
 */
export function imageHostAllowed(src: string, origins: string | undefined): boolean {
  if (src.startsWith('/') && !src.startsWith('//')) return true;
  let url: URL;
  try {
    url = new URL(src);
  } catch {
    return false;
  }
  return (origins ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
    .some((origin) => {
      try {
        const o = new URL(origin);
        return o.protocol === url.protocol && o.hostname === url.hostname && (!o.port || o.port === url.port);
      } catch {
        return false;
      }
    });
}
