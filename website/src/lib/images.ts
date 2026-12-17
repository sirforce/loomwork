/**
 * Site graphics and screenshots in public/images/, for pages to use.
 *
 * Generated graphics come from `pnpm --filter website graphics` (scripts/render-graphics.mjs), which rewrites
 * images.generated.json. Screenshots come from `pnpm --filter website screenshots`
 * (scripts/capture-screenshots.mjs), which rewrites screenshots.generated.json. Origins: public/images/CREDITS.md.
 *
 *   import { image, pictureSources } from '../lib/images';
 *   const hero = image('hero/hero');                      // light variant
 *   const { light, dark } = pictureSources('diagrams/architecture');
 */
import generated from './images.generated.json';
import screenshots from './screenshots.generated.json';

export type Theme = 'light' | 'dark';

export interface SiteImage {
  /** Stable id without the theme, e.g. "features/forms-workflow" or "screenshots/admin/dashboard" */
  id: string;
  theme: Theme;
  /** Path under the site root (WebP for graphics, JPEG for screenshots) */
  src: string;
  /** Vector original, for generated graphics (text drawn as paths) */
  svg?: string;
  alt: string;
  width: number;
  height: number;
  /** What the image is for */
  purpose: string;
}

export const IMAGES: SiteImage[] = [...(generated as SiteImage[]), ...(screenshots as SiteImage[])];

/** One image by id and theme; throws for an unknown id so a typo fails the build. */
export function image(id: string, theme: Theme = 'light'): SiteImage {
  const hit = IMAGES.find((i) => i.id === id && i.theme === theme) ?? IMAGES.find((i) => i.id === id);
  if (!hit) throw new Error(`Unknown site image "${id}". Known: ${[...new Set(IMAGES.map((i) => i.id))].join(', ')}`);
  return hit;
}

/** Both variants, for a <picture> with a prefers-color-scheme: dark <source>. */
export function pictureSources(id: string): { light: SiteImage; dark: SiteImage } {
  return { light: image(id, 'light'), dark: image(id, 'dark') };
}

/** Every image whose id starts with a prefix, light variants by default (e.g. "features/"). */
export const imagesIn = (prefix: string, theme: Theme = 'light') => IMAGES.filter((i) => i.id.startsWith(prefix) && i.theme === theme);

/**
 * Intrinsic size of a generated graphic or screenshot from its URL's file name (CMS media keeps the original name
 * after an id prefix, e.g. ".../imported/<uuid>-hero-dark.webp"), so images reserve their space before loading.
 */
export function dimensionsFor(url: string | null | undefined): { width: number; height: number } | null {
  if (!url) return null;
  const file = url.split(/[?#]/)[0]!.split('/').pop() ?? '';
  const hit = IMAGES.find((i) => {
    const name = i.src.split('/').pop()!;
    return file === name || file.endsWith(`-${name}`);
  });
  return hit ? { width: hit.width, height: hit.height } : null;
}
