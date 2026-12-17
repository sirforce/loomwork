/**
 * Integration test types
 */

export interface TestContext {
  config: import('./config.js').IntegrationTestConfig;
  tenant: Tenant;
  environments: {
    dev: Environment;
    staging: Environment;
  };
  keys: {
    devRead: ApiKey;
    devWrite: ApiKey;
    stagingRead: ApiKey;
  };
  apiClient: any; // HTTP client used to exercise the API
  apiBaseUrl: string;
}

export interface Tenant {
  id: string;
  name: string;
  slug: string;
  createdAt: string;
}

export interface Environment {
  id: string;
  name: string;
  slug: string;
  type: 'DEVELOPMENT' | 'STAGING' | 'PRODUCTION';
  tenantId: string;
}

export interface ApiKey {
  id: string;
  name: string;
  key: string;
  keyPrefix: string;
  type: 'READ' | 'WRITE';
  environmentId: string;
}

export interface PageType {
  id: string;
  name: string;
  key: string;
  fields: FieldDefinition[];
}

export interface FieldDefinition {
  key: string;
  type: string;
  required?: boolean;
  options?: string[];
  fields?: FieldDefinition[];
  reference_type?: string;
  page_type?: string;
  multiple?: boolean;
}

export interface Page {
  slug: string;
  name?: string;
  page_type: string;
  status: 'draft' | 'published';
  published?: string;
  updated?: string;
  fields: Record<string, any>;
}

export interface Author {
  slug: string;
  first_name: string;
  last_name: string;
  email?: string;
  bio?: string;
  profile_image?: string;
}

export interface Category {
  slug: string;
  name: string;
}

export interface Tag {
  slug: string;
  name: string;
}

export interface Post {
  slug: string;
  title: string;
  status: 'draft' | 'published';
  body: string;
  summary?: string;
  seo_title?: string;
  meta_description?: string;
  featured_image?: string;
  author: Author;
  categories: Category[];
  tags: Tag[];
  published?: string;
  created?: string;
  updated?: string;
}

export interface CollectionDefinition {
  key: string;
  name: string;
  fields: FieldDefinition[];
}

export interface CollectionItem {
  id: number;
  collection: string;
  data: Record<string, any>;
}

export interface MediaFile {
  id: string;
  name: string;
  url: string;
  mime_type: string;
  size: number;
}

export interface SeededData {
  pageTypes: PageType[];
  pages: Page[];
  authors: Author[];
  categories: Category[];
  tags: Tag[];
  posts: Post[];
  collections: CollectionDefinition[];
  collectionItems: CollectionItem[];
  media: MediaFile[];
}

export interface TestResult {
  name: string;
  passed: boolean;
  skipped?: boolean;
  duration: number;
  error?: string;
  endpoint?: string;
  method?: string;
}

export interface TestResults {
  tests: TestResult[];
  duration: number;
  startTime: string;
  endTime: string;
}

export interface EndpointReport {
  endpoint: string;
  method: string;
  compatible: boolean;
  tests: TestResult[];
  notes?: string;
}

export interface Issue {
  severity: 'error' | 'warning' | 'info';
  endpoint: string;
  description: string;
  expected?: string;
  actual?: string;
}

export interface CompatibilityReport {
  timestamp: string;
  apiVersion: string;
  testVolume: string;
  duration: number;
  summary: {
    total: number;
    passed: number;
    failed: number;
    skipped: number;
  };
  endpoints: EndpointReport[];
  issues: Issue[];
}
