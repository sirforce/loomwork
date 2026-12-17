'use client';

import { useEffect } from 'react';
import { usePathname } from 'next/navigation';
import { mountLightbox, scanLightbox } from '@/lib/loomwork/lightbox';

/**
 * Starts the image lightbox (src/lib/loomwork/lightbox.ts) once for the site, and re-scans the page after each
 * client-side navigation so new images are checked. Without JavaScript, the links open the full images.
 */
export function Lightbox() {
  const pathname = usePathname();
  useEffect(() => mountLightbox(), []);
  useEffect(() => scanLightbox(), [pathname]);
  return null;
}
