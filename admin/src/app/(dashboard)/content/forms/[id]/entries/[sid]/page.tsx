'use client';

import { use } from 'react';
import { SubmissionDetail } from '@/components/forms/inbox/submission-detail';

export default function FormEntryPage({ params }: { params: Promise<{ sid: string }> }) {
  const { sid } = use(params);
  return <SubmissionDetail sid={sid} />;
}
