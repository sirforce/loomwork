import { IMAGES } from './images';
import type { DemoView, Pic } from './cms/model';

/**
 * The picture for a demo card: a capture in public/images/screenshots/demos/<slug>/ (listed in
 * screenshots.generated.json by `pnpm website:screenshots`) when there is one, else the CMS image, else null
 * (the card shows a placeholder).
 */
export function demoShot(d: Pick<DemoView, 'slug' | 'image'>, images = IMAGES): Pic | null {
  const local = (theme: 'light' | 'dark') => images.find((i) => i.id.startsWith(`screenshots/demos/${d.slug}/`) && i.theme === theme);
  const light = local('light');
  if (light) return { light: light.src, dark: local('dark')?.src ?? null, alt: light.alt };
  return d.image;
}
