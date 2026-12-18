/**
 * Where sample photos may come from. Photos must be CC0 or public domain (fetch-media.mjs checks the licence), and
 * they must not come from photo directories run by CMS projects: Loomwork never names other CMS products, and a
 * credit line would. Those sources are stored rot13-encoded so this file doesn't spell the names out.
 */

/** rot13 for ASCII letters; everything else is left as it is. */
export function rot13(text) {
  return text.replace(/[a-z]/gi, (c) => {
    const base = c <= 'Z' ? 65 : 97;
    return String.fromCharCode(((c.charCodeAt(0) - base + 13) % 26) + base);
  });
}

/** Photo directories run by CMS projects: Openverse source ids (rot13). */
const EXCLUDED_SOURCES_ROT13 = ['jbeqcerff'];
/** Their hosts (rot13); subdomains are excluded too. */
const EXCLUDED_HOSTS_ROT13 = ['jbeqcerff.bet', 'jbeqcerff.pbz'];

export const EXCLUDED_OPENVERSE_SOURCES = EXCLUDED_SOURCES_ROT13.map(rot13);
const EXCLUDED_HOSTS = EXCLUDED_HOSTS_ROT13.map(rot13);

function hostOf(url) {
  try {
    return new URL(url).hostname.toLowerCase();
  } catch {
    return null;
  }
}

/** True when a photo entry (sources.json or credits.json) points at an excluded source. */
export function isExcludedSource(entry) {
  const provider = String(entry.provider ?? entry.source ?? '').toLowerCase();
  if (provider && EXCLUDED_OPENVERSE_SOURCES.includes(provider)) return true;
  for (const url of [entry.source_url, entry.url, entry.original_url, entry.creator_url]) {
    const host = url ? hostOf(url) : null;
    if (host && EXCLUDED_HOSTS.some((h) => host === h || host.endsWith(`.${h}`))) return true;
  }
  return false;
}

/** Throw when a photo entry points at an excluded source. */
export function assertAllowedSource(entry) {
  if (isExcludedSource(entry)) {
    throw new Error(`${entry.file ?? 'photo'}: not an allowed photo source (photo directories run by CMS projects are excluded; use Openverse CC0/PDM, Wikimedia Commons, rawpixel public domain, NASA, Smithsonian Open Access or the Library of Congress)`);
  }
}
