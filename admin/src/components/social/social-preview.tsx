import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { SHARE_KIND_LABELS, cleanSharing, emailFromUrl, networkLabel, type SharingDraft, type SocialProfile } from '@/lib/social/model';
import { SocialIcon } from './social-icon';

interface SocialPreviewProps {
  siteName: string;
  social: SocialProfile[];
  sharing: SharingDraft;
}

/** The footer links and the share bar as the starters draw them (not interactive: nothing here navigates). */
export function SocialPreview({ siteName, social, sharing }: SocialPreviewProps) {
  const share = cleanSharing(sharing);
  const kinds = share.enabled_on.map((k) => SHARE_KIND_LABELS[k]);
  const via = share.via ? `@${share.via.replace(/^@/, '')}` : null;

  return (
    <Card>
      <CardHeader>
        <CardTitle>Preview</CardTitle>
        <CardDescription>What visitors see. Changes show here straight away; the site changes when you save.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-6">
        <section aria-labelledby="social-preview-footer" className="space-y-2">
          <h3 id="social-preview-footer" className="text-sm font-medium">
            Footer
          </h3>
          <div className="rounded-lg border bg-muted/40 p-4">
            <p className="mb-3 text-xs text-muted-foreground">© {siteName}</p>
            {social.length ? (
              <ul aria-label="Footer links preview" className="flex flex-wrap gap-x-4 gap-y-2">
                {social.map((p, i) => (
                  <li key={i} className="inline-flex items-center gap-1.5 text-sm" title={p.network === 'email' ? emailFromUrl(p.url) : p.url}>
                    <SocialIcon name={p.network} />
                    <span>{p.label?.trim() || networkLabel(p.network)}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-muted-foreground">No profiles: the footer shows no social links.</p>
            )}
          </div>
        </section>

        <section aria-labelledby="social-preview-share" className="space-y-2">
          <h3 id="social-preview-share" className="text-sm font-medium">
            Share bar
          </h3>
          <div className="rounded-lg border bg-muted/40 p-4">
            <p className="mb-2 text-xs font-medium uppercase tracking-wide text-muted-foreground">Share</p>
            <ul aria-label="Share buttons preview" className="flex flex-wrap gap-2">
              {share.networks.map((n) => (
                <li key={n} className="inline-flex min-h-[36px] items-center gap-1.5 rounded-full border bg-background px-3 text-sm">
                  <SocialIcon name={n} size={16} />
                  {networkLabel(n)}
                </li>
              ))}
              <li className="inline-flex min-h-[36px] items-center gap-1.5 rounded-full border bg-background px-3 text-sm">
                <SocialIcon name="copy" size={16} />
                Copy link
              </li>
              <li className="inline-flex min-h-[36px] items-center gap-1.5 rounded-full border bg-background px-3 text-sm">
                <SocialIcon name="share" size={16} />
                Share…
              </li>
            </ul>
          </div>
          <p className="text-xs text-muted-foreground">
            {kinds.length
              ? `Shown on: ${kinds.join(', ')}.`
              : 'Share buttons are off everywhere. Tick at least one kind of page to show them.'}
            {via && ` Posts to X say "via ${via}".`}
          </p>
        </section>
      </CardContent>
    </Card>
  );
}
