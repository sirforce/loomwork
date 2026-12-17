/* eslint-disable @next/next/no-img-element */
import { ImageIcon } from 'lucide-react';
import { truncateForPreview } from '@/lib/seo';

interface SharePreviewProps {
  title: string;
  description: string;
  image: string | null;
  imageAlt: string | null;
  url: string | null;
  siteName: string | null;
  twitterCard: 'summary' | 'summary_large_image';
}

function host(url: string | null): string {
  if (!url) return 'example.com';
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}

function Image({ src, alt, className }: { src: string | null; alt: string | null; className: string }) {
  if (!src) {
    return (
      <div className={`flex items-center justify-center bg-muted text-muted-foreground ${className}`}>
        <ImageIcon className="h-6 w-6" aria-hidden />
        <span className="sr-only">No image</span>
      </div>
    );
  }
  return <img src={src} alt={alt ?? ''} className={`object-cover ${className}`} />;
}

/** Link previews on Facebook / LinkedIn, X and Slack. */
export function SharePreviews(props: SharePreviewProps) {
  const domain = host(props.url);
  const title = truncateForPreview(props.title || 'Untitled', 88).text;
  const description = props.description ? truncateForPreview(props.description, 110).text : '';

  return (
    <div className="grid gap-6">
      <figure className="space-y-1">
        <figcaption className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Facebook and LinkedIn</figcaption>
        <div className="max-w-[500px] overflow-hidden rounded-md border bg-card">
          <Image src={props.image} alt={props.imageAlt} className="aspect-[1.91/1] w-full" />
          <div className="space-y-0.5 border-t bg-muted/50 p-3">
            <p className="text-xs uppercase text-muted-foreground">{domain}</p>
            <p className="font-semibold leading-snug text-card-foreground">{title}</p>
            {description && <p className="text-sm text-muted-foreground">{description}</p>}
          </div>
        </div>
      </figure>

      <figure className="space-y-1">
        <figcaption className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
          X ({props.twitterCard === 'summary' ? 'small card' : 'large image card'})
        </figcaption>
        {props.twitterCard === 'summary' ? (
          <div className="flex max-w-[500px] overflow-hidden rounded-xl border bg-card">
            <Image src={props.image} alt={props.imageAlt} className="h-[120px] w-[120px] shrink-0" />
            <div className="min-w-0 space-y-0.5 border-l p-3">
              <p className="text-sm text-muted-foreground">{domain}</p>
              <p className="truncate text-sm text-card-foreground">{title}</p>
              {description && <p className="line-clamp-2 text-sm text-muted-foreground">{description}</p>}
            </div>
          </div>
        ) : (
          <div className="max-w-[500px]">
            <div className="relative overflow-hidden rounded-xl border bg-card">
              <Image src={props.image} alt={props.imageAlt} className="aspect-[1.91/1] w-full" />
              <span className="absolute bottom-2 left-2 max-w-[90%] truncate rounded bg-background/80 px-1.5 py-0.5 text-xs text-foreground">{title}</span>
            </div>
            <p className="mt-1 text-xs text-muted-foreground">From {domain}</p>
          </div>
        )}
      </figure>

      <figure className="space-y-1">
        <figcaption className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Slack</figcaption>
        <div className="flex max-w-[500px] gap-3 rounded-md bg-card p-2">
          <span className="w-1 shrink-0 rounded-full bg-border" aria-hidden />
          <div className="min-w-0 space-y-1">
            <p className="text-sm font-semibold text-card-foreground">{props.siteName || domain}</p>
            <p className="text-sm font-semibold text-primary">{title}</p>
            {description && <p className="text-sm text-muted-foreground">{description}</p>}
            {props.image && <Image src={props.image} alt={props.imageAlt} className="mt-1 max-h-[200px] max-w-[360px] rounded" />}
          </div>
        </div>
      </figure>
    </div>
  );
}
