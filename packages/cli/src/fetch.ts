/** Read the content model from a Loomwork API. */
import { normalizeModel, type ContentModel } from './model.js';

export interface FetchModelOptions {
  apiUrl: string;
  token: string;
  /** Forms to include, by key (there is no public form listing; forms must be published). */
  forms?: string[];
  fetch?: typeof fetch;
}

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

export async function fetchModel(options: FetchModelOptions): Promise<ContentModel> {
  const doFetch = options.fetch ?? globalThis.fetch.bind(globalThis);
  const base = options.apiUrl.replace(/\/+$/, '');
  const get = async (path: string): Promise<unknown> => {
    const url = `${base}/v2${path}`;
    let res: Response;
    try {
      // The key goes in the Authorization header, never in the URL
      res = await doFetch(url, { headers: { Authorization: `Bearer ${options.token}`, Accept: 'application/json' } });
    } catch (e) {
      throw new ApiError(0, `Could not reach ${url}: ${(e as Error).message}`);
    }
    if (!res.ok) {
      const body = (await res.json().catch(() => ({}))) as { message?: string };
      throw new ApiError(res.status, `GET ${url} failed (${res.status})${body.message ? `: ${body.message}` : ''}`);
    }
    return ((await res.json()) as { data?: unknown }).data;
  };
  const [pageTypes, collections] = await Promise.all([get('/admin/page-types/'), get('/admin/collections/')]);
  const forms = [];
  for (const key of [...new Set(options.forms ?? [])].sort()) {
    try {
      forms.push(await get(`/forms/${encodeURIComponent(key)}/`));
    } catch (e) {
      if (e instanceof ApiError && e.status === 404) {
        throw new ApiError(404, `Form "${key}" was not found: check the key and that the form is published`);
      }
      throw e;
    }
  }
  return normalizeModel({ page_types: pageTypes ?? [], collections: collections ?? [], forms });
}
