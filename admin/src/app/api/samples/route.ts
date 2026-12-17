import { NextRequest, NextResponse } from 'next/server';
import { headers } from 'next/headers';
import { auth } from '@/lib/auth';
import { loadSampleIndex, toPublicSample, SampleError } from '@/lib/samples';
import { galleryAccess } from '@/lib/samples/access';

export const dynamic = 'force-dynamic';

/**
 * GET /api/samples
 * The sample gallery (spec 058 §4), from SAMPLES_DIR or SAMPLES_INDEX_URL. Admins and owners of the active tenant,
 * and super admins; never demo visitors.
 */
export async function GET(_request: NextRequest) {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session?.user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const access = await galleryAccess(session.user.id, (session as { session?: { id?: string } }).session?.id);
  if (!access.allowed) return NextResponse.json({ error: access.error }, { status: access.status });

  try {
    const { source, index } = await loadSampleIndex();
    return NextResponse.json({
      source,
      generated_at: index.generated_at,
      samples: index.samples.map(toPublicSample),
    });
  } catch (error) {
    if (error instanceof SampleError) return NextResponse.json({ error: error.message }, { status: error.status });
    console.error('Failed to load the sample index:', error);
    return NextResponse.json({ error: 'Failed to load the sample gallery' }, { status: 500 });
  }
}
