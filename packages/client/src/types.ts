/** Response and content types for the Loomwork delivery API. */

export interface PageMeta {
  count: number;
  previous_page: number | null;
  next_page: number | null;
}

export interface Paginated<T> {
  meta: PageMeta;
  data: T[];
}

/** The resolved search/social/structured-data block (spec 039). */
export interface MetaTag {
  name?: string;
  property?: string;
  content: string;
}

export interface LinkTag {
  rel: string;
  href: string;
  hreflang?: string;
}

export interface SeoBlock {
  title: string;
  description?: string | null;
  /** The item's public URL (from the type's url_pattern and the site base URL). */
  url?: string | null;
  canonical?: string | null;
  /** AEO answer summary, when set. */
  answer?: string | null;
  /** Ready-to-render meta tags from the API (includes article:* and twitter:image:alt). */
  meta_tags?: MetaTag[];
  /** Ready-to-render link tags from the API (canonical, hreflang alternates). */
  link_tags?: LinkTag[];
  robots?: string | null;
  open_graph?: {
    title?: string | null;
    description?: string | null;
    url?: string | null;
    type?: string | null;
    image?: string | null;
    image_alt?: string | null;
    site_name?: string | null;
    locale?: string | null;
    article?: {
      published_time?: string | null;
      modified_time?: string | null;
      author?: string | null;
      /** The post's first category (spec 062). */
      section?: string | null;
      /** The post's tags (spec 062). */
      tags?: string[];
    };
    /** og:type product: the default variant's price as a decimal string (spec 062). */
    product?: { price_amount: string; price_currency: string } | null;
  } | null;
  twitter?: {
    card?: 'summary' | 'summary_large_image' | null;
    site?: string | null;
    title?: string | null;
    description?: string | null;
    image?: string | null;
    image_alt?: string | null;
  } | null;
  alternates?: Array<{ hreflang: string; href: string }> | null;
  json_ld?: Array<Record<string, unknown>> | null;
}

/** Raw, editable SEO values of an item (spec 039). */
export interface SeoFields {
  title?: string;
  description?: string;
  canonical_url?: string | null;
  noindex?: boolean;
  nofollow?: boolean;
  og_title?: string | null;
  og_description?: string | null;
  og_image?: string | null;
  og_image_alt?: string | null;
  twitter_card?: 'summary' | 'summary_large_image';
  answer?: string;
  faq?: Array<{ question: string; answer: string }>;
  howto?: { name: string; total_time?: string; steps: Array<{ name: string; text: string; image?: string | null }> };
  schema_type?: string | null;
}

interface WithSeo {
  seo?: SeoBlock;
  seo_fields?: SeoFields;
}

/** Who among a site's visitors may read an item. `restricted`: only visitors holding one of `tags` (see `signVisitorClaims`). */
export interface ContentAccess {
  mode: 'public' | 'restricted';
  tags: string[];
}

export interface Page<F = Record<string, unknown>> extends WithSeo {
  slug: string;
  access?: ContentAccess;
  name?: string;
  page_type: string | null;
  status: 'draft' | 'published';
  published: string | null;
  updated: string;
  fields: F;
}

export interface AuthorSummary {
  slug: string;
  first_name: string;
  last_name: string;
  profile_image: string | null;
}

export interface Author extends AuthorSummary {
  email?: string | null;
  bio?: string | null;
  title?: string | null;
  linkedin_url?: string | null;
  facebook_url?: string | null;
  twitter_handle?: string | null;
  instagram_handle?: string | null;
  pinterest_url?: string | null;
  recent_posts?: Post[];
}

export interface Term {
  name: string;
  slug: string;
  recent_posts?: Post[];
}

export interface Post extends WithSeo {
  slug: string;
  access?: ContentAccess;
  title: string;
  status: 'draft' | 'published';
  created: string;
  published: string | null;
  updated: string;
  summary: string | null;
  body?: string;
  featured_image: string | null;
  featured_image_alt: string | null;
  seo_title: string | null;
  meta_description: string | null;
  locale: string;
  author: AuthorSummary;
  categories: Term[];
  tags: Term[];
}

/** A collection item: its fields, plus meta (id, locale and, like pages and posts, its seo block). */
export type CollectionItem<F = Record<string, unknown>> = F & {
  meta: { id: number; access?: ContentAccess; locale?: string; seo?: SeoBlock; seo_fields?: SeoFields };
};

export interface Media {
  id: string;
  filename: string;
  mime_type: string;
  size: number;
  url: string;
  width: number | null;
  height: number | null;
  duration?: number | null;
  created_at?: string;
  /** Credit line, creator and licence (spec 063); they feed ImageObject / VideoObject structured data. */
  credit?: string | null;
  creator?: string | null;
  creator_url?: string | null;
  license?: string | null;
  license_url?: string | null;
  acquire_license_page?: string | null;
}

export interface ThemeColors {
  background?: string;
  surface?: string;
  text?: string;
  muted?: string;
  primary?: string;
  accent?: string;
  border?: string;
  on_primary?: string;
}

/** Spec 060. Font keys are open-source families the starters self-host (see the API's THEME_FONTS). */
export interface SiteTheme {
  mode?: 'light' | 'dark' | 'auto';
  colors?: ThemeColors;
  dark?: ThemeColors;
  fonts?: { heading?: string; body?: string };
  radius?: 'none' | 'subtle' | 'soft' | 'round';
  header?: 'inline' | 'centered' | 'masthead' | 'minimal';
  hero?: 'split' | 'full-bleed' | 'editorial' | 'statement';
  cards?: 'flat' | 'bordered' | 'elevated' | 'overlay';
  buttons?: 'square' | 'rounded' | 'pill' | 'outline';
  density?: 'compact' | 'comfortable' | 'spacious';
}

export type BannerTone = 'info' | 'success' | 'warning' | 'critical';

/** A banner's call to action: a site path ("/visit") or an https URL. */
export interface BannerLink {
  label: string;
  url: string;
}

/** Per-locale overrides of a banner's text. */
export interface BannerText {
  message?: string;
  title?: string | null;
  link?: BannerLink | null;
}

/**
 * A notification banner (spec 061): a notice at the top of the whole site or of chosen pages, shown between
 * `starts_at` and `ends_at` (UTC; either may be open-ended). The public site settings read returns only the
 * banners active now; preview returns all of them.
 */
export interface SiteBanner {
  /** Stable slug (`[a-z0-9-]{1,64}`); visitors' dismissals are remembered by id and updated_at. */
  id: string;
  /** Plain text with `**bold**` and `[text](url)` links, at most 300 characters. */
  message: string;
  /** A short lead-in, shown in bold; also the collapsed label. */
  title?: string | null;
  link?: BannerLink | null;
  tone: BannerTone;
  starts_at?: string | null;
  ends_at?: string | null;
  /** The editor's time zone, for display only. */
  timezone?: string | null;
  /** `site`: every page (minus `exclude_paths`); `pages`: only `paths`. */
  scope: 'site' | 'pages';
  /** Exact paths (`/shop`) or prefixes (`/blog/*`). */
  paths?: string[];
  exclude_paths?: string[];
  dismissible?: boolean;
  collapsible?: boolean;
  /** Only in these locales; null or empty means every locale. */
  locales?: string[] | null;
  /** Localized message, title and link, keyed by locale. */
  translations?: Record<string, BannerText> | null;
  /** Set by the API on save. */
  updated_at?: string;
}

/** Networks a site can link to (spec 062). */
export type SocialNetwork =
  | 'instagram' | 'facebook' | 'x' | 'threads' | 'bluesky' | 'mastodon' | 'linkedin' | 'youtube' | 'tiktok' | 'pinterest'
  | 'github' | 'spotify' | 'soundcloud' | 'mixcloud' | 'twitch' | 'discord' | 'whatsapp' | 'email' | 'rss' | 'other';

/** One of the site's social media profiles (spec 062). */
export interface SocialProfile {
  network: SocialNetwork;
  /** An https URL (`mailto:` for email). */
  url: string;
  /** Defaults to the network's name ("Instagram"). */
  label?: string | null;
  /** A display handle ("@halcyonhart"). */
  handle?: string | null;
}

/** Share targets (spec 062); copy link and the device's share sheet are always offered. */
export type ShareNetwork = 'x' | 'linkedin' | 'facebook' | 'bluesky' | 'threads' | 'whatsapp' | 'reddit' | 'email';
/** Page kinds that can show share buttons. */
export type ShareKind = 'posts' | 'pages' | 'items' | 'products';

/** Share buttons (spec 062). The public read always fills the defaults. */
export interface SiteSharing {
  /** In order. Default: x, linkedin, facebook, bluesky, email. */
  networks?: ShareNetwork[] | null;
  /** Default: posts. */
  enabled_on?: ShareKind[] | null;
  /** An X handle for "via" (without "@" on the public read). */
  via?: string | null;
}

export interface SiteSettings {
  name?: string;
  base_url?: string;
  default_locale?: string;
  default_og_image?: string;
  twitter_site?: string;
  organization?: Record<string, unknown>;
  [key: string]: unknown;
  /** Menus chosen by editors (Settings → SEO → Navigation); sites fall back to automatic menus when unset. */
  navigation?: { main?: Array<{ label: string; path: string }>; footer?: Array<{ label: string; path: string }> } | null;
  /** Look and feel chosen in the CMS (spec 060): colours, fonts and layout variants. Starters fall back to defaults. */
  theme?: SiteTheme | null;
  /** Notification banners active now (spec 061), in display order; every banner in preview. */
  banners?: SiteBanner[] | null;
  /** The next time a banner starts or ends, so caches can expire then (spec 061). */
  banners_next_change_at?: string | null;
  /** Social media profiles (spec 062), in display order. */
  social?: SocialProfile[] | null;
  /** Share buttons (spec 062). */
  sharing?: SiteSharing | null;
}

export interface Redirect {
  from: string;
  to: string;
  status: 301 | 302 | 307 | 308 | 410;
}

/** Versioned documentation (spec 075) */
export interface DocVersionInfo {
  label: string;
  status: 'draft' | 'published' | 'archived';
  is_latest: boolean;
  /** Whether search engines may index it: the latest version always, an older one only when marked */
  indexable: boolean;
  published_at: string | null;
  created_at: string;
}

export interface DocWorkspace {
  key: string;
  name: string;
  /** Where its pages live on the site, e.g. `/docs/{workspace}/{version}/{path}` */
  url_pattern: string;
  locales: { locales: string[]; default_locale: string } | null;
  /** The label of the latest version */
  latest: string | null;
  /** Newest first, the latest at the top */
  versions: DocVersionInfo[];
}

export interface DocTreeNode {
  slug: string;
  /** Its ancestors' slugs and its own: `guides/install/linux` */
  path: string;
  title: string;
  summary: string | null;
  children: DocTreeNode[];
}

export interface DocTree {
  workspace: { key: string; name: string };
  version: DocVersionInfo;
  locale: string;
  pages: DocTreeNode[];
}

export interface DocPageLink {
  title: string;
  path: string;
}

export interface DocPage {
  slug: string;
  path: string;
  title: string;
  status: 'draft' | 'published';
  published: string | null;
  updated: string;
  access: ContentAccess;
  locale: string;
  /** The page has no text in the locale asked for, and this is its default-locale text */
  locale_fallback?: boolean;
  requested_locale?: string;
  /** Preview reads only: the page's id and slug as a page, for the other content routes */
  id?: string;
  page_slug?: string;
  has_unpublished_changes?: boolean;
  fields: { title: string; body: string; summary?: string; [extra: string]: unknown };
  /** From the top of the tree down to this page */
  breadcrumbs: Array<DocPageLink | null>;
  previous: DocPageLink | null;
  next: DocPageLink | null;
  workspace: { key: string; name: string };
  version: DocVersionInfo;
  /** The latest version, and this page's path there when it has one (for "you are reading an older version") */
  latest: { label: string; path: string | null } | null;
  seo?: SeoBlock;
  seo_fields?: SeoFields;
}

export interface ReadOptions {
  locale?: string;
  /** Return draft content (needs preview access). */
  preview?: boolean;
  /** Reference expansion depth, 1-5. */
  levels?: number;
  /** Visitor claims for this request (members-only content). See `signVisitorClaims` and `withVisitor`. */
  visitorClaims?: string;
}

export interface ListOptions extends ReadOptions {
  page?: number;
  pageSize?: number;
}

export interface PostListOptions extends ListOptions {
  author?: string;
  category?: string;
  tag?: string;
  excludeBody?: boolean;
}

/** A field in a page type or collection schema. */
export interface SchemaField {
  key: string;
  /** The label editors see. A schema made through the API may leave it out */
  name?: string;
  description?: string;
  type: string;
  required?: boolean;
  multiple?: boolean;
  reference_type?: 'page' | 'collection';
  page_type?: string;
  collection_key?: string;
  options?: Array<string | { label: string; value: string }>;
  /** Component fields: the key of the component shown */
  component?: string;
  /** Component pickers: the keys of the components offered */
  components?: string[];
  min?: number;
  max?: number;
  /** Number fields: `money` for an integer in minor units */
  format?: string;
  fields?: SchemaField[];
  [extra: string]: unknown;
}

export interface ContentSchema {
  fields?: SchemaField[];
  components?: Record<string, { name?: string; description?: string; fields?: SchemaField[] }>;
  seo?: { url_pattern?: string; schema_type?: string; [extra: string]: unknown };
  [extra: string]: unknown;
}

export interface PageTypeSchema {
  id: string;
  slug: string;
  name: string;
  schema: ContentSchema;
  page_count: number;
  /** The number of its newest version: send it as `base_version` when changing the type */
  version?: number;
  created_at: string;
  updated_at?: string;
}

export interface CollectionSchema {
  id: string;
  key: string;
  name: string;
  schema: ContentSchema;
  item_count: number;
  /** The number of its newest version: send it as `base_version` when changing the collection */
  version?: number;
  created_at: string;
  updated_at?: string;
}

/** A component of the library that page types share: a block such as a hero. */
export interface ComponentSchema {
  key: string;
  name: string | null;
  description: string | null;
  fields: SchemaField[];
  /** The number of its newest version */
  version: number;
  /** Page types that show it, by slug */
  used_by: string[];
  /** Page types with a definition of their own under this key */
  differs_in: string[];
  created_at: string;
  updated_at: string;
}

/** A submission to a builder form (spec 053): answers keyed by field key. `website` is a honeypot. */
export interface FormAnswersSubmission {
  answers: Record<string, unknown>;
  hidden?: Record<string, string>;
  page_url?: string;
  started_token?: string;
  turnstile_token?: string;
  website?: string;
  resume_token?: string;
}

/** A published form as sites receive it (spec 053). `definition` follows `@loomwork-cms/forms`' FormDefinition. */
export interface PublicForm<D = Record<string, unknown>> {
  key: string;
  name: string;
  definition: D;
  settings: { turnstile: boolean; closed: boolean; closed_message?: string | null; save_and_continue?: boolean };
  started_token: string;
}

export interface FormEndingButton {
  label: string;
  /** An http(s) URL or a path that starts with one `/`. */
  url: string;
}

/** The ending the API answers to a submission, with the merge variables filled in. */
export interface FormEnding {
  id: string;
  title?: string;
  /** Plain text. Show it when there is no `body_html`. */
  message?: string;
  redirect_url?: string | null;
  /**
   * Rich content (p, br, strong, b, em, i, u, a, ul, ol, li, h3, h4, blockquote), values already HTML-escaped.
   * Pass it through your own HTML sanitizer before putting it on a page, like any rich text from the CMS.
   * Absent from an API older than this property.
   */
  body_html?: string | null;
  button?: FormEndingButton | null;
  /**
   * The page of the site the respondent goes to, with the ending shown there once; null or absent: show the
   * ending in place. Follow `path` only when it starts with one `/` and not with `//` or `/\\`
   * (`isEndingPagePath` of `@loomwork-cms/forms`).
   */
  page?: FormEndingPage | null;
}

export interface FormEndingPage {
  /** The page's address on the site: a path that starts with one `/`. */
  path: string;
  /** The page's title, for a link to it. Empty for a members-only page. */
  title: string;
}

/** An ending as a form's definition carries it (`PublicForm.definition.endings`): variables not filled in yet. */
export interface FormEndingDefinition {
  id: string;
  title?: string;
  message?: string;
  /** Rich content with merge variables as written, e.g. `<p>Thanks, {name}</p>`. */
  body?: string;
  button?: FormEndingButton;
  /** A reference to a page, `/v2/pages/<page type>/<slug>/`: the respondent goes there after sending. */
  page?: string;
  redirect_url?: string;
  when?: unknown;
}

export interface FormReceipt {
  received: boolean;
  ending?: FormEnding;
}

/** An uploaded file (spec 081): what `forms.uploadFile` returns, and the answer of a file field in a submission. */
export interface FormUpload {
  id: string;
  /** The stored name: the sent name made safe, with the extension of what the file really is. */
  name: string;
  /** Bytes */
  size: number;
  /** The type the API found in the content: image/png, image/jpeg, image/gif, image/webp or application/pdf. */
  type: string;
  url: string;
}

/** Options of `forms.uploadFile`: the file's name, and the visitor a site server uploads for. */
export interface FormUploadOptions extends VisitorOptions {
  /** The name to send. Default: the `File`'s own name, or "file". */
  filename?: string;
}

/** A plain contact submission (spec 052 legacy body). Extra fields are strings; `website` is a honeypot. */
export interface FormSubmission {
  name?: string;
  email: string;
  message: string;
  fields?: Record<string, string>;
  page_url?: string;
  turnstile_token?: string;
  website?: string;
}

// --- Commerce (spec 057). Money is always integer minor units. ---------------------------------

export type CommerceProvider = 'stripe' | 'paypal' | 'shopify' | 'amazon_pay';
export type OrderStatus = 'pending' | 'paid' | 'failed' | 'canceled' | 'refunded';

export interface PriceRange {
  min: number;
  max: number;
  currency: string;
}

export interface ProductImage {
  url: string;
  alt: string;
}

export interface ProductVariant {
  sku: string;
  title: string;
  options: Record<string, string>;
  price: number;
  compare_at_price: number | null;
  currency: string;
  in_stock: boolean;
  /** Units left when stock is tracked; null when untracked. */
  stock: number | null;
  image: string | null;
}

export interface Product {
  id: number;
  slug: string;
  title: string;
  summary: string | null;
  images: ProductImage[];
  category: { slug: string; title: string } | null;
  price_range: PriceRange | null;
  variants: ProductVariant[];
}

export interface ProductDetail extends Product {
  description: string | null;
  related: Array<{ slug: string; title: string; images: ProductImage[]; price_range: PriceRange | null }>;
  seo: Record<string, unknown>;
}

export interface CartLine {
  sku: string;
  quantity: number;
}

export type QuoteProblemCode = 'UNKNOWN_SKU' | 'ARCHIVED' | 'OUT_OF_STOCK' | 'QUANTITY' | 'MIXED_CURRENCY';

export interface QuoteProblem {
  sku: string;
  code: QuoteProblemCode;
  message: string;
  available?: number;
}

export interface QuoteLine {
  sku: string;
  quantity: number;
  unit_price: number;
  total: number;
  title: string;
  variant_title: string;
  image: string | null;
  product_slug: string;
}

export interface Quote {
  currency: string | null;
  subtotal: number;
  lines: QuoteLine[];
  problems: QuoteProblem[];
  providers: CommerceProvider[];
  test_mode: boolean;
}

export interface CheckoutRequest {
  provider: CommerceProvider;
  lines: CartLine[];
  /** `{ORDER_ID}` and `{TOKEN}` are replaced by the API. */
  success_url: string;
  cancel_url: string;
  email?: string;
  locale?: string;
}

export interface CheckoutSession {
  order_id: string;
  token: string;
  provider: CommerceProvider;
  redirect_url: string | null;
  /** PayPal: give these to the PayPal JS buttons, then capture. */
  paypal_order_id?: string;
  client_id?: string;
  /** Amazon Pay: the signed button payload. */
  amazon_pay?: { merchant_id: string; public_key_id: string; payload: string; signature: string; sandbox: boolean };
}

export interface OrderStatusResult {
  status: OrderStatus;
  test_mode: boolean;
}

/** Sites call commerce endpoints from their server: pass the shopper's IP so per-visitor rate limits apply. */
export interface VisitorOptions {
  /** The visitor's IP, sent as X-Loomwork-Visitor-IP and X-Forwarded-For (counts only on requests with a key). */
  visitorIp?: string;
  /** The visitor's browser, sent as X-Loomwork-Visitor-User-Agent and stored with form entries (with a key only). */
  visitorUserAgent?: string;
}
