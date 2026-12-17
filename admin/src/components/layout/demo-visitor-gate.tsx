import type { ReactNode } from 'react';
import Link from 'next/link';
import { Lock } from 'lucide-react';
import { getServerSession } from '@/lib/auth-server';
import { isDemoVisitor } from '@/lib/demo-visitor';
import { visitorAreaMessage, type VisitorArea } from '@/lib/demo-visitor-guard';

/**
 * Spec 058: a settings area the read-only demo visitor may not open. Used in
 * the area's layout, so for the visitor the page (and its data fetching)
 * never renders, even when opened by URL.
 */
export async function DemoVisitorGate({ area, children }: { area: VisitorArea; children: ReactNode }) {
  const session = await getServerSession();
  if (!(await isDemoVisitor(session?.user?.id))) return <>{children}</>;

  return (
    <div data-demo-refused={area} className="mx-auto flex max-w-lg flex-col items-center gap-3 py-16 text-center">
      <Lock className="h-8 w-8 text-muted-foreground" aria-hidden="true" />
      <h1 className="text-2xl font-bold">Not available in the demo</h1>
      <p className="text-muted-foreground">{visitorAreaMessage(area)}</p>
      <Link
        href="/dashboard"
        className="inline-flex min-h-[44px] items-center font-medium text-primary underline-offset-4 hover:underline"
      >
        Back to the dashboard
      </Link>
    </div>
  );
}
