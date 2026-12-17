import { DemoVisitorGate } from '@/components/layout/demo-visitor-gate';

/** Spec 058: the read-only demo visitor can't open this area, even by URL. */
export default function Layout({ children }: { children: React.ReactNode }) {
  return <DemoVisitorGate area="environments">{children}</DemoVisitorGate>;
}
