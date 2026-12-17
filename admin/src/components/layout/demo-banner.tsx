import { Eye } from 'lucide-react';
import { DEMO_BANNER_TEXT } from '@/lib/demo-visitor-text';

/** Spec 058: shown to the read-only showcase visitor on every page. */
export function DemoBanner({ visible }: { visible: boolean }) {
  if (!visible) return null;
  return (
    <div
      role="status"
      data-demo-banner
      className="flex min-h-[44px] items-center justify-center gap-2 bg-amber-100 px-4 py-2 text-center text-sm font-medium text-amber-950 dark:bg-amber-900/40 dark:text-amber-100"
    >
      <Eye className="h-4 w-4 shrink-0" aria-hidden="true" />
      <span>{DEMO_BANNER_TEXT}</span>
    </div>
  );
}
