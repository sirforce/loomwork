/**
 * Settings areas the read-only showcase visitor may not open (spec 058 §2),
 * whatever its role says: hiding them in the sidebar is not enough, so their
 * pages (see DemoVisitorGate) and data routes refuse the visitor too.
 */
import { NextResponse } from 'next/server';
import { isDemoVisitor } from '@/lib/demo-visitor';

export const VISITOR_AREAS = ['api-keys', 'webhooks', 'hooks', 'backups', 'commerce', 'environments', 'team'] as const;
export type VisitorArea = (typeof VISITOR_AREAS)[number];

const SUFFIX = 'not available in the read-only demo.';
const AREA_MESSAGE: Record<VisitorArea, string> = {
  'api-keys': `API keys are ${SUFFIX}`,
  webhooks: `Webhooks are ${SUFFIX}`,
  hooks: `Hooks are ${SUFFIX}`,
  backups: `Backups are ${SUFFIX}`,
  commerce: `Commerce settings and provider credentials are ${SUFFIX}`,
  environments: `Environment settings are ${SUFFIX}`,
  team: `Team management is ${SUFFIX}`,
};

/** "API keys are not available in the read-only demo." */
export function visitorAreaMessage(area: VisitorArea): string {
  return AREA_MESSAGE[area];
}

/** A 403 response when the user is the demo visitor, otherwise null. */
export async function refuseDemoVisitor(userId: string | undefined | null, area: VisitorArea): Promise<NextResponse | null> {
  if (!(await isDemoVisitor(userId))) return null;
  return NextResponse.json({ error: visitorAreaMessage(area) }, { status: 403 });
}
