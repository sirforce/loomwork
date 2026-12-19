/**
 * SEO, social sharing, structured data and AEO (spec 039).
 */

/** Raw per-item, per-locale SEO values, stored in `seo` on version rows. All keys optional. */
export interface SeoFields {
  title?: string | null;
  description?: string | null;
  canonical_url?: string | null;
  noindex?: boolean | null;
  nofollow?: boolean | null;
  /** Editor checklist only; never output. */
  focus_keyword?: string | null;
  og_title?: string | null;
  og_description?: string | null;
  og_image?: string | null;
  og_image_alt?: string | null;
  twitter_card?: 'summary' | 'summary_large_image' | null;
  /** Answer summary for answer engines, ideally 40-60 words. */
  answer?: string | null;
  faq?: Array<{ question: string; answer: string }> | null;
  howto?: {
    name?: string | null;
    description?: string | null;
    total_time?: string | null;
    steps: Array<{ name?: string | null; text: string; image?: string | null }>;
  } | null;
  schema_type?: string | null;
  json_ld_extra?: Record<string, unknown> | Array<Record<string, unknown>> | null;
  /** Set by the API when the values are saved: which of the text fields hold variables to fill (spec 072). */
  variables?: string[] | null;
}

/** Per page type / collection: `schema.seo`. Posts use a built-in config. */
export interface TypeSeoConfig {
  url_pattern?: string | null;
  title_template?: string | null;
  /** Spec 072 */
  description_template?: string | null;
  schema_type?: string | null;
  json_ld_map?: Record<string, string> | null;
  og_type?: string | null;
  sitemap?: { include?: boolean; changefreq?: string; priority?: number } | null;
  description_field?: string | null;
  image_field?: string | null;
}

export interface SiteOrganization {
  name?: string | null;
  type?: string | null;
  logo?: string | null;
  url?: string | null;
  same_as?: string[] | null;
  telephone?: string | null;
  email?: string | null;
  price_range?: string | null;
  address?: {
    street?: string | null;
    locality?: string | null;
    region?: string | null;
    postal_code?: string | null;
    country?: string | null;
  } | null;
  geo?: { latitude: number; longitude: number } | null;
  opening_hours?: string[] | null;
}

export interface ThemeColors {
  background?: string; surface?: string; text?: string; muted?: string; primary?: string; accent?: string; border?: string; on_primary?: string;
}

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

export interface BannerLink {
  label: string;
  /** A site path ("/visit") or an https URL. */
  url: string;
}

/** Per-locale overrides of a banner's text (spec 061). */
export interface BannerText {
  message?: string;
  title?: string | null;
  link?: BannerLink | null;
}

/** A notice at the top of the site or of chosen pages (spec 061). Times are UTC ISO 8601. */
export interface SiteBanner {
  /** Stable slug; dismissals are remembered by id and updated_at. */
  id: string;
  /** Plain text with **bold** and [text](url) links, at most 300 characters. */
  message: string;
  title?: string | null;
  link?: BannerLink | null;
  tone: BannerTone;
  starts_at?: string | null;
  ends_at?: string | null;
  /** For the Admin UI's display only. */
  timezone?: string | null;
  scope: 'site' | 'pages';
  /** With scope "pages": exact paths ("/shop") or prefixes ("/blog/*"). */
  paths?: string[];
  /** Pages a site-wide banner skips. */
  exclude_paths?: string[];
  dismissible?: boolean;
  collapsible?: boolean;
  /** Only in these locales; null or empty means all. */
  locales?: string[] | null;
  /** Localized message, title and link, keyed by locale. */
  translations?: Record<string, BannerText> | null;
  /** Set by the API on save. */
  updated_at?: string;
}

export type SocialNetwork =
  | 'instagram' | 'facebook' | 'x' | 'threads' | 'bluesky' | 'mastodon' | 'linkedin' | 'youtube' | 'tiktok' | 'pinterest'
  | 'github' | 'spotify' | 'soundcloud' | 'mixcloud' | 'twitch' | 'discord' | 'whatsapp' | 'email' | 'rss' | 'other';

/** One of the site's social media profiles (spec 062). */
export interface SocialProfile {
  network: SocialNetwork;
  /** https URL; mailto: for email. */
  url: string;
  /** Defaults to the network's name ("Instagram"). */
  label?: string | null;
  /** Optional display handle ("@halcyonhart"). */
  handle?: string | null;
}

export type ShareNetwork = 'x' | 'linkedin' | 'facebook' | 'bluesky' | 'threads' | 'whatsapp' | 'reddit' | 'email';
export type ShareKind = 'posts' | 'pages' | 'items' | 'products';

/** Share buttons (spec 062). Copy link and the device's share sheet are always offered. */
export interface SiteSharing {
  /** Share targets in order. Default: x, linkedin, facebook, bluesky, email. */
  networks?: ShareNetwork[] | null;
  /** Page kinds with share buttons. Default: posts. */
  enabled_on?: ShareKind[] | null;
  /** An X handle for the share text ("via @handle"). */
  via?: string | null;
}

export interface RobotsRule {
  user_agent: string;
  allow?: string[];
  disallow?: string[];
}

/** Per environment: `Organization.settings.site`. */
export interface SiteSettings {
  name?: string | null;
  base_url?: string | null;
  default_locale?: string | null;
  locales?: string[] | null;
  title_separator?: string | null;
  default_og_image?: string | null;
  /** Spec 072: templates for every kind whose type sets none */
  seo_defaults?: { title_template?: string | null; description_template?: string | null } | null;
  twitter_site?: string | null;
  organization?: SiteOrganization | null;
  /** The whole environment is kept out of search engines. */
  noindex?: boolean | null;
  /** Crawler user agent -> allow | disallow. */
  ai_crawlers?: Record<string, 'allow' | 'disallow'> | null;
  /** Extra robots.txt rules (spec 052): path rules per user agent, and verbatim extra lines. */
  robots?: { rules?: RobotsRule[] | null; extra?: string | null } | null;
  llms?: { summary?: string | null; include_types?: string[] | null } | null;
  posts?: TypeSeoConfig | null;
  /** e.g. https://example.com/search?q={search_term_string}; enables the WebSite SearchAction. */
  search_url_template?: string | null;
  /** Look and feel chosen in the CMS (spec 060): colours, fonts and layout variants. */
  theme?: SiteTheme | null;
  /** Menus chosen by editors; sites fall back to automatic menus when unset. */
  navigation?: { main?: { label: string; path: string }[]; footer?: { label: string; path: string }[] } | null;
  /** Notification banners (spec 061), in display order. */
  banners?: SiteBanner[] | null;
  /** Social media profiles (spec 062), in display order; feeds organization.same_as when that is empty. */
  social?: SocialProfile[] | null;
  /** Share buttons (spec 062). */
  sharing?: SiteSharing | null;
}

export type SeoItemKind = 'page' | 'post' | 'collection_item';

export interface SeoAuthor {
  name: string;
  url?: string | null;
  image?: string | null;
  same_as?: string[];
}

/** What resolveSeo needs to know about the item and its current version. */
export interface SeoItem {
  kind: SeoItemKind;
  slug: string | null;
  /** Page type slug or collection key. */
  type?: string | null;
  /** The page type's or collection's name, for `{type.name}` (spec 072). */
  type_name?: string | null;
  /** Collection item numeric id. */
  id?: number | null;
  title: string;
  fields: Record<string, unknown>;
  /** HTML body (posts). */
  body?: string | null;
  summary?: string | null;
  featured_image?: string | null;
  featured_image_alt?: string | null;
  published?: string | null;
  updated?: string | null;
  author?: SeoAuthor | null;
  /** Posts: the first category's name (article:section). */
  section?: string | null;
  /** Posts: tag names (article:tag). */
  tags?: string[] | null;
  /** Spec 073: only some visitors may read it. Always `noindex`, never a share card. */
  restricted?: boolean;
  /** Spec 075: not for search engines, whatever its own SEO values say (a doc page of an older version) */
  noindex?: boolean;
  /** Spec 075: the site path that is canonical for it, when that is not its own (unless it has a canonical URL of its own) */
  canonical_path?: string | null;
}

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

export interface ResolvedSeo {
  title: string;
  description: string | null;
  url: string | null;
  canonical: string | null;
  robots: string;
  answer: string | null;
  open_graph: {
    title: string;
    description: string | null;
    url: string | null;
    type: string;
    image: string | null;
    image_alt: string | null;
    site_name: string | null;
    locale: string;
    article?: {
      published_time: string | null;
      modified_time: string | null;
      author: string | null;
      section?: string | null;
      tags?: string[];
    };
    /** og:type product: the default variant's price (spec 062). */
    product?: { price_amount: string; price_currency: string } | null;
  };
  twitter: {
    card: 'summary' | 'summary_large_image';
    site: string | null;
    title: string;
    description: string | null;
    image: string | null;
    image_alt: string | null;
  };
  alternates: Array<{ hreflang: string; href: string }>;
  json_ld: Array<Record<string, unknown>>;
  /** Ready-to-render <meta> tags (name or property + content). */
  meta_tags: MetaTag[];
  /** Ready-to-render <link> tags (canonical, alternates). */
  link_tags: LinkTag[];
}
