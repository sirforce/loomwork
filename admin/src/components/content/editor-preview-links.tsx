'use client';

import { PreviewLinksCard } from '@/components/content/preview-links-card';
import { useSession } from '@/lib/auth-client';
import type { PreviewItem } from '@/lib/content-previews';
import { useOptionalTenant } from '@/lib/tenant-context';
import { canMakePreviewLinks, useViewerAccess } from '@/lib/viewer-access';

/**
 * The Preview links card of a content editor (spec 083, step 3): who may make links, and where, come from the
 * editor; and whose name a reviewer is told the preview is from (the signed-in person's display name).
 */
export function EditorPreviewLinks({ item, what }: { item: PreviewItem; what: string }) {
  const access = useViewerAccess();
  const environment = useOptionalTenant()?.currentEnvironment ?? null;
  const session = useSession();
  return (
    <PreviewLinksCard
      item={item} what={what} canMake={canMakePreviewLinks(access)} isDemoVisitor={access.isDemoVisitor}
      environment={environment ? { name: environment.name, type: environment.type } : null} fromName={session.data?.user?.name ?? null}
    />
  );
}
