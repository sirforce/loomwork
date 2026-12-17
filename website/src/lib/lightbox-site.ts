/**
 * The website's use of the shared lightbox (src/lib/loomwork/lightbox.ts): the link a picture gets when it can be
 * enlarged, and the light/dark switch for pictures that have both variants.
 *
 *   <Picture pic={f.image} lightbox caption={f.name} />     // Picture.astro calls pictureLightbox()
 *
 * Generated graphics (diagrams, feature illustrations, how-it-works steps) are WebP in the CMS, rendered from SVG
 * originals in public/images/. The link goes to the SVG when the file name matches one, so the enlarged view stays
 * sharp at any zoom; anything else (screenshots, editor uploads) links to the image itself.
 *
 * Both variants of a themed picture are in the markup and CSS shows one. The link carries both URLs
 * (`data-lightbox-light`, `data-lightbox-dark`); the server points it at the light one, and the browser
 * (`syncThemedLinks` in lightbox-theme.ts, run from Base.astro) points it at the one the theme shows, again on
 * every theme change.
 */
import { lightboxAttrs } from './loomwork/lightbox';
import { IMAGES, type SiteImage, type Theme } from './images';
import type { Pic } from './cms/model';

/** CMS media file-name prefix → folder under public/images/ (see samples/loomwork-site/media). */
const FOLDERS: Record<string, string> = { diagram: 'diagrams', feature: 'features', how: 'how-it-works' };
const GENERATED = /(?:^|\/)(diagram|feature|how)-([a-z0-9-]+)-(light|dark)\.webp(?:[?#].*)?$/i;

/** The SVG original of a generated graphic (a CMS copy or the site's own WebP), else null. */
export function vectorFor(url: string, images: SiteImage[] = IMAGES): string | null {
  if (!url) return null;
  const path = url.replace(/[?#].*$/, '');
  const own = images.find((i) => i.src === path && i.svg);
  if (own) return own.svg!;
  const m = GENERATED.exec(url);
  if (!m) return null;
  const id = `${FOLDERS[m[1]!.toLowerCase()]}/${m[2]!.toLowerCase()}`;
  return images.find((i) => i.id === id && i.theme === m[3]!.toLowerCase() && i.svg)?.svg ?? null;
}

/** Diagrams always enlarge, wherever they are shown (even as a page's hero). */
export function isDiagram(pic: Pic | null | undefined): boolean {
  if (!pic?.light) return false;
  return /(?:^|\/)diagram-[^/]+$|\/images\/diagrams\//i.test(pic.light.replace(/[?#].*$/, ''));
}

export interface PictureLightboxOptions {
  caption?: string | null;
  group?: string | null;
}

/**
 * Attributes of the `<a>` around a picture that enlarges: `data-lightbox` (always: these are chosen on purpose),
 * the largest source of the light variant as href, both variants for the theme switch, caption and group.
 */
export function pictureLightbox(pic: Pic, opts: PictureLightboxOptions = {}): Record<string, string> {
  const light = vectorFor(pic.light) ?? pic.light;
  const dark = pic.dark ? (vectorFor(pic.dark) ?? pic.dark) : null;
  const attrs: Record<string, string> = {
    class: 'lw-lightbox-link pic-zoom',
    ...lightboxAttrs({ src: light, alt: pic.alt }, { always: true, caption: opts.caption, group: opts.group }),
  };
  if (dark) {
    attrs['data-lightbox-light'] = light;
    attrs['data-lightbox-dark'] = dark;
  }
  return attrs;
}

export { themedHref, syncThemedLinks } from './lightbox-theme';
