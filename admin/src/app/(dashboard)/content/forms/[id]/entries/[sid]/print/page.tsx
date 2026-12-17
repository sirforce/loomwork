'use client';

import { use } from 'react';
import { SubmissionPrint } from '@/components/forms/inbox/submission-print';

export default function FormEntryPrintPage({ params }: { params: Promise<{ sid: string }> }) {
  const { sid } = use(params);
  return <SubmissionPrint sid={sid} />;
}
