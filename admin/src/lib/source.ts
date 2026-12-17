/**
 * Where users of this Admin UI can get its source code.
 *
 * Loomwork's server is AGPL-3.0. Section 13 requires anyone who runs a modified
 * version for others over a network to offer those users the modified source.
 * Set NEXT_PUBLIC_LOOMWORK_SOURCE_URL (compiled in at build time) to your
 * version's repository; unmodified installs link to the upstream project.
 */
export const DEFAULT_SOURCE_URL = 'https://github.com/sirforce/loomwork';

export function sourceUrl(): string {
  const configured = process.env.NEXT_PUBLIC_LOOMWORK_SOURCE_URL?.trim();
  if (configured && /^https?:\/\//i.test(configured)) return configured;
  return DEFAULT_SOURCE_URL;
}
