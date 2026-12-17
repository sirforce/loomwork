'use client';

import { CommerceSettings } from '@/components/commerce/commerce-settings';
import { Toaster } from '@/components/ui/toaster';

export default function CommerceSettingsPage() {
  return (
    <>
      <CommerceSettings />
      <Toaster />
    </>
  );
}
