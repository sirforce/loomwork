'use client';

import { SampleGallery } from '@/components/samples/sample-gallery';
import { useTenant } from '@/lib/tenant-context';

/** Settings → Sample content (spec 058 §4) */
export default function SampleContentPage() {
  const { currentTenant, currentEnvironment, environments, loading } = useTenant();

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-3xl font-bold">Sample content</h1>
        <p className="text-muted-foreground">
          Load one of the Loomwork sample sites into an environment of <strong>{currentTenant?.name ?? 'this tenant'}</strong>:
          pages, posts, collections, media and forms, ready for a starter kit. Every package is checked against its
          published checksum before it is imported.
        </p>
      </div>
      {loading || !currentTenant ? (
        <p className="text-sm text-muted-foreground">{loading ? 'Loading…' : 'Choose a tenant first.'}</p>
      ) : (
        <SampleGallery
          key={currentTenant.id}
          tenantId={currentTenant.id}
          environments={environments}
          defaultEnvironmentId={currentEnvironment?.id ?? null}
        />
      )}
    </div>
  );
}
