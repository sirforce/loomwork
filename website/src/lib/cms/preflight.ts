/**
 * Build-time check (an Astro integration runs it at `astro:build:start`): when LOOMWORK_API_URL is set, the build
 * fails loudly unless the CMS answers with the site's home page. Without LOOMWORK_API_URL (CI, a Docker build with no
 * network) it is skipped with a warning: pages render on request, so the server checks again at run time.
 */
export interface PreflightResult {
  ok: boolean;
  skipped: boolean;
  message: string;
}

export async function preflight(o: { apiUrl: string; token: string; fetch?: typeof fetch; timeoutMs?: number }): Promise<PreflightResult> {
  if (!o.apiUrl) return { ok: true, skipped: true, message: 'LOOMWORK_API_URL is not set: skipping the CMS check. Pages render on request.' };
  const url = `${o.apiUrl.replace(/\/+$/, '')}/v2/pages/home/home/`;
  const doFetch = o.fetch ?? fetch;
  try {
    const res = await doFetch(url, { headers: { Authorization: `Bearer ${o.token}` }, signal: AbortSignal.timeout(o.timeoutMs ?? 15_000) });
    if (!res.ok) return { ok: false, skipped: false, message: `The CMS answered ${res.status} for the home page (${url}). Check LOOMWORK_READ_TOKEN and that the loomwork-site content is loaded.` };
    return { ok: true, skipped: false, message: `CMS reachable at ${o.apiUrl}` };
  } catch (e) {
    return { ok: false, skipped: false, message: `The CMS at ${o.apiUrl} is unreachable: ${e instanceof Error ? e.message : String(e)}` };
  }
}
