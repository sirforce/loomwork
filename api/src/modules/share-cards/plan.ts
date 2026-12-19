/**
 * What one share card shows (spec 070), and the hash that names its file. Pure: no database, no drawing.
 */
import { createHash } from 'node:crypto';
import type { SiteSettings } from '../seo/seo.types.js';
import { cardColors, type CardColors } from './colors.js';
import { cleanText, direction, unsupportedCharacter } from './scripts.js';
import { THEME_FAMILIES } from './fonts.js';

/** Bump when the drawing changes, so every card is redrawn. */
export const TEMPLATE_VERSION = 1;
export const CARD_WIDTH = 1200;
export const CARD_HEIGHT = 630;
export const TITLE_MAX = 300;
export const DESCRIPTION_MAX = 600;

export type CardKind = 'page' | 'post' | 'collection_item';

export interface CardInputs {
  version: number;
  kind: CardKind;
  resourceId: string;
  locale: string;
  title: string;
  description: string;
  siteName: string;
  host: string;
  logo: string | null;
  colors: CardColors;
  headingFont: string;
  bodyFont: string;
  direction: 'ltr' | 'rtl';
}

export type SkipReason = 'unsupported_characters' | 'no_text' | 'draw_failed';
export type CardPlan = { draw: true; inputs: CardInputs; hash: string } | { draw: false; reason: SkipReason; hash: string };

function hostOf(baseUrl: string | null | undefined): string {
  if (!baseUrl) return '';
  try {
    return new URL(baseUrl).host.replace(/^www\./, '');
  } catch {
    return '';
  }
}

const fontKey = (v: unknown): string => (typeof v === 'string' && THEME_FAMILIES[v] ? v : 'inter');

/** Stable JSON: keys sorted at every level, so the hash does not depend on insertion order. */
function stable(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stable).join(',')}]`;
  if (value && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${stable(v)}`).join(',')}}`;
  }
  return JSON.stringify(value ?? null);
}

export function inputHash(inputs: CardInputs): string {
  return createHash('sha256').update(stable(inputs)).digest('hex');
}

/**
 * The plan for an item's card in one locale.
 *
 * @param title the item's share title without the site's title template
 * @param description the resolved share description, if any
 */
export function planCard(
  site: SiteSettings,
  ref: { kind: CardKind; resourceId: string; locale: string },
  text: { title: string; description?: string | null }
): CardPlan {
  const title = cleanText(text.title, TITLE_MAX);
  const description = cleanText(text.description, DESCRIPTION_MAX);
  const siteName = cleanText(site.name, 80);
  const logo = typeof site.organization?.logo === 'string' && site.organization.logo.trim() ? site.organization.logo.trim() : null;
  const inputs: CardInputs = {
    version: TEMPLATE_VERSION,
    kind: ref.kind,
    resourceId: ref.resourceId,
    locale: ref.locale,
    title,
    description,
    siteName,
    host: hostOf(site.base_url),
    logo,
    colors: cardColors(site.theme),
    headingFont: fontKey(site.theme?.fonts?.heading),
    bodyFont: fontKey(site.theme?.fonts?.body),
    direction: direction(title),
  };
  const hash = inputHash(inputs);
  // Nothing to write on it: no title and no site name (a title of spaces or invisible characters counts as none)
  if (!title && !siteName) return { draw: false, reason: 'no_text', hash };
  if (unsupportedCharacter(`${title} ${description} ${siteName}`) !== null) return { draw: false, reason: 'unsupported_characters', hash };
  return { draw: true, inputs, hash };
}

/**
 * Where a card's file lives: under the environment's media prefix, named by its inputs. A forced redraw draws
 * the same inputs again (the logo file changed behind its URL), so it adds a revision: a new name, which caches
 * have not seen.
 */
export function cardStorageKey(organizationId: string, hash: string, revision?: string): string {
  const suffix = revision && /^[a-z0-9]{1,16}$/.test(revision) ? `-${revision}` : '';
  return `${organizationId}/share-cards/${hash.slice(0, 32)}${suffix}.png`;
}
