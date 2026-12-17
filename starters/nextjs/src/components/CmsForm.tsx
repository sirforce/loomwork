'use client';

import { useEffect, useRef } from 'react';
import { loadSiteConfig, track } from '@/lib/loomwork/analytics-client';
import { mountForm } from '@/lib/loomwork/form-dom';
import { formHtml } from '@/lib/loomwork/form-html';
import type { SiteForm } from '@/lib/loomwork/forms';
import type { FormFlash } from '@/lib/loomwork/form-native';

/**
 * A CMS form (spec 053). The markup is rendered on the server from the definition (`formHtml`), then the shared
 * controller (`mountForm`) takes over in the browser: steps, logic, validation, Turnstile and the submit through
 * /api/forms/<key>. Use it for any form key: <CmsForm form={await loadForm(formsClient(), 'quote')} />.
 * Until the script runs (or without JavaScript) the form posts to the same route, which redirects to /forms/<key>
 * with the result; that page passes it back in as `flash`.
 */
export function CmsForm({ form, submitLabel, flash }: { form: SiteForm; submitLabel?: string; flash?: FormFlash | null }) {
  const ref = useRef<HTMLDivElement>(null);
  const opts = { idPrefix: `lw-${form.key}`, submitLabel, fileNote: 'File uploads are not available on this site.', flash: flash ?? null };
  useEffect(() => {
    let cleanup: (() => void) | undefined;
    let cancelled = false;
    void loadSiteConfig().then((config) => {
      if (cancelled || !ref.current) return;
      cleanup = mountForm(ref.current, form, { ...opts, turnstileSiteKey: config?.turnstileSiteKey ?? null, track });
    });
    return () => {
      cancelled = true;
      cleanup?.();
    };
    // the form is mounted once per definition
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [form.key]);
  return <div ref={ref} className="cms-form" dangerouslySetInnerHTML={{ __html: formHtml(form, opts) }} suppressHydrationWarning />;
}
