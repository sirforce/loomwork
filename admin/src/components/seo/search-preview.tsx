import { truncateForPreview } from '@/lib/seo';

interface SearchPreviewProps {
  title: string;
  description: string;
  url: string | null;
  siteName: string | null;
}

function breadcrumb(url: string | null): string {
  if (!url) return 'example.com › …';
  try {
    const u = new URL(url);
    return [u.host, ...u.pathname.split('/').filter(Boolean)].join(' › ');
  } catch {
    return url.split('/').filter(Boolean).join(' › ');
  }
}

const VARIANTS = [
  { id: 'desktop', label: 'Desktop', title: 60, description: 160, width: 'max-w-[600px]' },
  { id: 'mobile', label: 'Mobile', title: 60, description: 120, width: 'max-w-[360px]' },
] as const;

/** How the item might look in a search result, on desktop and mobile. */
export function SearchPreview({ title, description, url, siteName }: SearchPreviewProps) {
  const crumb = breadcrumb(url);
  return (
    <div className="grid gap-4">
      {VARIANTS.map((v) => {
        const t = truncateForPreview(title || 'Untitled', v.title).text;
        const d = description ? truncateForPreview(description, v.description).text : '';
        return (
          <div key={v.id} className="space-y-1">
            <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{v.label}</p>
            <div className={`${v.width} rounded-md border bg-card p-3`}>
              <div className="flex items-center gap-2">
                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-muted text-[10px] font-semibold text-muted-foreground">
                  {(siteName || crumb).charAt(0).toUpperCase()}
                </span>
                <div className="min-w-0">
                  <p className="truncate text-xs text-card-foreground">{siteName || crumb.split(' › ')[0]}</p>
                  <p className="truncate text-xs text-muted-foreground">{crumb}</p>
                </div>
              </div>
              <p data-testid={`serp-title-${v.id}`} className="mt-1 text-lg leading-snug text-primary">
                {t}
              </p>
              <p data-testid={`serp-description-${v.id}`} className="text-sm text-muted-foreground">
                {d || <em>No description: search engines will pick text from the page.</em>}
              </p>
            </div>
          </div>
        );
      })}
    </div>
  );
}
