/**
 * POST /api/sync: compare two environments of a tenant, preview a copy or sync, or run it (spec 078).
 *
 *   { action: "compare", source, target }
 *   { action: "preview" | "run", source, target, items, remove?, arrive?, replace? (kinds), resolutions?,
 *     run_past_schedules?, typed_name? }
 *
 * Editor or above in both environments; what an Editor may do is decided by each environment's API (one page,
 * post or item, arriving as a draft). A run into Production, or one that removes anything, needs the target's
 * name typed. The API records the run in each environment's audit log (`environment.synced`,
 * `environment.sync.sent`), so nothing is recorded a second time here.
 */
import { NextRequest, NextResponse } from 'next/server';
import { headers } from 'next/headers';
import { auth } from '@/lib/auth';
import { refuseDemoVisitor } from '@/lib/demo-visitor-guard';
import { sessionToken, tenantEntryResponse } from '@/lib/two-factor/gate';
import { SyncRefused, compareSides, needsTypedName, resolveSides, runBetween, type RunChoices } from '@/lib/environment-sync';

const REPLACEABLE = new Set(['page', 'post', 'item', 'media', 'redirect', 'banner']);
const keys = (v: unknown, max = 5000): string[] | null => (Array.isArray(v) && v.length <= max && v.every((k) => typeof k === 'string' && k.length > 0 && k.length <= 400) ? (v as string[]) : null);

export async function POST(request: NextRequest) {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const refused = await refuseDemoVisitor(session.user.id, 'environments');
  if (refused) return refused;

  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const action = body?.action;
  if (action !== 'compare' && action !== 'preview' && action !== 'run') return NextResponse.json({ error: 'Unknown action' }, { status: 400 });
  const person = { id: session.user.id, email: session.user.email };
  const sides = await resolveSides(person, body?.source, body?.target);
  if (!sides.ok) return NextResponse.json({ error: sides.error }, { status: sides.status });
  // Spec 069: the environments are named in the body, where the middleware cannot see them
  const twoFactor = await tenantEntryResponse(sessionToken(session), sides.target.tenantId);
  if (twoFactor) return twoFactor;

  const noStore = { headers: { 'Cache-Control': 'no-store' } };
  const roles = { source: sides.source.role, target: sides.target.role };
  const names = { source: { id: sides.source.environmentId, name: sides.source.name, type: sides.source.type }, target: { id: sides.target.environmentId, name: sides.target.name, type: sides.target.type } };
  try {
    if (action === 'compare') {
      const { compared } = await compareSides(sides, person);
      return NextResponse.json({ data: { ...compared, roles, environments: names } }, noStore);
    }
    const items = keys(body?.items ?? []);
    const remove = keys(body?.remove ?? []);
    const past = keys(body?.run_past_schedules ?? []);
    if (!items || !remove || !past) return NextResponse.json({ error: 'items, remove and run_past_schedules must be lists of keys' }, { status: 400 });
    const replace = body?.replace ?? [];
    if (!Array.isArray(replace) || !replace.every((k) => typeof k === 'string' && REPLACEABLE.has(k))) return NextResponse.json({ error: `replace must list kinds among ${[...REPLACEABLE].join(', ')}` }, { status: 400 });
    const resolutions = body?.resolutions && typeof body.resolutions === 'object' && !Array.isArray(body.resolutions) ? (body.resolutions as Record<string, 'source' | 'target'>) : undefined;
    const choices: RunChoices = {
      items, remove, run_past_schedules: past,
      arrive: body?.arrive === 'keep' ? 'keep' : 'draft',
      replace: [...new Set(replace as string[])],
      ...(resolutions && { resolutions }),
      dry_run: action === 'preview',
    };
    if (action === 'run' && needsTypedName(sides.target, choices) && body?.typed_name !== sides.target.name) {
      return NextResponse.json({ error: `Type the name of the target environment to go on: ${sides.target.name}`, code: 'TYPED_NAME_REQUIRED' }, { status: 422 });
    }
    const report = await runBetween(sides, person, choices);
    return NextResponse.json({ data: { ...report, roles, environments: names } }, noStore);
  } catch (error) {
    if (error instanceof SyncRefused) {
      return NextResponse.json({ error: error.message, code: error.body.code, details: error.body.details, side: error.side }, { status: error.status >= 400 && error.status < 600 ? error.status : 502 });
    }
    console.error('[sync] failed', error instanceof Error ? error.message : error);
    return NextResponse.json({ error: 'The environments could not be reached. Nothing was changed by this request unless the report says so.' }, { status: 502 });
  }
}
