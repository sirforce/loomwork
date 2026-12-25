'use client';

import { ScheduledList } from '@/components/content/scheduled-list';
import { useOptionalTenant } from '@/lib/tenant-context';
import { canScheduleContent, useViewerAccess } from '@/lib/viewer-access';

/** Content → Scheduled (spec 083, step 2) */
export default function ScheduledPage() {
  const environment = useOptionalTenant()?.currentEnvironment ?? null;
  const access = useViewerAccess();
  return (
    <div className="container mx-auto py-8">
      <div className="mb-6">
        <h1 className="text-2xl font-bold">Scheduled{environment ? ` in ${environment.name}` : ''}</h1>
        <p className="text-muted-foreground">
          What is set to be published or taken off the site at a time, in this environment. To schedule an item or change its schedule, open it and use &ldquo;Schedule&hellip;&rdquo;.
        </p>
      </div>
      <ScheduledList canSchedule={canScheduleContent(access)} />
    </div>
  );
}
