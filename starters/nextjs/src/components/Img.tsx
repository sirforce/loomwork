import Image from 'next/image';
import type { Img as ImgView } from '@/lib/loomwork/content';
import { imageHostAllowed } from '@/lib/image-hosts';
import { lightboxable, lightboxAttrs, type LightboxLinkOptions } from '@/lib/loomwork/lightbox';

/**
 * Responsive image: Next.js generates a srcset, serves modern formats and lazy-loads by
 * default. Width and height come from the media library (they reserve space and avoid
 * layout shift); `preload` is for the image at the top of the page. An image on a host that is not
 * in LOOMWORK_MEDIA_ORIGINS is served as it is (no optimiser), since next/image refuses unknown hosts.
 */
export function Img({
  image,
  sizes = '(min-width: 1024px) 50vw, 100vw',
  preload = false,
  className,
  lightbox,
}: {
  image: ImgView;
  sizes?: string;
  preload?: boolean;
  className?: string;
  /** Wrap it in a link to the full image that opens the lightbox (when it is eligible; see lightbox.ts). */
  lightbox?: boolean | LightboxLinkOptions;
}) {
  const svg = /\.svg(\?|$)/i.test(image.src);
  // LOOMWORK_IMAGE_ORIGINS is set by next.config.ts (`env`): the origins its remotePatterns were built from
  const known = imageHostAllowed(image.src, process.env.LOOMWORK_IMAGE_ORIGINS);
  const img = (
    <Image
      src={image.src}
      alt={image.alt}
      width={image.width ?? 1600}
      height={image.height ?? 1000}
      sizes={sizes}
      preload={preload}
      loading={preload ? 'eager' : 'lazy'}
      unoptimized={svg || !known}
      className={className}
    />
  );
  return lightbox ? <Zoomable image={image} options={lightbox === true ? {} : lightbox}>{img}</Zoomable> : img;
}

/** A link to the full image that the lightbox opens (`a[data-lightbox]`), or just the children when not eligible. */
export function Zoomable({ image, options = {}, children }: { image: ImgView; options?: LightboxLinkOptions; children: React.ReactNode }) {
  if (!lightboxable(image, options)) return <>{children}</>;
  return (
    <a className="lw-lightbox-link" {...lightboxAttrs(image, options)}>
      {children}
    </a>
  );
}
