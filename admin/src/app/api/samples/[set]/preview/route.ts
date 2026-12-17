import { NextRequest, NextResponse } from 'next/server';
import { headers } from 'next/headers';
import fs from 'node:fs/promises';
import path from 'node:path';
import { auth } from '@/lib/auth';
import { findSample, localSamplePath, SampleError } from '@/lib/samples';

export const dynamic = 'force-dynamic';

const IMAGE_TYPES: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
};

/**
 * GET /api/samples/:set/preview
 * A gallery card's preview image when the gallery reads a local folder (SAMPLES_DIR); published galleries link
 * their images directly.
 */
export async function GET(_request: NextRequest, { params }: { params: Promise<{ set: string }> }) {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session?.user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  try {
    const { set } = await params;
    const entry = await findSample(set);
    if (!entry.preview_image?.startsWith('file:')) return NextResponse.json({ error: 'No local preview' }, { status: 404 });
    const file = localSamplePath(entry.preview_image);
    const type = IMAGE_TYPES[path.extname(file).toLowerCase()];
    if (!type) return NextResponse.json({ error: 'Not an image' }, { status: 404 });
    const bytes = await fs.readFile(file);
    return new NextResponse(new Uint8Array(bytes), {
      headers: { 'Content-Type': type, 'Cache-Control': 'private, max-age=300', 'X-Content-Type-Options': 'nosniff' },
    });
  } catch (error) {
    if (error instanceof SampleError) return NextResponse.json({ error: error.message }, { status: error.status });
    return NextResponse.json({ error: 'Preview not found' }, { status: 404 });
  }
}
