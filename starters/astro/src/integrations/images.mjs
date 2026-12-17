// @ts-check
import { passthroughImageService } from 'astro/config';

/**
 * Image settings from the environment.
 *
 * By default Astro optimises media from LOOMWORK_MEDIA_ORIGINS (comma-separated; default: the API's origin): resized
 * WebP variants and a srcset. With LOOMWORK_IMAGES_UNOPTIMIZED=true, images are served straight from storage (plain
 * <img> with the original URL, and the passthrough image service): for setups where the server can't reach the
 * media host, such as the local showcase, where media is on the host's localhost. Read at build time.
 *
 * @param {Record<string, string | undefined>} env
 */
export function imageConfig(env) {
  const unoptimized = env.LOOMWORK_IMAGES_UNOPTIMIZED === 'true';
  const remotePatterns = (env.LOOMWORK_MEDIA_ORIGINS || env.LOOMWORK_API_URL || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
    .flatMap((origin) => {
      try {
        const u = new URL(origin);
        return [{ protocol: u.protocol.replace(':', ''), hostname: u.hostname, ...(u.port && { port: u.port }) }];
      } catch {
        return [];
      }
    });
  return {
    image: { remotePatterns, ...(unoptimized && { service: passthroughImageService() }) },
    vite: { define: { 'import.meta.env.LOOMWORK_IMAGES_UNOPTIMIZED': JSON.stringify(String(unoptimized)) } },
  };
}
