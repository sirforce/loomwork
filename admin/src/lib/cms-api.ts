/**
 * CMS API Client
 *
 * This client communicates with the CMS API through a proxy endpoint.
 * The proxy handles authentication using the active environment's API key.
 */

import type { ResolvedSeo, SeoFields } from './seo';
import { proxyFetch } from '@/lib/proxy-fetch';

export interface ListParams {
  page?: number;
  page_size?: number;
  preview?: number;
  locale?: string;
  levels?: number;
  order?: string;
}

export interface PaginatedResponse<T> {
  data: T[];
  meta: {
    count: number;
    previous_page: number | null;
    next_page: number | null;
  };
}

// Page types
export interface Page {
  slug: string;
  name: string;
  page_type: string | null;
  updated: string;
  published: string | null;
  fields: Record<string, unknown>;
  status?: 'draft' | 'published';
  /** Editor reads only: published, with a newer draft that is not live yet */
  has_unpublished_changes?: boolean;
  /** Resolved SEO block and raw values (spec 039) */
  seo?: ResolvedSeo;
  seo_fields?: SeoFields | null;
}

export interface PageType {
  id: string;
  slug: string;
  name: string;
  fields: FieldDefinition[];
  /** Components that component and component_picker fields use, keyed by name */
  components?: Record<string, ComponentSchema>;
}

export interface ComponentSchema {
  name?: string;
  fields: FieldDefinition[];
}

// Post types
export interface Post {
  slug: string;
  title: string;
  body: string;
  summary: string;
  seo_title: string;
  meta_description: string;
  status: 'draft' | 'published';
  /** Editor reads only: published, with a newer draft that is not live yet */
  has_unpublished_changes?: boolean;
  created: string;
  updated: string;
  published: string | null;
  featured_image: string | null;
  featured_image_alt: string;
  url: string;
  author: Author | null;
  categories: Category[];
  tags: Tag[];
  /** Resolved SEO block and raw values (spec 039) */
  seo?: ResolvedSeo;
  seo_fields?: SeoFields | null;
}

export interface Author {
  slug: string;
  first_name: string;
  last_name: string;
  email: string;
  bio: string;
  title: string;
  linkedin_url: string;
  facebook_url: string;
  pinterest_url: string;
  instagram_url: string;
  twitter_handle: string;
  profile_image: string;
}

export interface Category {
  name: string;
  slug: string;
}

export interface Tag {
  name: string;
  slug: string;
}

// Collection types
export interface Collection {
  key: string;
  name: string;
  item_count: number;
  fields: FieldDefinition[];
}

export interface CollectionItem {
  meta: {
    id: number;
    /** Editor reads (preview) only */
    status?: 'draft' | 'published';
    /** Editor reads only: published, with a newer draft that is not live yet */
    has_unpublished_changes?: boolean;
    /** Resolved SEO block and raw values (spec 039) */
    seo?: ResolvedSeo;
    seo_fields?: SeoFields | null;
  };
  [key: string]: unknown;
}

// Field types
export interface FieldDefinition {
  name: string;
  key: string;
  type: FieldType;
  required?: boolean;
  description?: string;
  placeholder?: string;
  maxLength?: number;
  options?: Array<{ label: string; value: string } | string>; // strings or label/value pairs
  allowedTypes?: string[]; // For media fields
  reference?: string; // For reference fields
  multiple?: boolean; // Media and reference fields that hold a list (a gallery)
  component?: string; // For component fields: the component's name in the schema's components
  components?: string[]; // For component picker
  fields?: FieldDefinition[]; // Sub-fields of a repeater (each item) or inline component
  format?: 'money' | (string & {}); // Display hint: "money" = integer minor units (spec 057)
  currency?: string; // ISO 4217 default for money fields without a sibling currency
}

export type FieldType =
  | 'short_text'
  | 'long_text'
  | 'wysiwyg'
  | 'number'
  | 'date'
  | 'dropdown'
  | 'boolean'
  | 'media'
  | 'reference'
  | 'component'
  | 'component_picker'
  | 'repeater';

// API Error
export class CMSApiError extends Error {
  constructor(
    public status: number,
    public data: { error?: string; detail?: string; message?: string; code?: string }
  ) {
    // The proxy answers { error }, the CMS API { code, message }
    super(data.error || data.detail || data.message || `API Error: ${status}`);
    this.name = 'CMSApiError';
  }
}

// Create Page Input
export interface CreatePageInput {
  page_type?: string | null;
  slug: string;
  status?: 'draft' | 'published';
  fields: Record<string, unknown>;
  locale?: string;
}

export interface UpdatePageInput {
  status?: 'draft' | 'published';
  fields?: Record<string, unknown>;
  seo?: SeoFields;
}

// Create Post Input: the API's POST /v2/posts/ body (author, categories and tags are slugs)
export interface CreatePostInput {
  slug: string;
  title: string;
  body?: string;
  summary?: string;
  status?: 'draft' | 'published';
  /** Author slug (or email); required by the API */
  author: string;
  categories?: string[];
  tags?: string[];
  featured_image?: string;
  featured_image_alt?: string;
}

export interface UpdatePostInput {
  title?: string;
  body?: string;
  summary?: string;
  status?: 'draft' | 'published';
  author?: string;
  categories?: string[];
  tags?: string[];
  featured_image?: string;
  featured_image_alt?: string;
  seo?: SeoFields;
}

// Create Collection Item Input
export interface CreateCollectionItemInput {
  fields: Record<string, unknown>;
  locale?: string;
}

export interface UpdateCollectionItemInput {
  fields?: Record<string, unknown>;
  seo?: SeoFields;
  status?: 'draft' | 'published';
}

class CMSApiClient {
  private baseUrl: string;

  constructor() {
    this.baseUrl = '/api/cms';
  }

  private async request<T>(
    path: string,
    options: RequestInit = {}
  ): Promise<T> {
    const response = await proxyFetch(`${this.baseUrl}${path}`, {
      ...options,
      headers: {
        'Content-Type': 'application/json',
        ...options.headers,
      },
    });

    if (!response.ok) {
      const data = await response.json().catch(() => ({}));
      throw new CMSApiError(response.status, data);
    }

    // Handle 204 No Content
    if (response.status === 204) {
      return undefined as T;
    }

    return response.json();
  }

  // ==================== Pages ====================

  async listPages(
    pageType?: string,
    params?: ListParams
  ): Promise<PaginatedResponse<Page>> {
    const query = new URLSearchParams();
    if (params) {
      Object.entries(params).forEach(([key, value]) => {
        if (value !== undefined) {
          query.set(key, String(value));
        }
      });
    }
    if (!pageType) return this.listAllPages(params);
    return this.request<PaginatedResponse<Page>>(
      `/pages/${pageType}/?${query.toString()}`
    );
  }

  /**
   * The API has no all-types listing (`*` means pages without a type), so
   * fetch single pages plus every page type, merge newest first, and paginate
   * here. Fine at admin scale: each source is read up to 100 pages.
   */
  private async listAllPages(params?: ListParams): Promise<PaginatedResponse<Page>> {
    const page = params?.page ?? 1;
    const pageSize = params?.page_size ?? 20;
    const sourceParams: ListParams = { ...params, page: 1, page_size: 100 };

    const types = await this.listPageTypes();
    const lists = await Promise.all(
      ['*', ...types.map((t) => t.slug)].map((type) => this.listPages(type, sourceParams))
    );
    const all = lists
      .flatMap((list) => list.data)
      .sort((a, b) => Date.parse(b.updated) - Date.parse(a.updated));

    const start = (page - 1) * pageSize;
    return {
      data: all.slice(start, start + pageSize),
      meta: {
        count: all.length,
        previous_page: page > 1 ? page - 1 : null,
        next_page: start + pageSize < all.length ? page + 1 : null,
      },
    };
  }

  /** The editor's view of a page: the latest version, draft or not (preview uses the write key). */
  async getPage(pageType: string, slug: string): Promise<Page> {
    const path =
      pageType === '*' ? `/pages/*/${slug}/` : `/pages/${pageType}/${slug}/`;
    const response = await this.request<{ data: Page }>(`${path}?preview=1`);
    return response.data;
  }

  async createPage(data: CreatePageInput): Promise<void> {
    return this.request<void>('/pages/', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  async updatePage(
    pageType: string,
    slug: string,
    data: UpdatePageInput
  ): Promise<void> {
    const path =
      pageType === '*' ? `/pages/*/${slug}/` : `/pages/${pageType}/${slug}/`;
    return this.request<void>(path, {
      method: 'PATCH',
      body: JSON.stringify(data),
    });
  }

  async deletePage(pageType: string, slug: string): Promise<void> {
    const path =
      pageType === '*' ? `/pages/*/${slug}/` : `/pages/${pageType}/${slug}/`;
    return this.request<void>(path, {
      method: 'DELETE',
    });
  }

  async listPageTypes(): Promise<PageType[]> {
    // Page type schemas live on the CMS API's admin routes; fields are nested under `schema`
    const response = await this.request<{
      data: Array<
        Omit<PageType, 'fields' | 'components'> & {
          schema?: { fields?: FieldDefinition[]; components?: Record<string, ComponentSchema> };
        }
      >;
    }>('/admin/page-types/');
    return response.data.map(({ schema, ...pageType }) => ({
      ...pageType,
      fields: schema?.fields ?? [],
      components: schema?.components ?? {},
    }));
  }

  // ==================== Posts ====================

  async listPosts(params?: ListParams & {
    author_slug?: string;
    category_slug?: string;
    tag_slug?: string;
  }): Promise<PaginatedResponse<Post>> {
    const query = new URLSearchParams();
    if (params) {
      Object.entries(params).forEach(([key, value]) => {
        if (value !== undefined) {
          query.set(key, String(value));
        }
      });
    }
    return this.request<PaginatedResponse<Post>>(`/posts/?${query.toString()}`);
  }

  /** The editor's view of a post: drafts and scheduled posts too (preview uses the write key). */
  async getPost(slug: string): Promise<Post> {
    const response = await this.request<{ data: Post }>(`/posts/${slug}/?preview=1`);
    return response.data;
  }

  async createPost(data: CreatePostInput): Promise<void> {
    return this.request<void>('/posts/', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  async updatePost(slug: string, data: UpdatePostInput): Promise<void> {
    return this.request<void>(`/posts/${slug}/`, {
      method: 'PATCH',
      body: JSON.stringify(data),
    });
  }

  async deletePost(slug: string): Promise<void> {
    return this.request<void>(`/posts/${slug}/`, {
      method: 'DELETE',
    });
  }

  // ==================== Authors ====================

  async listAuthors(): Promise<Author[]> {
    const response = await this.request<{ data: Author[] }>('/authors/');
    return response.data;
  }

  // ==================== Categories ====================

  async listCategories(): Promise<Category[]> {
    const response = await this.request<{ data: Category[] }>('/categories/');
    return response.data;
  }

  // ==================== Tags ====================

  async listTags(): Promise<Tag[]> {
    const response = await this.request<{ data: Tag[] }>('/tags/');
    return response.data;
  }

  // ==================== Collections ====================

  async listCollections(): Promise<Collection[]> {
    // Collection schemas live on the CMS API's admin routes, which accept the
    // environment API key the proxy adds. Fields are nested under `schema`.
    const response = await this.request<{
      data: Array<Omit<Collection, 'fields'> & { schema?: { fields?: FieldDefinition[] } }>;
    }>('/admin/collections/');
    return response.data.map(({ schema, ...collection }) => ({
      ...collection,
      fields: schema?.fields ?? [],
    }));
  }

  async getCollection(key: string): Promise<Collection> {
    // The API looks collections up by internal id, so resolve the key here
    const collection = (await this.listCollections()).find((c) => c.key === key);
    if (!collection) {
      throw new CMSApiError(404, { error: `Collection "${key}" not found` });
    }
    return collection;
  }

  async listCollectionItems(
    collectionKey: string,
    params?: ListParams
  ): Promise<PaginatedResponse<CollectionItem>> {
    const query = new URLSearchParams();
    if (params) {
      Object.entries(params).forEach(([key, value]) => {
        if (value !== undefined) {
          query.set(key, String(value));
        }
      });
    }
    // The API keys the item list by collection: { data: { [key]: items } }
    const response = await this.request<{
      meta: PaginatedResponse<CollectionItem>['meta'];
      data: Record<string, CollectionItem[]>;
    }>(`/content/${collectionKey}/?${query.toString()}`);
    return { meta: response.meta, data: response.data?.[collectionKey] ?? [] };
  }

  async getCollectionItem(
    collectionKey: string,
    itemId: number
  ): Promise<CollectionItem> {
    // The CMS API has no single-item read route, so page through the list. The editor's view: drafts too,
    // and the newest version of each item (preview uses the write key).
    for (let page: number | null = 1; page; ) {
      const res = await this.listCollectionItems(collectionKey, { page, page_size: 100, preview: 1 });
      const item = res.data.find((i) => i.meta.id === itemId);
      if (item) return item;
      page = res.meta.next_page;
    }
    throw new CMSApiError(404, { error: `Item ${itemId} not found in "${collectionKey}"` });
  }

  async createCollectionItem(
    collectionKey: string,
    data: CreateCollectionItemInput
  ): Promise<void> {
    return this.request<void>(`/content/${collectionKey}/`, {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  async updateCollectionItem(
    collectionKey: string,
    itemId: number,
    data: UpdateCollectionItemInput
  ): Promise<void> {
    return this.request<void>(`/content/${collectionKey}/${itemId}/`, {
      method: 'PATCH',
      body: JSON.stringify(data),
    });
  }

  async deleteCollectionItem(
    collectionKey: string,
    itemId: number
  ): Promise<void> {
    return this.request<void>(`/content/${collectionKey}/${itemId}/`, {
      method: 'DELETE',
    });
  }
}

export const cmsApi = new CMSApiClient();
