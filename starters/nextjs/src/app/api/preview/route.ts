import { draftMode } from 'next/headers';
import { redirect } from 'next/navigation';
import { config } from '@/lib/config';

/**
 * Turn on draft mode: /api/preview?secret=<LOOMWORK_PREVIEW_SECRET>&path=/about
 * While it's on, pages fetch drafts with the preview (write) key on the server.
 */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const secret = url.searchParams.get('secret');
  if (!config.previewSecret || !config.previewToken || secret !== config.previewSecret) {
    return new Response('Invalid preview secret', { status: 401 });
  }
  const path = url.searchParams.get('path') ?? url.searchParams.get('slug') ?? '/';
  // Only same-site paths: never redirect to another origin.
  const safe = path.startsWith('/') && !path.startsWith('//') ? path : '/';
  (await draftMode()).enable();
  redirect(safe);
}
