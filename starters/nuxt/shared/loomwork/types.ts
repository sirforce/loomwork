/**
 * Types shared by the schema-driven renderer. Framework-neutral: this folder is
 * identical in every JavaScript starter, so fixes can be copied across.
 */
import type { Author, CollectionItem, Page, Post, SeoBlock, SiteSettings, Term } from '@loomwork-cms/client';
import type { Banner } from './banners';
import type { ShareNetwork, SocialLink } from './social';
import type { PostNav } from './post-nav';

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
  | 'repeater'
  | 'component'
  | 'component_picker'
  | (string & {});

export interface FieldDef {
  key: string;
  name?: string;
  type: FieldType;
  multiple?: boolean;
  options?: string[];
  /** repeater sub-fields */
  fields?: FieldDef[];
  /** component_picker: allowed component keys */
  components?: string[];
  reference_type?: 'page' | 'collection';
  collection_key?: string;
  page_type?: string;
}

export interface ComponentDef {
  name?: string;
  fields: FieldDef[];
}

export interface TypeSeoConfig {
  url_pattern?: string;
  title_template?: string;
  schema_type?: string;
  og_type?: string;
}

export interface TypeSchema {
  fields: FieldDef[];
  components?: Record<string, ComponentDef>;
  seo?: TypeSeoConfig;
}

export interface PageTypeDef {
  slug: string;
  name: string;
  schema: TypeSchema;
}

export interface CollectionDef {
  key: string;
  name: string;
  schema: TypeSchema;
}

export interface Site extends SiteSettings {
  name?: string;
  base_url?: string;
  default_locale?: string;
  locales?: string[];
  title_separator?: string;
  posts?: { url_pattern?: string };
  organization?: { name?: string; logo?: string; legal_name?: string; [k: string]: unknown };
}

/** An image ready to render. */
export interface Img {
  src: string;
  alt: string;
  width?: number;
  height?: number;
}

/** A link card for references, listings and related content. */
export interface Card {
  href: string | null;
  title: string;
  summary?: string;
  image?: Img;
  badges?: string[];
  /** Show the image whole in a bounded box (an icon in a square, a logo at a fixed height) instead of cropping it. */
  fit?: 'icon' | 'logo';
}

/** A collection item or page after references are resolved; `__card` describes it as a card. */
export type Resolved = Record<string, unknown> & { __card?: Card; __anchor?: string };

/** A generic, framework-neutral description of one field, for the generic renderer. */
export type FieldView =
  | { type: 'text'; key: string; label: string; text: string }
  | { type: 'paragraph'; key: string; label: string; text: string }
  | { type: 'html'; key: string; label: string; html: string }
  | { type: 'link'; key: string; label: string; href: string; text: string }
  | { type: 'image'; key: string; label: string; image: Img; caption?: string }
  /** `captions`: one per image, never empty (`galleryCaption`); absent for logos, which never enlarge. */
  | { type: 'gallery'; key: string; label: string; images: Img[]; captions?: string[]; caption?: string; logos?: boolean }
  | { type: 'tags'; key: string; label: string; items: string[] }
  | { type: 'cards'; key: string; label: string; cards: Card[] }
  | { type: 'list'; key: string; label: string; ordered: boolean; items: FieldView[][]; titles?: Array<string | null> }
  | { type: 'group'; key: string; label: string; fields: FieldView[] }
  | { type: 'sections'; key: string; label: string; sections: SectionView[] };

export interface SectionView {
  type: string;
  /** One of the eight core section components, rendered by a dedicated component. */
  core: boolean;
  /** Resolved field values (media as Img, references as Resolved items). */
  fields: Record<string, any>;
  /** The same fields described for the generic renderer (used for set-specific sections). */
  views: FieldView[];
  /** Demo sites: an inline "fictitious" note for sections that sell, book or list prices. */
  notice?: string;
  /** Presentation settings (columns, layout, …) for `data-*` attributes; never shown as content. */
  settings?: Record<string, string>;
}

export interface Listing {
  key: string;
  title: string;
  /** cards link to detail routes; inline renders each item in full with an anchor */
  mode: 'cards' | 'inline';
  cards: Card[];
  inline: Array<{ anchor: string; title: string; views: FieldView[] }>;
  /** Demo sites: an inline "fictitious" note (products, menus, plans, events, jobs). */
  notice?: string;
}

export interface NavLink {
  href: string;
  label: string;
}

export interface LocaleLink {
  locale: string;
  href: string;
  current: boolean;
}

export interface Chrome {
  siteName: string;
  logo?: Img;
  locale: string;
  defaultLocale: string;
  nav: NavLink[];
  footer: NavLink[];
  locales: LocaleLink[];
  blogHref: string;
  legalName?: string;
  preview: boolean;
  /** The CMS has a commerce catalog (spec 057): /shop is the shop and the header has a cart link. */
  commerce?: boolean;
  /** Third-party players the site's sections can embed (Spotify, Mixcloud): cookie settings and the privacy page. */
  embeds?: string[];
  /** Notification banners active on this page (spec 061): shown under the demo bar and above the header. */
  banners?: Banner[];
  /** The site has banners (on any page): the head loads /lw-banners.js, which remembers dismissals. */
  bannerScript?: boolean;
  /** The site's social profiles (spec 062), cleaned by socialLinks(): the footer and the social_links section. */
  social?: SocialLink[];
  /**
   * The share bar for this page (spec 062), when its kind is in `site.sharing.enabled_on`: rendered after the
   * article body, and the page loads /lw-share.js. `url` is the canonical URL, never the request's host.
   */
  share?: ShareBar;
  /** interface strings for the current locale */
  t: Record<string, string>;
  /** Site notices (demo banner, project footer links); added by applySiteChrome (site.ts). */
  notices?: SiteNotices;
}

/** What the share bar shares (spec 062): input for shareBarHtml(). */
export interface ShareBar {
  url: string;
  title: string;
  via: string | null;
  networks: ShareNetwork[];
}

export interface SiteNotices {
  /** Demo sites only: the compact demo bar at the top of every page. */
  banner?: { lead: string; text: string; href: string; linkText: string };
  /** Demo sites only: the fixed "SAMPLE SITE" pill (bottom left). */
  badge?: { text: string; href: string; label: string };
  /** Demo sites only: links to the other Loomwork demos (LOOMWORK_DEMO_LINKS or the showcase list). */
  moreDemos?: NavLink[];
  /** Demo sites only: the inside of the Loomwork panel after the footer (demoPanelHtml; render it in DEMO_PANEL_ATTRS). */
  panel?: string;
  /** Built with Loomwork, source code, author, contact and privacy. */
  footerLinks: NavLink[];
  /** Show "Cookie settings" in the footer (a cookie-setting analytics provider is enabled). */
  cookieSettings: boolean;
}

export interface Hero {
  /** A short line above the title. */
  eyebrow?: string;
  /** A notice shown as a banner (opening news, a closure). */
  announcement?: string;
  title: string;
  subtitle?: string;
  image?: Img;
  actions: NavLink[];
  /** Demo sites: shown next to actions that would buy, book or sign up. */
  notice?: string;
}

export type View =
  | {
      kind: 'page';
      /** The page's metadata (its fields are resolved into hero, sections and details). */
      page: Omit<Page, 'fields' | 'seo' | 'seo_fields'>;
      pageType: string;
      hero: Hero;
      /** contact-page details, when the page type has them */
      contact?: ContactView;
      sections: SectionView[];
      details: FieldView[];
      listings: Listing[];
      posts?: PostList;
      seo: SeoBlock;
    }
  | {
      kind: 'item';
      collection: string;
      hero: Hero;
      details: FieldView[];
      seo: SeoBlock;
      notice?: string;
      /** Events: the "Add to calendar" download (an .ics data URL), and Event JSON-LD when the CMS sends none. */
      event?: { ics: string; file: string; jsonLd?: Record<string, unknown> };
    }
  | { kind: 'listing'; hero: Hero; listings: Listing[]; seo: SeoBlock }
  | { kind: 'blog'; hero: Hero; posts: PostList; author?: Author; seo: SeoBlock }
  | { kind: 'post'; post: Post; hero: Hero; body: string; related: Card[]; nav?: PostNav; authorCard: AuthorCard; terms: TermLinks; seo: SeoBlock }
  | { kind: 'builtin'; page: BuiltinPage; hero: Hero; formKey?: string; seo: SeoBlock }
  /** /shop pages (spec 057): markup from commerce-html.ts; the browser controller in commerce-dom.ts runs it. */
  | { kind: 'shop'; shop: ShopKind; html: string; demo: boolean; seo: SeoBlock }
  | { kind: 'redirect'; to: string; status: number }
  | { kind: 'gone' }
  | { kind: 'notfound' };

/** Pages every site has even without CMS content (site.ts): contact, privacy, the demo explainer and /forms/<key>. */
export type BuiltinPage = 'contact' | 'privacy' | 'demo' | 'form';

/** Which shop page: the listing, a product, the cart or the order status (thanks) page. */
export type ShopKind = 'list' | 'product' | 'cart' | 'thanks';

export interface PostList {
  cards: Card[];
  page: number;
  prev: string | null;
  next: string | null;
  filters: { categories: NavLink[]; tags: NavLink[]; authors: NavLink[] };
  heading: string;
}

export interface AuthorCard {
  name: string;
  title?: string;
  bio?: string;
  image?: Img;
  href: string;
}

export interface TermLinks {
  categories: NavLink[];
  tags: NavLink[];
}

export interface ContactView {
  email?: string;
  phone?: string;
  address?: string;
  hours?: string;
  map?: Img;
  form?: { heading?: string; intro?: string; topics: string[] };
}

export type { Author, CollectionItem, Page, Post, SeoBlock, Term };
