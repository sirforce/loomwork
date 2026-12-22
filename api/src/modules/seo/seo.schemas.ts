/**
 * Validation for SEO input (spec 039). Lengths follow the field limits in CLAUDE.md:
 * titles up to 255 characters, short descriptions up to 500.
 */
import { z } from 'zod';
import { templateVariables, validateSeoTemplate } from '@loomwork-cms/forms';
import type { SeoFields } from './seo.types.js';
import { MAX_SOCIAL, SHARE_KINDS, SHARE_NETWORKS, SOCIAL_NETWORKS, socialUrlProblem } from './social.js';

const TITLE_MAX = 255;
const DESCRIPTION_MAX = 500;

const url = z.string().url().max(2048).refine((v) => /^https?:\/\//i.test(v), 'Must be an http(s) URL');
const text = (max: number) => z.string().max(max);

/** The fields of an item's SEO values that may hold variables (spec 072). */
export const SEO_TEMPLATE_FIELDS = ['title', 'description', 'og_title', 'og_description', 'og_image_alt'] as const;
export type SeoTemplateField = (typeof SEO_TEMPLATE_FIELDS)[number];

/** The names a type's title template took before spec 072, beside the ones the variable table knows. */
const OLD_TITLE_NAMES = new Set(['title', 'slug', 'summary', 'site_name', 'separator', 'fields', 'id', 'type', 'body', 'featured_image', 'published', 'updated']);

/**
 * What is wrong with the variables of an SEO template (spec 072); empty when it can be saved.
 * @param fields the type's field keys, when known: `{item.<field>}` must be one
 * @param oldNames a title template: it also takes every name it took before this spec, which is any path that
 *   starts at one of the item's own values or at a field of the type (`{name}`, `{author.name}`, `{id}`)
 */
export function templateProblems(template: string, options: { fields?: ReadonlySet<string> | undefined; oldNames?: boolean } = {}): string[] {
  const problems: string[] = [];
  for (const { name, modifier } of templateVariables(template)) {
    if (options.oldNames && !modifier) {
      const first = name.split('.')[0]!;
      if (OLD_TITLE_NAMES.has(first) || options.fields?.has(first)) continue;
    }
    problems.push(...validateSeoTemplate(modifier ? `{${name}:${modifier}}` : `{${name}}`, { fields: options.fields }));
  }
  return [...new Set(problems)];
}

/** A text an item's SEO values hold for visitors: refused when one of its variables is not a variable. */
const template = (max: number) =>
  text(max).superRefine((value, ctx) => {
    for (const message of templateProblems(value)) ctx.addIssue({ code: 'custom', message });
  });

/** The field keys a type defines (its own fields; not the keys nested inside a repeater or component). */
export function fieldKeysOf(fields: unknown): Set<string> {
  const keys = new Set<string>();
  for (const f of Array.isArray(fields) ? fields : []) {
    if (f && typeof f === 'object' && typeof (f as { key?: unknown }).key === 'string') keys.add((f as { key: string }).key);
  }
  return keys;
}

type Templates = { title_template?: string | null | undefined; description_template?: string | null | undefined } | null | undefined;

/**
 * The problems of a type's or the site's templates **that this save changes**. One left as it was is not looked
 * at: templates written before spec 072 took any name, and a save of something else must not be refused for them.
 * @returns field errors by key (`title_template`, ...), empty when there is nothing wrong
 */
export function changedTemplateProblems(next: Templates, before: Templates, options: { fields?: ReadonlySet<string> | undefined; oldTitleNames?: boolean } = {}): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const key of ['title_template', 'description_template'] as const) {
    const value = next?.[key];
    if (typeof value !== 'string' || value === (before?.[key] ?? null)) continue;
    const problems = templateProblems(value, { fields: options.fields, oldNames: key === 'title_template' && options.oldTitleNames === true });
    if (problems.length) out[key] = problems;
  }
  return out;
}

export const seoFieldsSchema = z
  .object({
    title: template(TITLE_MAX).nullable(),
    description: template(DESCRIPTION_MAX).nullable(),
    canonical_url: url.nullable(),
    noindex: z.boolean().nullable(),
    nofollow: z.boolean().nullable(),
    focus_keyword: text(100).nullable(),
    og_title: template(TITLE_MAX).nullable(),
    og_description: template(DESCRIPTION_MAX).nullable(),
    og_image: url.nullable(),
    og_image_alt: template(DESCRIPTION_MAX).nullable(),
    twitter_card: z.enum(['summary', 'summary_large_image']).nullable(),
    answer: text(1000).nullable(),
    faq: z
      .array(z.object({ question: text(TITLE_MAX).min(1), answer: text(5000).min(1) }).strict())
      .max(50)
      .nullable(),
    howto: z
      .object({
        name: text(TITLE_MAX).nullable().optional(),
        description: text(DESCRIPTION_MAX).nullable().optional(),
        total_time: z.string().regex(/^P(?!$)(\d+Y)?(\d+M)?(\d+W)?(\d+D)?(T(?=\d)(\d+H)?(\d+M)?(\d+S)?)?$/, 'ISO 8601 duration, e.g. PT12H').nullable().optional(),
        steps: z
          .array(z.object({ name: text(TITLE_MAX).nullable().optional(), text: text(5000).min(1), image: url.nullable().optional() }).strict())
          .max(100),
      })
      .strict()
      .nullable(),
    schema_type: z.string().regex(/^[A-Za-z]+$/).max(100).nullable(),
    json_ld_extra: z.union([z.record(z.string(), z.unknown()), z.array(z.record(z.string(), z.unknown())).max(20)]).nullable(),
    /** Set by the API: which of the text fields hold variables (spec 072). Accepted so that what was read can be sent back; what is sent is ignored. */
    variables: z.array(z.string().max(40)).max(10).nullable(),
  })
  .partial()
  .strict();

export type SeoFieldsInput = z.infer<typeof seoFieldsSchema>;

/** Merge an update into stored seo values; null clears a key. Returns null when nothing is left. */
export function mergeSeo(existing: SeoFields | null | undefined, update: SeoFieldsInput | null | undefined): SeoFields | null {
  if (update === undefined) return existing && Object.keys(existing).length ? existing : null;
  const out: Record<string, unknown> = { ...(existing ?? {}) };
  for (const [k, v] of Object.entries(update ?? {})) {
    if (v === null || v === undefined) delete out[k];
    else out[k] = v;
  }
  return Object.keys(out).length ? (out) : null;
}

const typeSitemap = z.object({
  include: z.boolean().optional(),
  changefreq: z.enum(['always', 'hourly', 'daily', 'weekly', 'monthly', 'yearly', 'never']).optional(),
  priority: z.number().min(0).max(1).optional(),
});

const typeSeoConfigSchema = z
  .object({
    url_pattern: z.string().max(255).regex(/^\//, 'Must start with /').nullable(),
    title_template: text(TITLE_MAX).nullable(),
    /** Spec 072: a description for every item of the type, when the item has none of its own. Its variables are checked when it changes (see `changedTemplateProblems`) */
    description_template: text(DESCRIPTION_MAX).nullable(),
    schema_type: z.string().regex(/^[A-Za-z]+$/).max(100).nullable(),
    json_ld_map: z.record(z.string(), z.string().max(500)).nullable(),
    og_type: z.string().max(50).nullable(),
    sitemap: typeSitemap.nullable(),
    description_field: z.string().max(255).nullable(),
    image_field: z.string().max(255).nullable(),
  })
  .partial();

export { typeSeoConfigSchema };

/** The same for a page type or collection being saved: an unknown property is refused, not dropped (spec 079) */
export const strictTypeSeoConfigSchema = typeSeoConfigSchema.extend({ sitemap: typeSitemap.strict().nullable().optional() }).strict();

/**
 * Fonts a site theme may use: open-source (SIL OFL) families the starters self-host. Keys are kebab-case
 * package names, so a starter can map each to its bundled font files.
 */
export const THEME_FONTS = [
  'inter', 'dm-sans', 'ibm-plex-sans', 'space-grotesk', 'sora', 'archivo', 'syne',
  'fraunces', 'playfair-display', 'source-serif-4', 'cormorant-garamond', 'dm-serif-display',
  'bebas-neue', 'anton', 'oswald', 'jetbrains-mono',
] as const;

const hex = z.string().regex(/^#[0-9a-fA-F]{6}$/, 'A #RRGGBB colour');
const themeColors = z
  .object({ background: hex, surface: hex, text: hex, muted: hex, primary: hex, accent: hex, border: hex, on_primary: hex })
  .partial();

/** The look and feel of a site, chosen in the CMS (spec 060). Every key is optional; starters fall back to their defaults. */
const themeSchema = z
  .object({
    mode: z.enum(['light', 'dark', 'auto']),
    colors: themeColors,
    dark: themeColors,
    fonts: z.object({ heading: z.enum(THEME_FONTS), body: z.enum(THEME_FONTS) }).partial(),
    radius: z.enum(['none', 'subtle', 'soft', 'round']),
    header: z.enum(['inline', 'centered', 'masthead', 'minimal']),
    hero: z.enum(['split', 'full-bleed', 'editorial', 'statement']),
    cards: z.enum(['flat', 'bordered', 'elevated', 'overlay']),
    buttons: z.enum(['square', 'rounded', 'pill', 'outline']),
    density: z.enum(['compact', 'comfortable', 'spacious']),
  })
  .partial();

/** A menu link: a site path ("/design") or an absolute https URL. */
const navLink = z.object({
  label: z.string().trim().min(1).max(80),
  path: z.string().max(2048).regex(/^(\/(?!\/)|https:\/\/)/, 'Must be a site path starting with / or an https URL'),
});

// --- Notification banners (spec 061) ----------------------------------------------------

export const MAX_BANNERS = 10;
/** A banner link: a site path or an https URL (no protocol-relative, http, javascript: or data: links). */
const bannerUrl = z.string().max(2048).regex(/^(\/(?!\/)|https:\/\/)[^\s]*$/, 'Must be a site path starting with / or an https URL');
const bannerLink = z.object({ label: z.string().trim().min(1).max(80), url: bannerUrl }).strict();
/** Every [text](target) in a message must point at a site path or an https URL. */
const bannerMessage = z
  .string()
  .trim()
  .min(1)
  .max(300)
  .refine((m) => [...m.matchAll(/\]\(([^)]*)\)/g)].every((x) => bannerUrl.safeParse(x[1]).success), 'Links must be site paths or https URLs');
const bannerPath = z.string().max(255).regex(/^\/[^\s*]*(\/\*)?$/, 'A path starting with /, optionally ending in /* for a prefix');
const isoDateTime = z.string().datetime({ offset: true });
const timeZone = z.string().max(64).refine((tz) => {
  try {
    new Intl.DateTimeFormat('en', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}, 'An IANA time zone, e.g. Europe/London');
const bannerText = z.object({ message: bannerMessage, title: text(80).nullable(), link: bannerLink.nullable() }).partial().strict();

export const bannerSchema = z
  .object({
    id: z.string().regex(/^[a-z0-9-]{1,64}$/, 'Lowercase letters, numbers and hyphens, up to 64'),
    message: bannerMessage,
    title: z.string().trim().max(80).nullable().optional(),
    link: bannerLink.nullable().optional(),
    tone: z.enum(['info', 'success', 'warning', 'critical']).default('info'),
    starts_at: isoDateTime.nullable().optional(),
    ends_at: isoDateTime.nullable().optional(),
    timezone: timeZone.nullable().optional(),
    scope: z.enum(['site', 'pages']).default('site'),
    paths: z.array(bannerPath).max(50).default([]),
    exclude_paths: z.array(bannerPath).max(50).default([]),
    dismissible: z.boolean().default(false),
    collapsible: z.boolean().default(false),
    locales: z.array(z.string().min(2).max(20)).max(50).nullable().optional(),
    translations: z.record(z.string().min(2).max(20), bannerText).nullable().optional(),
    /** Ignored on input: the API sets it on save. */
    updated_at: z.string().max(40).optional(),
  })
  .strict()
  .superRefine((b, ctx) => {
    if (b.starts_at && b.ends_at && Date.parse(b.ends_at) <= Date.parse(b.starts_at)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['ends_at'], message: 'Must be after starts_at' });
    }
    if (b.scope === 'pages' && b.paths.length === 0) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['paths'], message: 'A page banner needs at least one path' });
    }
  });

const bannersSchema = z
  .array(bannerSchema)
  .max(MAX_BANNERS)
  .superRefine((list, ctx) => {
    const seen = new Set<string>();
    list.forEach((b, i) => {
      if (seen.has(b.id)) ctx.addIssue({ code: z.ZodIssueCode.custom, path: [i, 'id'], message: `Duplicate banner id "${b.id}"` });
      seen.add(b.id);
    });
  });

// --- Social links and sharing (spec 062) ---------------------------------------------------

const socialProfileSchema = z
  .object({
    network: z.enum(SOCIAL_NETWORKS),
    url: z.string().trim().min(1).max(2048),
    label: z.string().trim().max(80).nullable().optional(),
    handle: z.string().trim().max(100).nullable().optional(),
  })
  .strict()
  .superRefine((p, ctx) => {
    const problem = socialUrlProblem(p.network, p.url);
    if (problem) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['url'], message: problem });
  });

const uniqueList = <T extends string>(item: z.ZodType<T>, max: number) =>
  z
    .array(item)
    .max(max)
    .refine((list) => new Set(list).size === list.length, 'Each value may appear once');

const sharingSchema = z
  .object({
    networks: uniqueList(z.enum(SHARE_NETWORKS), SHARE_NETWORKS.length),
    enabled_on: uniqueList(z.enum(SHARE_KINDS), SHARE_KINDS.length),
    via: z.string().trim().regex(/^@?[A-Za-z0-9_]{1,15}$/, 'An X handle, e.g. @loomwork').nullable(),
  })
  .partial()
  .strict();

export const siteSettingsSchema = z
  .object({
    name: text(TITLE_MAX).nullable(),
    base_url: url.nullable(),
    default_locale: z.string().max(20).nullable(),
    /** Locales the site publishes, for hreflang alternates (default_locale first is conventional) */
    locales: z.array(z.string().min(2).max(20)).max(50).nullable(),
    title_separator: z.string().max(10).nullable(),
    default_og_image: url.nullable(),
    twitter_site: z.string().max(50).nullable(),
    organization: z
      .object({
        name: text(TITLE_MAX).nullable(),
        type: z.string().regex(/^[A-Za-z]+$/).max(100).nullable(),
        logo: url.nullable(),
        url: url.nullable(),
        same_as: z.array(url).max(20).nullable(),
        telephone: z.string().max(50).nullable(),
        email: z.string().email().nullable(),
        price_range: z.string().max(20).nullable(),
        address: z
          .object({
            street: text(TITLE_MAX).nullable(),
            locality: text(TITLE_MAX).nullable(),
            region: text(TITLE_MAX).nullable(),
            postal_code: z.string().max(20).nullable(),
            country: z.string().max(100).nullable(),
          })
          .partial()
          .nullable(),
        geo: z.object({ latitude: z.number().min(-90).max(90), longitude: z.number().min(-180).max(180) }).nullable(),
        opening_hours: z.array(z.string().max(100)).max(50).nullable(),
      })
      .partial()
      .nullable(),
    noindex: z.boolean().nullable(),
    ai_crawlers: z.record(z.string().regex(/^[\w.-]+$/).max(100), z.enum(['allow', 'disallow'])).nullable(),
    robots: z
      .object({
        rules: z
          .array(
            z.object({
              user_agent: z.string().regex(/^(\*|[\w.-]+)$/, 'A user agent name or *').max(100),
              allow: z.array(z.string().max(500).regex(/^\/[^\s]*$/, 'Must be a path starting with /, without spaces')).max(100).default([]),
              disallow: z.array(z.string().max(500).regex(/^\/[^\s]*$/, 'Must be a path starting with /, without spaces')).max(100).default([]),
            })
          )
          .max(50)
          .nullable(),
        extra: z.string().max(4000).nullable(),
      })
      .partial()
      .nullable(),
    llms: z
      .object({
        summary: text(2000).nullable(),
        include_types: z.array(z.string().max(100)).max(50).nullable(),
      })
      .partial()
      .nullable(),
    posts: typeSeoConfigSchema.nullable(),
    /** Spec 072: templates for every kind whose type sets none */
    seo_defaults: z.object({ title_template: text(TITLE_MAX).nullable(), description_template: text(DESCRIPTION_MAX).nullable() }).partial().strict().nullable(),
    theme: themeSchema.nullable(),
    navigation: z
      .object({
        main: z.array(navLink).max(12),
        footer: z.array(navLink).max(30),
      })
      .partial()
      .nullable(),
    search_url_template: z.string().max(2048).regex(/^https?:\/\/.*\{search_term_string\}/, 'Must be an http(s) URL containing {search_term_string}').nullable(),
    banners: bannersSchema.nullable(),
    social: z.array(socialProfileSchema).max(MAX_SOCIAL).nullable(),
    sharing: sharingSchema.nullable(),
  })
  .partial()
  .strict();

export type SiteSettingsInput = z.infer<typeof siteSettingsSchema>;

const path = z.string().min(1).max(2048).regex(/^\//, 'Must be a path starting with /');

export const REDIRECT_STATUSES = [301, 302, 307, 308, 410] as const;

/** At most two `*` in `from` (see matchRedirect); more would be ignored at lookup. */
const fromPath = path.refine((v) => (v.match(/\*/g) ?? []).length <= 2, {
  message: 'At most two * wildcards are allowed in "from"',
});

function refineRedirectTarget(
  r: { from?: string | undefined; to?: string | undefined; status?: number | undefined },
  ctx: z.RefinementCtx,
  requireTo: boolean
) {
  if (r.status === 410) return;
  if (r.to === undefined) {
    if (requireTo) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['to'], message: 'Required unless status is 410' });
    return;
  }
  if (!r.to) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['to'], message: 'Required unless status is 410' });
    return;
  }
  // Paths (`/` or `/foo`), or http(s) URLs — not javascript:, data:, or protocol-relative `//host`
  const okPath = r.to === '/' || /^\/[^/]/.test(r.to);
  if (!okPath && !/^https?:\/\//i.test(r.to)) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['to'], message: 'Must be a path or an http(s) URL' });
  }
  if (r.from !== undefined && r.to === r.from) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['to'], message: 'Must differ from "from"' });
  }
}

export const redirectInputSchema = z
  .object({
    from: fromPath,
    to: z.string().max(2048).default(''),
    status: z.union([z.literal(301), z.literal(302), z.literal(307), z.literal(308), z.literal(410)]).default(301),
    is_active: z.boolean().default(true),
  })
  .superRefine((r, ctx) => refineRedirectTarget(r, ctx, true));

export const redirectUpdateSchema = z
  .object({
    from: fromPath,
    to: z.string().max(2048),
    status: z.union([z.literal(301), z.literal(302), z.literal(307), z.literal(308), z.literal(410)]),
    is_active: z.boolean(),
  })
  .partial()
  .superRefine((r, ctx) => refineRedirectTarget(r, ctx, false));
