import { VISITOR_CLAIMS_HEADER } from './visitor.js';
import type {
  Author,
  CollectionSchema,
  ComponentSchema,
  Media,
  PageTypeSchema,
  CollectionItem,
  FormAnswersSubmission,
  FormReceipt,
  FormSubmission,
  FormUpload,
  FormUploadOptions,
  PublicForm,
  ListOptions,
  Page,
  Paginated,
  Post,
  PostListOptions,
  ReadOptions,
  Redirect,
  SiteSettings,
  Term,
  CartLine,
  CheckoutRequest,
  CheckoutSession,
  OrderStatusResult,
  Product,
  ProductDetail,
  DocPage,
  DocTree,
  DocWorkspace,
  Quote,
  VisitorOptions,
} from './types.js';

export interface ClientOptions {
  /** The CMS API's base URL, e.g. https://cms.example.com */
  baseUrl: string;
  /** A read token (or a write token, for preview). */
  token: string;
  /** Default locale for every request. */
  locale?: string;
  /** Return draft content by default (preview builds). */
  preview?: boolean;
  /** Custom fetch (tests, edge runtimes, caching wrappers). */
  fetch?: typeof fetch;
  /** Extra RequestInit passed to every fetch (e.g. Next.js `{ next: { revalidate: 60 } }`). */
  requestInit?: RequestInit & Record<string, unknown>;
  /**
   * Visitor claims (see `signVisitorClaims`) sent with every request of this client, for members-only content.
   * A client that holds claims belongs to one visitor: make it per request with `withVisitor`, and never share
   * it. Its responses are fetched with `cache: 'no-store'`.
   */
  visitorClaims?: string;
}

/** An error response from the API. */
export class LoomworkError extends Error {
  constructor(
    readonly status: number,
    readonly code: string | undefined,
    message: string,
    readonly body: unknown
  ) {
    super(message);
    this.name = 'LoomworkError';
  }
}

type Query = Record<string, string | number | boolean | undefined>;

const CLAIMS_KEY = '\u0000visitor-claims';

function build(options: ClientOptions) {
  if (!options.baseUrl) throw new Error('createClient: baseUrl is required');
  if (!options.token) throw new Error('createClient: token is required');
  const base = options.baseUrl.replace(/\/+$/, '');
  const doFetch = options.fetch ?? globalThis.fetch.bind(globalThis);

  function readQuery(o: ReadOptions | undefined): Query {
    const preview = o?.preview ?? options.preview;
    const locale = o?.locale ?? options.locale;
    return {
      ...(locale !== undefined && { locale }),
      ...(preview && { preview: 1 }),
      ...(o?.levels !== undefined && { levels: o.levels }),
      // Not a query parameter: `request` sends it as a header (a token never goes in a URL)
      ...(o?.visitorClaims && { [CLAIMS_KEY]: o.visitorClaims }),
    };
  }

  function listQuery(o: ListOptions | undefined): Query {
    return {
      ...(o?.page !== undefined && { page: o.page }),
      ...(o?.pageSize !== undefined && { page_size: o.pageSize }),
      ...readQuery(o),
    };
  }

  async function request(path: string, query: Query = {}, init: RequestInit = {}): Promise<Response> {
    const url = new URL(`${base}/v2${path}`);
    let claims = options.visitorClaims;
    for (const [k, v] of Object.entries(query)) {
      if (k === CLAIMS_KEY) claims = v === undefined ? claims : String(v);
      else if (v !== undefined) url.searchParams.set(k, String(v));
    }
    // The key goes in the Authorization header, so it never appears in URLs or logs
    const headers = new Headers(options.requestInit?.headers);
    new Headers(init.headers).forEach((v, k) => headers.set(k, v));
    headers.set('Authorization', `Bearer ${options.token}`);
    // A multipart body gets its Content-Type, with the boundary, from the runtime: never one written here
    if (typeof FormData !== 'undefined' && init.body instanceof FormData) headers.delete('Content-Type');
    else if (init.body !== undefined) headers.set('Content-Type', 'application/json');
    let shared: (RequestInit & Record<string, unknown>) | undefined = options.requestInit;
    if (claims) {
      headers.set(VISITOR_CLAIMS_HEADER, claims);
      // What one visitor may read must not land in a cache that serves everyone: drop any shared caching
      // (`next: { revalidate }`, `cache: 'force-cache'`) for this request
      const { next: _next, cache: _cache, ...rest } = (options.requestInit ?? {}) as Record<string, unknown>;
      shared = { ...rest, cache: 'no-store' };
    }
    const res = await doFetch(url.toString(), { ...shared, ...init, headers });
    if (!res.ok) {
      const body: { message?: string; code?: string } = await res.json().catch(() => ({}));
      throw new LoomworkError(res.status, body.code, body.message ?? `Request failed (${res.status})`, body);
    }
    return res;
  }

  const getJson = async <T>(path: string, query?: Query): Promise<T> => (await request(path, query)).json() as Promise<T>;
  const getData = async <T>(path: string, query?: Query): Promise<T> => (await getJson<{ data: T }>(path, query)).data;
  const orNull = async <T>(p: Promise<T>): Promise<T | null> => {
    try {
      return await p;
    } catch (e) {
      if (e instanceof LoomworkError && e.status === 404) return null;
      throw e;
    }
  };
  const seg = encodeURIComponent;

  const pages = {
    /** Pages of one type; use "*" for single pages (pages without a type). */
    list: <F = Record<string, unknown>>(pageType: string, o?: ListOptions) =>
      getJson<Paginated<Page<F>>>(`/pages/${seg(pageType)}/`, listQuery(o)),
    get: <F = Record<string, unknown>>(pageType: string, slug: string, o?: ReadOptions) =>
      getData<Page<F>>(`/pages/${seg(pageType)}/${seg(slug)}/`, readQuery(o)),
    getOrNull: <F = Record<string, unknown>>(pageType: string, slug: string, o?: ReadOptions) =>
      orNull(pages.get<F>(pageType, slug, o)),
    search: (query: string, o?: ListOptions & { pageType?: string }) =>
      getJson<Paginated<Page>>('/pages/search/', { query, ...listQuery(o), ...(o?.pageType && { page_type: o.pageType }) }),
  };

  const posts = {
    list: (o?: PostListOptions) =>
      getJson<Paginated<Post>>('/posts/', {
        ...listQuery(o),
        ...(o?.author && { author_slug: o.author }),
        ...(o?.category && { category_slug: o.category }),
        ...(o?.tag && { tag_slug: o.tag }),
        ...(o?.excludeBody && { exclude_body: true }),
      }),
    get: (slug: string, o?: ReadOptions) => getData<Post>(`/posts/${seg(slug)}/`, readQuery(o)),
    getOrNull: (slug: string, o?: ReadOptions) => orNull(posts.get(slug, o)),
    search: (query: string, o?: ListOptions) => getJson<Paginated<Post>>('/posts/search/', { query, ...listQuery(o) }),
  };

  const collections = {
    /** Items of one collection. */
    list: async <F = Record<string, unknown>>(key: string, o?: ListOptions): Promise<Paginated<CollectionItem<F>>> => {
      const res = await getJson<{ meta: Paginated<unknown>['meta']; data: Record<string, CollectionItem<F>[]> }>(
        `/content/${seg(key)}/`,
        listQuery(o)
      );
      return { meta: res.meta, data: res.data?.[key] ?? [] };
    },
    /** Items of several collections in one request, keyed by collection. */
    many: (keys: string[], o?: ListOptions) =>
      getJson<{ meta: Paginated<unknown>['meta']; data: Record<string, CollectionItem[]> }>('/content/', {
        keys: keys.join(','),
        ...listQuery(o),
      }),
  };

  const taxonomy = <T>(kind: 'authors' | 'categories' | 'tags') => ({
    list: (o?: { includeRecentPosts?: boolean }) =>
      getData<T[]>(`/${kind}/`, o?.includeRecentPosts ? { include: 'recent_posts' } : {}),
    get: (slug: string, o?: { includeRecentPosts?: boolean }) =>
      getData<T>(`/${kind}/${seg(slug)}/`, o?.includeRecentPosts ? { include: 'recent_posts' } : {}),
  });

  const text = async (path: string) => (await request(path)).text();

  /** Content model: page types, collections and the component library with their schemas (a read key is enough). */
  const schema = {
    pageTypes: async () => (await getJson<{ data: PageTypeSchema[] }>('/admin/page-types/')).data,
    collections: async () => (await getJson<{ data: CollectionSchema[] }>('/admin/collections/')).data,
    /** The component library. A page type's `schema.components` already holds a copy of each one it uses */
    components: async () => (await getJson<{ data: ComponentSchema[] }>('/admin/components/')).data,
  };

  const media = {
    list: (o?: { page?: number; pageSize?: number; type?: 'image' | 'video' | 'document'; search?: string }) =>
      getJson<Paginated<Media>>('/media/', {
        ...(o?.page !== undefined && { page: o.page }),
        ...(o?.pageSize !== undefined && { page_size: o.pageSize }),
        ...(o?.type && { type: o.type }),
        ...(o?.search && { search: o.search }),
      }),
  };

  const visitorHeaders = (visitor?: VisitorOptions): Record<string, string> => ({
    // Prefer the dedicated header; keep X-Forwarded-For for older API versions.
    ...(visitor?.visitorIp && {
      'X-Loomwork-Visitor-IP': visitor.visitorIp,
      'X-Forwarded-For': visitor.visitorIp,
    }),
    ...(visitor?.visitorUserAgent && { 'X-Loomwork-Visitor-User-Agent': visitor.visitorUserAgent.slice(0, 500) }),
  });

  /** Forms (spec 052/053): published definitions, submissions (stored, spam-checked, routed) and funnel events. */
  const forms = {
    get: <D = Record<string, unknown>>(key: string) => getData<PublicForm<D>>(`/forms/${seg(key)}/`),
    getOrNull: <D = Record<string, unknown>>(key: string) => orNull(forms.get<D>(key)),
    /** Submit answers. A site server passes `visitor` so the API sees the visitor, not the server (rate limits, entries). */
    submit: async (key: string, body: FormAnswersSubmission | FormSubmission, visitor?: VisitorOptions): Promise<FormReceipt> =>
      ((await (
        await request(`/forms/${seg(key)}/submissions/`, {}, { method: 'POST', body: JSON.stringify(body), headers: visitorHeaders(visitor) })
      ).json()) as {
        data: FormReceipt;
      }).data,
    /**
     * Upload the file of one file field (spec 081); the result is that field's answer in `submit`. One file per
     * call, as multipart. A site server passes the visitor in `options` so the API's per-visitor limit counts the
     * visitor, not the server. Runs wherever `fetch`, `FormData` and `Blob` are (Node 18+, edge runtimes, browsers).
     */
    uploadFile: async (key: string, field: string, file: Blob, options?: FormUploadOptions): Promise<FormUpload> => {
      const body = new FormData();
      const own = (file as { name?: unknown }).name;
      body.append('file', file, options?.filename ?? (typeof own === 'string' && own ? own : 'file'));
      return ((await (await request(`/forms/${seg(key)}/files/`, { field }, { method: 'POST', body, headers: visitorHeaders(options) })).json()) as { data: FormUpload }).data;
    },
    event: async (key: string, type: 'view' | 'start'): Promise<void> => {
      await request(`/forms/${seg(key)}/events/`, {}, { method: 'POST', body: JSON.stringify({ type }) });
    },
  };

  const post = async <T>(path: string, body: unknown, visitor?: VisitorOptions): Promise<T> =>
    ((await (
      await request(path, {}, {
        method: 'POST',
        body: JSON.stringify(body),
        headers: visitorHeaders(visitor),
      })
    ).json()) as { data: T }).data;

  /** Commerce (spec 057): catalog, quotes, hosted checkout and order status. Money is integer minor units. */
  const commerce = {
    products: (o?: { category?: string; page?: number; pageSize?: number; locale?: string }) =>
      getJson<Paginated<Product>>('/commerce/products/', {
        ...(o?.category && { category: o.category }),
        ...(o?.page !== undefined && { page: o.page }),
        ...(o?.pageSize !== undefined && { page_size: o.pageSize }),
        ...(o?.locale && { locale: o.locale }),
      }),
    product: (slug: string, o?: { locale?: string }) => getData<ProductDetail>(`/commerce/products/${seg(slug)}/`, o?.locale ? { locale: o.locale } : {}),
    productOrNull: (slug: string, o?: { locale?: string }) => orNull(commerce.product(slug, o)),
    /** Re-price a cart from the published catalog (call on every cart change). */
    quote: (lines: CartLine[], visitor?: VisitorOptions) => post<Quote>('/commerce/quote/', { lines }, visitor),
    /** Start a checkout; 409 QUOTE_CHANGED (details.problems), 422 PROVIDER_NOT_ENABLED, 502 PROVIDER_ERROR. */
    checkout: (body: CheckoutRequest, visitor?: VisitorOptions) => post<CheckoutSession>('/commerce/checkout/', body, visitor),
    /** PayPal: capture after the buttons' onApprove. */
    capturePayPal: (orderId: string, token: string, visitor?: VisitorOptions) =>
      post<OrderStatusResult>('/commerce/checkout/paypal/capture/', { order_id: orderId, token }, visitor),
    orderStatus: (orderId: string, token: string) => getData<OrderStatusResult>(`/commerce/orders/${seg(orderId)}/status/`, { token }),
  };

  /**
   * Versioned documentation (spec 075). `version` is a label or `latest`; a page is asked for by its path
   * (`guides/install/linux`, or its segments).
   */
  const docPath = (path: string | string[]) => (Array.isArray(path) ? path : path.split('/')).filter(Boolean).map(seg).join('/');
  const docQuery = (o?: Omit<ReadOptions, 'levels'>) => readQuery(o);
  const docs = {
    workspaces: (o?: Pick<ReadOptions, 'preview'>) => getData<DocWorkspace[]>('/docs/', docQuery(o)),
    workspace: (workspace: string, o?: Pick<ReadOptions, 'preview'>) => getData<DocWorkspace>(`/docs/${seg(workspace)}/`, docQuery(o)),
    /** The tree of a version's pages, in order */
    tree: (workspace: string, version = 'latest', o?: Omit<ReadOptions, 'levels'>) => getData<DocTree>(`/docs/${seg(workspace)}/${seg(version)}/`, docQuery(o)),
    page: (workspace: string, version: string, path: string | string[], o?: Omit<ReadOptions, 'levels'>) =>
      getData<DocPage>(`/docs/${seg(workspace)}/${seg(version)}/${docPath(path)}/`, docQuery(o)),
    pageOrNull: (workspace: string, version: string, path: string | string[], o?: Omit<ReadOptions, 'levels'>) => orNull(docs.page(workspace, version, path, o)),
  };

  const seo = {
    /** Site settings. Banners are those active now; in preview (write key) every banner (spec 061). */
    site: (o?: Pick<ReadOptions, 'preview'>) =>
      getData<SiteSettings>('/seo/site/', (o?.preview ?? options.preview) ? { preview: 1 } : {}),
    robots: () => text('/seo/robots.txt'),
    llms: () => text('/seo/llms.txt'),
    llmsFull: () => text('/seo/llms-full.txt'),
    sitemap: () => text('/seo/sitemap.xml'),
    redirects: () => getData<Redirect[]>('/seo/redirects/'),
  };

  return {
    pages,
    posts,
    collections,
    authors: taxonomy<Author>('authors'),
    categories: taxonomy<Term>('categories'),
    tags: taxonomy<Term>('tags'),
    seo,
    schema,
    media,
    forms,
    commerce,
    docs,
    feeds: { rss: () => text('/feeds/rss/'), atom: () => text('/feeds/atom/') },
  };
}

export type LoomworkClient = ReturnType<typeof build> & {
  /**
   * The same client for one visitor: every request carries their claims (see `signVisitorClaims`) and skips
   * shared caches. Make one per request. `null`, `undefined` or an empty string gives a client without claims
   * (a visitor who is not signed in).
   */
  withVisitor: (visitorClaims: string | null | undefined) => LoomworkClient;
};

export function createClient(options: ClientOptions): LoomworkClient {
  const { visitorClaims: _own, ...plain } = options;
  return {
    ...build(options),
    withVisitor: (visitorClaims) => createClient(visitorClaims ? { ...plain, visitorClaims } : plain),
  };
}

