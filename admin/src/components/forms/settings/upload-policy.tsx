'use client';

/**
 * What happens to uploaded files in this environment (spec 082), read-only: the grace time and the schedule are
 * the installation's, the days are the environment's retention settings.
 */
import { useEffect, useState } from 'react';
import { formsApi, type UploadPolicyInfo } from '@/lib/forms/api';

const days = (n: number) => `${n} day${n === 1 ? '' : 's'}`;
const hours = (n: number) => `${n} hour${n === 1 ? '' : 's'}`;

export function UploadPolicy() {
  const [policy, setPolicy] = useState<UploadPolicyInfo | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let live = true;
    void (async () => {
      try {
        const p = await formsApi.uploadPolicy();
        if (live) setPolicy(p);
      } catch {
        if (live) setFailed(true);
      }
    })();
    return () => {
      live = false;
    };
  }, []);

  return (
    <section aria-labelledby="upload-policy-title" className="rounded-lg border p-4 text-sm">
      <h3 id="upload-policy-title" className="font-semibold">
        Uploaded files
      </h3>
      {failed ? (
        <p className="mt-1 text-muted-foreground">What is in force for uploaded files could not be read.</p>
      ) : !policy ? (
        <p className="mt-1 text-muted-foreground">Loading…</p>
      ) : (
        <>
          <dl className="mt-2 space-y-2">
            <div>
              <dt className="font-medium">A file that is not sent with a response</dt>
              <dd className="text-muted-foreground">Removed {hours(policy.graceHours)} after it was uploaded: one that was never sent, or was replaced.</dd>
            </div>
            <div>
              <dt className="font-medium">Files of responses</dt>
              <dd className="text-muted-foreground">
                {policy.formUploadsDays ? `Removed ${days(policy.formUploadsDays)} after the response was sent. The response stays and says the file expired.` : 'Files of responses are kept as long as their response.'}
              </dd>
            </div>
            <div>
              <dt className="font-medium">Responses</dt>
              <dd className="text-muted-foreground">
                {policy.formSubmissionsDays ? `Deleted after ${days(policy.formSubmissionsDays)}, with their files.` : 'Responses are kept until someone deletes them.'}
              </dd>
            </div>
          </dl>
          <p className="mt-3 text-xs text-muted-foreground">
            These are set by the installation and by this environment&apos;s retention, not per form. A daily check removes what is due; a removed file cannot be recovered.
          </p>
        </>
      )}
    </section>
  );
}
