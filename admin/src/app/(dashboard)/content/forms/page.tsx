'use client';

import { FormsList } from '@/components/forms/forms-list';
import { Toaster } from '@/components/ui/toaster';

export default function FormsPage() {
  return (
    <>
      <FormsList />
      <Toaster />
    </>
  );
}
